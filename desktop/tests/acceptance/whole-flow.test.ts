import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type {TestContext} from 'node:test';
import type {Json} from '../../src/core/errors.ts';
import type {ResolvedDef, StepDef} from '../../src/core/module-definition.ts';
import {openWorkspace} from '../../src/local/workspace.ts';
import {bench, call, fact, rejects, resultOf, send} from '../helpers.ts';

// 只看定义，写出这一步能交回的成果：必有的表和列、该写的结论和主线卡文字
function resultFrom(def: ResolvedDef, step: StepDef, facts: Json[]) {
  const mainline = (id: string) => def.confirm_points.find(point => point.conclusions.includes(id))!.mainline[id] ?? [];
  return {
    title: step.title, narrative: `${step.title}的正文`, facts, assumptions: [], questions: [], actions: [],
    data: {tables: Object.fromEntries(Object.entries(step.output.tables).map(([name, columns]) =>
      [name, {columns, rows: [{cells: Object.fromEntries(columns.map(column => [column, 1]))}]}]))},
    conclusions: Object.fromEntries(step.concludes.map(id =>
      [id, {summary: `${id} 的结论`, mainline: Object.fromEntries(mainline(id).map(column => [column, `${id} 写第 ${column} 栏`]))}])),
  };
}

// 从建项目走到最后一次确认。步骤、清单和确认点全从 definition 读，两种项目用的是同一段代码
async function walk(t: TestContext, typeId?: string) {
  const f = await bench(t, {typeId});
  const {projectId: project_id} = f;
  const folder = path.join(f.dir, `虚构项目夹 ${randomUUID()}`);
  mkdirSync(folder);
  const workspace = openWorkspace(path.join(f.dir, '应用数据'));
  await workspace.bind(project_id, folder);
  const source = path.join(f.dir, '规划条件.pdf');
  writeFileSync(source, '虚构的规划条件');
  const file = await workspace.importFile(project_id, source);
  const {material_id} = await send(f.member, 'registerMaterial', {project_id, ...file});

  const def: ResolvedDef = (await call(f.member, 'getProject', {project_id})).definition;
  for (const step of def.steps.filter(item => item.after.length)) {
    await f.authorize(step.id);
    await rejects(send(f.member, 'startRun', {project_id, step_id: step.id}), 'blocked'); // 前面的没做，不能抢先
  }

  const written = new Set<string>();
  const confirmed: string[] = [];
  for (const [index, step] of def.steps.entries()) {
    const gpt = await f.round(step.id, {client: f.member, material_ids: [material_id]});
    const card = await gpt.card();
    assert.deepEqual([card.step.id, card.checklist], [step.id, step.checklist]);
    const facts: Json[] = [fact({material_id, page: 1, grade: 'A'})];
    if (index === 0) {
      const {question_id} = await send(gpt.gpt, 'gpt.ask_user', {question: '停车按哪个数算？', options: ['甲方说的', '按规范'], affects: step.title});
      assert.equal((await f.step(step.id)).state, '等你');
      await send(f.member, 'answerQuestion', {question_id, answer: '按规范'});
      assert.equal((await f.step(step.id)).state, '正在做');
      facts.push(fact({question_id}, '◐'));
    }
    await gpt.draft(resultFrom(def, step, facts));
    await gpt.submit(card.checklist.map((item: string) => ({item, ok: true, note: ''})));
    step.concludes.forEach(id => written.add(id));

    for (const point of def.confirm_points) {
      if (confirmed.includes(point.id) || !point.conclusions.every(id => written.has(id))) continue;
      const review = await f.review(point.id);
      const read: any = await call(review.gpt, 'gpt.read_results');
      await review.save([{severity: '提醒', text: '数字待核', step_id: read[0].step_id}]);
      const confirmation_id = await f.request(point.id);
      const shown = await f.showCard(confirmation_id);
      assert.deepEqual([shown.title, shown.can_confirm, shown.review!.length], [point.title, true, 1]);
      await f.confirm(confirmation_id, f.owner, shown.review_id);
      confirmed.push(point.id);
    }
  }

  const {steps, todo} = await f.progress();
  assert.deepEqual(todo, []);
  assert.deepEqual(steps.map((item: any) => [item.step_id, item.state, item.conclusions]),
    def.steps.map(step => [step.id, '做完了', step.concludes.map(id => ({id, state: '已确认'}))]));
  assert.deepEqual([...confirmed].sort(), def.confirm_points.map(point => point.id).sort());
  const columns = Object.fromEntries(def.confirm_points.flatMap(point => Object.entries(point.mainline))
    .flatMap(([id, list]) => list.map(column => [column, `${id} 写第 ${column} 栏`])));
  assert.deepEqual(Object.fromEntries(Object.entries((await f.mainline()).columns).map(([key, value]: any) => [key, value.text])), columns);
  return {f, folder, workspace, file, steps: def.steps.map(step => step.id), confirmed};
}

test('从建项目走到最后一次确认', async t => {
  const {steps, confirmed} = await walk(t);
  assert.deepEqual([steps, confirmed], [['T1', 'T2', 'T3', 'T4', 'T5'], ['P1', 'P2', 'P3']]);
});

test('换成项目类型“改造”再走一遍，用的是同一段代码', async t => {
  const {steps, confirmed} = await walk(t, '改造');
  assert.deepEqual([steps, confirmed], [['T1', 'T1x', 'T2', 'T3', 'T4'], ['P0', 'P1', 'P2']]);
});

test('路上有退回、改动、跳过和撤回，照样走到最后', async t => {
  const f = await bench(t);
  const {projectId: project_id} = f;
  await f.deliver('T1');

  // 复核有意见，退回，重做
  const draft = await f.round('T2');
  await draft.draft(resultOf('T2', {summary: '第一稿'}));
  await draft.submit();
  await (await f.review('P1')).save([{severity: '必须改', text: '数量没有出处', step_id: 'T2'}]);
  const returned = await f.request('P1');
  assert.equal((await f.showCard(returned)).review![0].severity, '必须改');
  await send(f.owner, 'returnConfirmation', {confirmation_id: returned, reason: '补上出处', step_ids: ['T2']});
  const redo = await f.round('T2');
  assert.equal((await redo.card()).returned_reason, '补上出处');
  await redo.draft(resultOf('T2', {summary: '第二稿', facts: [fact({step: 'T1'})]}));
  await redo.submit();
  const first = await f.request('P1');
  assert.equal((await f.showCard(first)).review, null, '上一版的意见不算这一版的');
  await f.confirm(first);
  assert.equal((await f.mainline()).columns[1].text, '判断：第二稿');

  // 上游改了，要重看；看过才能往下做
  await f.deliver('T1', {narrative: '清单改过'});
  const stale = await f.step('T2');
  assert.deepEqual([stale.state, stale.stale[0].name, stale.stale[0].reason, stale.stale[0].cited_at],
    ['需要重看', '收集', '有新版', ['facts[0]']]);
  await f.authorize('T3');
  await rejects(send(f.owner, 'startRun', {project_id, step_id: 'T3'}), 'blocked');
  await f.acknowledge('T2');
  assert.equal((await f.step('T2')).state, '做完了');
  const task = await f.round('T3');
  await task.draft(resultOf('T3'));
  await task.submit();

  // 前一条结论还没确认就往下做，要由负责人写明，并且写在卡上
  await f.authorize('T5');
  await rejects(send(f.owner, 'startRun', {project_id, step_id: 'T5'}), 'blocked');
  const last = await f.round('T5', {waived: ['甲.2']});
  await last.draft(resultOf('T5'));
  await last.submit();
  const skipped = await f.request('P3');
  assert.deepEqual((await f.showCard(skipped)).open_items, ['做「收尾」时跳过了结论「甲.2」。']);
  await f.confirm(skipped);
  await f.confirm(await f.request('P2'));

  // 撤回，后面的提示要重看；再确认，提示消失
  await f.withdraw(first);
  assert.deepEqual((await f.step('T3')).stale.map((item: any) => [item.id, item.reason]), [['甲.1', '已撤回确认']]);
  assert.equal((await f.mainline()).columns[1].withdrawn, true);
  await f.confirm(await f.request('P1'));

  const {steps, todo} = await f.progress();
  assert.deepEqual(todo, []);
  assert.deepEqual(steps.map((item: any) => [item.step_id, item.state, item.conclusions.map((one: any) => one.state)]), [
    ['T1', '做完了', []], ['T2', '做完了', ['已确认']], ['T3', '做完了', ['已确认']], ['T4', '还没做', []], ['T5', '做完了', ['已确认']],
  ]);
  assert.equal((await f.mainline()).columns[1].withdrawn, false);
});

test('库里搜不到本机路径', async t => {
  const {f, folder, workspace, file} = await walk(t);
  const found = await workspace.locate(f.projectId, file.rel_path, file.sha256);
  assert.ok(found.state === '正常' && found.path!.includes(path.basename(folder)), '本机这边找得到文件');

  const places = [folder, realpathSync(folder), f.dir, realpathSync(f.dir), os.homedir()];
  const slashes = places.flatMap(place => [place, place.replaceAll('\\', '/'), place.replaceAll('/', '\\')]);
  // JSON 里的反斜杠是两个
  const needles = [...new Set([...slashes, ...slashes.map(place => JSON.stringify(place).slice(1, -1)), path.basename(folder), path.basename(f.dir)])];
  assert.ok(needles.every(needle => needle.length > 3));
  for (const name of [f.dbPath, `${f.dbPath}-wal`]) {
    const bytes = readFileSync(name);
    for (const needle of needles) assert.equal(bytes.includes(Buffer.from(needle, 'utf8')), false, needle);
  }
  const both = Buffer.concat([readFileSync(f.dbPath), readFileSync(`${f.dbPath}-wal`)]);
  assert.ok(both.includes(Buffer.from(file.rel_path, 'utf8')), '项目里的相对位置搜得到，说明搜法有效');
});

test('底座代码里没有写死的步骤和章节', () => {
  const banned = [/\bW\d\.\d/, /\b0[1-8]\.\d/, /\bk-(test|project|urban)/i, /改造|城市更新|城市设计|标准项目/];
  for (const [index, sample] of ['W1.1', '01.5', 'K-Project', '城市更新'].entries()) assert.match(sample, banned[index]);
  const src = path.join(import.meta.dirname, '..', '..', 'src');
  const files = readdirSync(src, {recursive: true, encoding: 'utf8'}).filter(file => /\.tsx?$/.test(file));
  assert.ok(files.includes(path.join('core', 'service.ts')) && files.includes(path.join('local', 'workspace.ts')));
  // 十个板块里有一个就叫“城市更新”，是界面上的分类，不是写死的流程。只放过名单里的这一处，别的照查
  const board = {file: path.join('app', 'catalog.ts'), text: "name: '城市更新'"};
  for (const file of files) {
    const whole = readFileSync(path.join(src, file), 'utf8');
    const code = file === board.file ? whole.replace(board.text, '') : whole;
    for (const pattern of banned) assert.doesNotMatch(code, pattern, file);
  }
});
