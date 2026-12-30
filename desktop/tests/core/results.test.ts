import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import type {TestContext} from 'node:test';
import type {ApiError, Json} from '../../src/core/errors.ts';
import {bench, call, fact, places, rejects, resultOf, seedConfirmation, send} from '../helpers.ts';
import type {Bench} from '../helpers.ts';

const fields = (error: ApiError) => (error.details as {fields: string[]}).fields;
const count = (f: Bench, table: string) => Number(f.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n);

// T2 做到一半：有一份授权的资料，还有几种不能用的来源
async function working(t: TestContext) {
  const f = await bench(t);
  await f.deliver('T1');
  const ids = {good: await f.material('任务书.pdf', 'a'), hidden: await f.material('报价.xlsx', 'b'),
    outside: await f.material('没授权.pdf', 'c'), elsewhere: '', open: '', foreign: ''};
  const other = await send(f.owner, 'createProject', {name: '另一个', module_id: 'k-test', type_id: null});
  ids.elsewhere = (await send(f.owner, 'registerMaterial', {project_id: other.project_id, name: '别处.pdf',
    rel_path: '项目资料/别处.pdf', sha256: 'd'.repeat(64), size: 1})).material_id;
  const round = await f.round('T2', {material_ids: [ids.good, ids.hidden]});
  await f.hide(ids.hidden);
  await round.card();
  ids.open = (await send(round.gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '判断'})).question_id;

  await send(f.owner, 'authorizeWork', {project_id: other.project_id, step_ids: ['T1'], material_ids: [], waived: []});
  const {run_id} = await send(f.owner, 'startRun', {project_id: other.project_id, step_id: 'T1'});
  const gpt = f.service.connect((await call(f.owner, 'openRunToken', {run_id})).token);
  ids.foreign = (await send(gpt, 'gpt.ask_user', {question: '别处的问题', options: [], affects: '无'})).question_id;
  await send(f.owner, 'answerQuestion', {question_id: ids.foreign, answer: '答了'});
  const good = resultOf('T2', {facts: [fact({material_id: ids.good, page: 1, grade: 'A'}), fact({step: 'T1'}, '◐')]});
  return {f, ids, round, good};
}
type Ids = Awaited<ReturnType<typeof working>>['ids'];
const paper = (material_id: string) => ({material_id, page: 1, grade: 'A'});
const table = (over: {[key: string]: Json} = {}) =>
  ({tables: {清单: {columns: ['名称', '数量'], rows: [{cells: {名称: '桌子', 数量: 2}, ...over}]}}});

const refused: [name: string, patch: (r: any, ids: Ids) => void, at: string, step?: string][] = [
  ['事实没有来源', r => { delete r.facts[0].source; }, 'result.facts.0.source'],
  ['来源是授权之外的资料', (r, ids) => { r.facts[1].source = paper(ids.outside); }, 'facts[1].source'],
  ['来源是隐藏的资料', (r, ids) => { r.facts[1].source = paper(ids.hidden); }, 'facts[1].source'],
  ['来源是别的项目的资料', (r, ids) => { r.facts[1].source = paper(ids.elsewhere); }, 'facts[1].source'],
  ['来源的问题还没回答', (r, ids) => { r.facts[0].source = {question_id: ids.open}; }, 'facts[0].source'],
  ['来源是别的项目的回答', (r, ids) => { r.facts[0].source = {question_id: ids.foreign}; }, 'facts[0].source'],
  ['来源是没用到的结论', r => { r.facts[0].source = {conclusion: '甲.2'}; }, 'facts[0].source'],
  ['来源是没用到的步骤', r => { r.facts[0].source = {step: 'T3'}; }, 'facts[0].source'],
  ['AI 标了 ✔（事实）', r => { r.facts[0].mark = '✔'; }, 'facts[0].mark'],
  ['AI 标了 ✔（表格行）', r => { r.data = table({mark: '✔'}); }, 'data.tables.清单.rows[0].mark'],
  ['表格行的来源不能用', (r, ids) => { r.data = table({source: paper(ids.outside)}); }, 'data.tables.清单.rows[0].source'],
  ['格子不在列名里', r => { r.data = table({cells: {单价: 1}}); }, 'data.tables.清单.rows[0].cells.单价'],
  ['写了不归本步的结论', r => { r.conclusions['甲.2'] = {summary: '越界'}; }, 'conclusions.甲.2'],
  ['写了确认点没要的主线卡栏', r => { r.conclusions['甲.1'].mainline[9] = '多的'; }, 'conclusions.甲.1.mainline.9'],
  ['多写了字段', r => { r.confirmed = true; }, 'result.confirmed'],
  ['标题太长', r => { r.title = '长'.repeat(201); }, 'result.title'],
  ['正文太长', r => { r.narrative = '长'.repeat(24_001); }, 'result.narrative'],
];
for (const [name, patch, at] of refused) {
  test(`GPT 草稿存不进去：${name}`, async t => {
    const {f, ids, round, good} = await working(t);
    const bad = structuredClone(good);
    patch(bad, ids);
    const error = await rejects(round.draft(bad), 'invalid');
    assert.deepEqual(at.startsWith('result.') ? fields(error) : places(error), [at]);
    assert.deepEqual(await round.draft(good), {version: 1}, '改好就能存');
    assert.equal(count(f, 'result_versions'), 2);
  });
}

test('GPT 草稿存不进去：缺必有的列', async t => {
  const f = await bench(t);
  const {draft} = await f.round('T1');
  const bad = resultOf('T1');
  bad.data.tables.清单 = {columns: ['名称'], rows: [{cells: {名称: '桌子'}}]};
  const error = await rejects(draft(bad), 'invalid');
  assert.deepEqual(places(error), ['data.tables.清单.columns']);
  assert.match(JSON.stringify(error.details), /数量/);
  bad.data.tables.清单.columns.push('数量');
  assert.deepEqual(places(await rejects(draft(bad), 'invalid')), ['data.tables.清单.rows[0].cells.数量'], '不知道就写 null');
  bad.data.tables.清单.rows[0].cells.数量 = null;
  await draft(bad);
});

test('有几处不对时一次说全', async t => {
  const {round, good} = await working(t);
  good.facts[0].mark = '✔';
  good.facts[1].source = {step: 'T3'};
  good.conclusions['甲.2'] = {summary: '越界'};
  assert.deepEqual(places(await rejects(round.draft(good), 'invalid')).sort(), ['conclusions.甲.2', 'facts[0].mark', 'facts[1].source']);
});

test('GPT 写的任何文字里都不能有 ✔，并逐处指出；用户可以写', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  const {draft} = await f.round('T2');
  const result = {
    title: '标题 ✔', narrative: '用户已确认✔️', facts: [{text: '✔ 事实', source: {step: 'T1'}, mark: '●'}],
    assumptions: ['好', '✔'], questions: ['✔？'], actions: ['✔ 去办'],
    data: {tables: {'表✔': {columns: ['项✔', '值'], rows: [{cells: {'项✔': '✔', 值: 1}}]}}},
    conclusions: {'甲.1': {summary: '✔ 已定', mainline: {1: '✔ 一'}}},
  };
  assert.deepEqual(places(await rejects(draft(result), 'invalid')), [
    'title', 'narrative', 'facts[0].text', 'assumptions[1]', 'questions[0]', 'actions[0]',
    'data.tables.表✔', 'data.tables.表✔.columns[0]',
    'data.tables.表✔.rows[0].cells.项✔', 'data.tables.表✔.rows[0].cells.项✔',
    'conclusions.甲.1.summary', 'conclusions.甲.1.mainline.1',
  ]);
  await send(f.owner, 'releaseTask', {project_id: f.projectId, step_id: 'T2'});
  await f.save(f.owner, 'T2', result);
});

test('进展、提问、验收说明和偏差里，GPT 也不能写 ✔', async t => {
  const f = await bench(t);
  const {gpt, draft, submit} = await f.round('T1');
  await draft(resultOf('T1'));
  const refusedAt = async (promise: Promise<unknown>) => places(await rejects(promise, 'invalid'));
  assert.deepEqual(await refusedAt(send(gpt, 'gpt.save_progress', {done: ['看完', '✔ 清单'], next: '✔', blockers: ['✔']})),
    ['done[1]', 'next', 'blockers[0]']);
  assert.deepEqual(await refusedAt(send(gpt, 'gpt.ask_user', {question: '✔？', options: ['甲', '✔'], affects: '✔'})),
    ['question', 'options[1]', 'affects']);
  assert.deepEqual(await refusedAt(send(gpt, 'gpt.report_deviation', {what: '✔', why: '✔'})), ['what', 'why']);
  assert.deepEqual(await refusedAt(submit([{item: '有依据', ok: true, note: '用户 ✔ 过'}])), ['answers[0].note']);
  assert.equal(count(f, 'run_notes') + count(f, 'questions'), 0);
});

test('和 ✔ 长得像的符号，GPT 也不能写', async t => {
  const f = await bench(t);
  const {gpt, draft} = await f.round('T1');
  for (const mark of ['✓', '✅', '☑', '☑️', '🗸']) {
    assert.deepEqual(places(await rejects(draft(resultOf('T1', {narrative: `用户${mark}过`})), 'invalid')), ['narrative'], mark);
    assert.deepEqual(places(await rejects(send(gpt, 'gpt.report_deviation', {what: mark, why: '无'}), 'invalid')), ['what'], mark);
  }
  await draft(resultOf('T1', {narrative: '√2 约 1.41，× 不算，●◐○ 能写'}));
});

test('工作卡不透露隐藏的和授权之外的资料', async t => {
  const f = await bench(t);
  const shown = await f.material('任务书.pdf', 'a');
  const hidden = await f.material('报价.xlsx', 'b');
  const outside = await f.material('合同.pdf', 'c');
  await f.hide(hidden);
  const facts = [shown, hidden, outside].map(id => ({...fact(paper(id)), text: `摘自第 ${[shown, hidden, outside].indexOf(id)} 份`}));
  const result = resultOf('T1', {facts});
  result.data.tables.清单.rows[0].source = paper(hidden);
  await f.save(f.owner, 'T1', result);
  await f.material('报价.xlsx', 'd');
  await f.material('合同.pdf', 'e');
  await f.material('任务书.pdf', 'f');

  const first = await f.round('T1', {material_ids: [shown, hidden]});
  const read = await first.card();
  for (const secret of [hidden, outside, '报价', '合同']) assert.ok(!JSON.stringify(read).includes(secret), secret);
  assert.deepEqual(read.draft.stale, [
    {kind: 'material', id: shown, name: '任务书.pdf', version: 1, current_version: 2, reason: '有新版', cited_at: ['facts[0]']},
    {reason: '有新版', cited_at: ['facts[1]', 'data.tables.清单.rows[0]']},
    {reason: '有新版', cited_at: ['facts[2]']},
  ]);
  assert.deepEqual(read.draft.result.facts.map((item: any) => [item.text, item.source]), [
    ['摘自第 0 份', paper(shown)], ['摘自第 1 份', {page: 1, grade: 'A'}], ['摘自第 2 份', {page: 1, grade: 'A'}]]);
  assert.deepEqual(read.draft.result.data.tables.清单.rows[0].source, {page: 1, grade: 'A'});
  await first.stop();

  // 下一步看到的上游内容也一样
  await f.save(f.owner, 'T1', result, {expected_version: 1, origin: 'external'});
  const second = await (await f.round('T2')).card();
  for (const secret of [shown, hidden, outside]) assert.ok(!JSON.stringify(second).includes(secret), secret);
  assert.equal(second.upstream[0].content.facts[1].text, '摘自第 1 份');
});

test('这一轮不能用的资料，变化里不说是哪一份：开工后就隐藏的、做到一半隐藏的、授权里去掉的', async t => {
  const f = await bench(t);
  const id = await f.material('报价.xlsx', 'a');
  const {card, draft} = await f.round('T1', {material_ids: [id]});
  await card();
  await f.material('报价.XLSX', 'b');
  await f.hide(id);
  const error = await rejects(draft(resultOf('T1', {facts: [fact(paper(id))]})), 'invalid');
  assert.ok(!JSON.stringify(error.details).includes('XLSX'));
  const gone = [{kind: 'material', change: '没有了'}];
  assert.deepEqual((await card()).changes, gone);
  assert.deepEqual((await card()).changes, []);

  // 上次读工作卡以后，GPT 可能连名字都没见过
  const secret = await f.material('赔偿协议.pdf', 'c');
  await send(f.owner, 'releaseTask', {project_id: f.projectId, step_id: 'T1'});
  const next = await f.round('T1', {material_ids: [secret]});
  await f.hide(secret);
  assert.deepEqual((await next.card()).changes, gone);
  await f.hide(secret, false);
  assert.deepEqual((await next.card()).changes, [{kind: 'material', id: secret, name: '赔偿协议.pdf', version: 1, change: '新增'}]);
  await f.authorize('T1');
  assert.deepEqual((await next.card()).changes, gone);
});

test('用户改的成果可以标 ✔，并记为用户改的', async t => {
  const f = await bench(t);
  const hidden = await f.material('报价.xlsx', 'a');
  await f.hide(hidden);
  const {draft, submit} = await f.round('T1');
  await draft(resultOf('T1'));
  await submit();
  const result = resultOf('T1', {facts: [fact(paper(hidden), '✔')]});
  assert.deepEqual(await f.save(f.member, 'T1', result, {expected_version: 1}), {version: 2});
  const read = await call(f.reader, 'readResult', {project_id: f.projectId, step_id: 'T1'});
  assert.deepEqual([read.version, read.latest_version, read.submitted_version, read.origin, read.author, read.result],
    [2, 2, 2, 'user', {user_id: f.users.member, name: '钱乙'}, result]);
  assert.deepEqual(read.basis.map((item: any) => [item.kind, item.id, item.name, item.version]), [['material', hidden, '报价.xlsx', 1]]);
  const first = await call(f.reader, 'readResult', {project_id: f.projectId, step_id: 'T1', version: 1});
  assert.equal(first.origin, 'gpt');
  await rejects(call(f.reader, 'readResult', {project_id: f.projectId, step_id: 'T1', version: 3}), 'not_found');
  await rejects(call(f.reader, 'readResult', {project_id: f.projectId, step_id: 'T2'}), 'not_found');
});

test('用户交的成果也要查来源、查齐不齐', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  const bad = resultOf('T2', {facts: [fact({material_id: randomUUID(), page: 1, grade: 'A'})]});
  delete bad.conclusions;
  assert.deepEqual(places(await rejects(f.save(f.owner, 'T2', bad), 'invalid')), ['facts[0].source', 'conclusions.甲.1']);
  await rejects(f.save(f.reader, 'T2', resultOf('T2')), 'forbidden');
  await rejects(f.save(f.outsider, 'T2', resultOf('T2')), 'not_found');
  await rejects(f.save(f.owner, 'T2', resultOf('T2'), {origin: 'gpt'}), 'invalid');
  assert.equal((await f.step('T2')).state, '还没做');
});

test('别人先存了新版：changed；已确认的要先撤回：blocked', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  const error = await rejects(f.save(f.member, 'T2', resultOf('T2')), 'changed');
  assert.deepEqual(error.details, {latest_version: 1});
  seedConfirmation(f.db, f.projectId, 'T2', '甲.1');
  assert.match((await rejects(f.save(f.owner, 'T2', resultOf('T2'), {expected_version: 1}), 'blocked')).message, /先撤回确认/);
  seedConfirmation(f.db, f.projectId, 'T2', '甲.1', 'withdrawn');
  await f.save(f.owner, 'T2', resultOf('T2'), {expected_version: 1});
});

test('登记“外部已有”的成果不要求前面做完；自己写的要', async t => {
  const f = await bench(t);
  const error = await rejects(f.save(f.owner, 'T2', resultOf('T2')), 'blocked');
  assert.deepEqual(error.details, {missing: [{id: 'T1', reason: '还没交回'}]});
  await f.save(f.owner, 'T2', resultOf('T2'), {origin: 'external'});
  const read = await call(f.reader, 'readResult', {project_id: f.projectId, step_id: 'T2'});
  assert.deepEqual([read.origin, read.basis, (await f.step('T2')).state], ['external', [], '做完了']);
  await f.deliver('T3');
});

test('负责人写明跳过的上游：自己写的成果也不要求、不记进依据', async t => {
  const f = await bench(t);
  await f.authorize('T2', {waived: ['T1']});
  await f.save(f.member, 'T2', resultOf('T2'));
  await f.deliver('T1');
  await f.save(f.member, 'T2', resultOf('T2'), {expected_version: 1});
  const read = await call(f.reader, 'readResult', {project_id: f.projectId, step_id: 'T2'});
  assert.deepEqual([read.version, read.basis], [2, []]);
});

test('用户凭证调不了 gpt. 方法', async t => {
  const f = await bench(t);
  await f.round('T1');
  for (const name of ['get_work_card', 'list_materials', 'search_materials', 'read_pages', 'view_page', 'save_progress', 'save_draft', 'ask_user', 'submit_package', 'report_deviation']) {
    const error = await rejects(send(f.owner, `gpt.${name}`), 'forbidden');
    assert.match(error.message, /只能由 GPT/);
  }
});

test('GPT 传 project_id、task_id 或 origin：invalid', async t => {
  const f = await bench(t);
  const material_id = await f.material('规划条件.pdf', 'a');
  await f.pages(material_id, 8);
  const {gpt} = await f.round('T1', {material_ids: [material_id]});
  const inputs: {[name: string]: {[key: string]: Json}} = {
    'gpt.get_work_card': {}, 'gpt.list_materials': {},
    'gpt.search_materials': {query: '层数'}, 'gpt.read_pages': {material_id, from: 1, to: 2}, 'gpt.view_page': {material_id, page: 1},
    'gpt.save_progress': {done: [], next: '写清单', blockers: []},
    'gpt.save_draft': {result: resultOf('T1')},
    'gpt.ask_user': {question: '几层？', options: [], affects: '清单'},
    'gpt.report_deviation': {what: '少一步', why: '没有资料'},
    'gpt.submit_package': {answers: [{item: '有依据', ok: true, note: ''}]},
  };
  for (const [name, input] of Object.entries(inputs)) {
    const run = (extra: {[key: string]: Json}) =>
      /get|list|search|read|view/.test(name) ? call(gpt, name, {...input, ...extra}) : send(gpt, name, {...input, ...extra});
    for (const field of ['project_id', 'task_id', 'origin']) {
      assert.deepEqual(fields(await rejects(run({[field]: 'user'}), 'invalid')), [field], name);
    }
    const done = await run({});
    if (name === 'gpt.ask_user') await send(f.owner, 'answerQuestion', {question_id: done.question_id, answer: '三层'});
  }
});

test('工作卡：做什么、怎么做、上游内容、上次的草稿和续接点', async t => {
  const f = await bench(t);
  await f.deliver('T1', {narrative: '清单说明'});
  const first = await f.round('T2', {client: f.member});
  await send(first.gpt, 'gpt.save_progress', {done: ['看完清单'], next: '写判断', blockers: ['缺面积']});
  await send(first.gpt, 'gpt.report_deviation', {what: '少一步', why: '没有资料'});
  const half = {...resultOf('T2'), conclusions: {'甲.1': {summary: ''}}};
  await first.draft(half);
  await first.stop();

  const {card} = await f.round('T2');
  const read = await card();
  assert.equal(read.project_name, '测试项目');
  assert.deepEqual(read.step, {id: 'T2', title: '判断'});
  assert.deepEqual(read.checklist, ['有依据']);
  assert.deepEqual(read.tables, {});
  assert.deepEqual(read.conclusions, [{id: '甲.1', mainline: ['1']}]);
  assert.deepEqual(read.method.map((item: any) => [item.skill, item.heading]), [['test-skill', '判断']]);
  assert.match(read.method[0].text, /按清单逐条判断/);
  assert.deepEqual(read.upstream.map((item: any) => [item.kind, item.id, item.name, item.version, item.content.narrative]),
    [['result', 'T1', '收集', 1, '清单说明']]);
  assert.deepEqual([read.draft.version, read.draft.origin, read.draft.result, read.draft.stale], [1, 'gpt', half, []]);
  assert.deepEqual(read.progress, {done: ['看完清单'], next: '写判断', blockers: ['缺面积'], saved_at: f.at(0).toISOString()});
  assert.deepEqual([read.returned_reason, read.questions, read.changes], [null, [], []]);
  assert.equal(count(f, 'run_notes'), 2);
});

test('工作卡里有退回原因；交回后就清掉', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  f.sendBack('T1', '缺数量');
  const {card, draft, submit} = await f.round('T1');
  const read = await card();
  assert.deepEqual([read.returned_reason, read.draft.version, read.tables], ['缺数量', 1, {清单: ['名称', '数量']}]);
  await draft(resultOf('T1'));
  await submit();
  assert.equal((await f.step('T1')).returned_reason, null);
});

test('GPT 看到的资料只有授权的、没隐藏的，不带路径和哈希', async t => {
  const f = await bench(t);
  const shown = await f.material('任务书.pdf', 'a');
  const hidden = await f.material('报价.xlsx', 'b');
  await f.material('没授权.pdf', 'c');
  await f.hide(hidden);
  const {gpt} = await f.round('T1', {material_ids: [shown, hidden]});
  assert.deepEqual(await call(gpt, 'gpt.list_materials'), [{material_id: shown, name: '任务书.pdf', version: 1}]);
});

test('交回时逐条回答验收清单；有一条“没有”就交不回', async t => {
  const f = await bench(t);
  f.changeDefinition(step => { step('T1').checklist = ['有依据', '有数量']; });
  const {draft, submit, run_id} = await f.round('T1');
  await draft(resultOf('T1'));
  const yes = (item: string) => ({item, ok: true, note: ''});
  const details = async (answers: Json) => (await rejects(submit(answers), 'invalid')).details;
  assert.deepEqual(await details([yes('有依据')]), {missing: ['有数量'], extra: []});
  assert.deepEqual(await details([yes('有依据'), yes('有依据'), yes('有数量')]), {missing: [], extra: ['有依据']});
  assert.deepEqual(await details([yes('有依据'), yes('有数量'), yes('别的')]), {missing: [], extra: ['别的']});
  const error = await rejects(submit([yes('有依据'), {item: '有数量', ok: false, note: '资料里没写'}]), 'blocked');
  assert.deepEqual(error.details, {items: ['有数量']});
  assert.equal((await f.step('T1')).state, '正在做');

  assert.deepEqual(await submit([yes('有数量'), yes('有依据')]), {version: 1});
  const first = await f.step('T1');
  assert.deepEqual([first.state, first.version, first.working], ['做完了', 1, null]);
  assert.equal(f.db.prepare('SELECT end_reason FROM runs WHERE id = ?').get(run_id)!.end_reason, '已交回');
  assert.match((await rejects(draft(resultOf('T1')), 'forbidden')).message, /这一轮已经结束/);
});

test('交回时缺结论、缺主线卡文字或缺表：交不回，说清缺什么', async t => {
  const f = await bench(t);
  const lacks = async (round: Awaited<ReturnType<Bench['round']>>, result: any) => {
    await round.draft(result);
    return places(await rejects(round.submit(), 'invalid'));
  };
  const first = await f.round('T1');
  const {data: _, ...noTable} = resultOf('T1');
  assert.deepEqual(await lacks(first, noTable), ['data.tables.清单']);
  await first.draft(resultOf('T1'));
  await first.submit();

  const second = await f.round('T2');
  const {conclusions: __, ...none} = resultOf('T2');
  assert.deepEqual(await lacks(second, none), ['conclusions.甲.1']);
  assert.deepEqual(await lacks(second, {...none, conclusions: {'甲.1': {summary: ' '}}}),
    ['conclusions.甲.1.summary', 'conclusions.甲.1.mainline.1']);
  assert.deepEqual(await lacks(second, {...none, conclusions: {'甲.1': {summary: '有', mainline: {1: ''}}}}),
    ['conclusions.甲.1.mainline.1']);
  await second.draft(resultOf('T2'));
  await second.submit();
});

test('没存过草稿不能交回', async t => {
  const f = await bench(t);
  const first = await f.round('T1');
  await rejects(first.submit(), 'blocked');
  await first.draft(resultOf('T1'));
  await first.stop();
  const second = await f.round('T1');
  await rejects(second.submit(), 'blocked'); // 上一轮的草稿要在这一轮再存一次
  await second.draft(resultOf('T1'));
  await second.submit();
});

test('做的时候结论被确认了：要先撤回才能交回', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  const {draft, submit} = await f.round('T2');
  await draft(resultOf('T2', {summary: '第二稿'}));
  seedConfirmation(f.db, f.projectId, 'T2', '甲.1');
  assert.match((await rejects(submit(), 'blocked')).message, /先撤回确认/);
});

test('提问后转为“等你”，回答后回到“正在做”，回答记下是谁答的', async t => {
  const f = await bench(t);
  const {gpt, draft, card} = await f.round('T1', {client: f.owner});
  const ask = async (question: string) =>
    (await send(gpt, 'gpt.ask_user', {question, options: ['是', '否'], affects: '数量'})).question_id;
  const status = () => f.db.prepare("SELECT status FROM tasks WHERE step_id = 'T1'").get()!.status;
  const answer = (question_id: string, text = '是', client = f.member) => send(client, 'answerQuestion', {question_id, answer: text});
  const first = await ask('要桌子吗？');
  const second = await ask('要椅子吗？');
  assert.deepEqual([status(), (await f.step('T1')).state], ['waiting', '等你']);
  const {todo} = await f.progress();
  assert.deepEqual(todo.map((item: any) => [item.kind, item.question_id, item.step_id, item.question, item.options, item.affects]),
    [['question', first, 'T1', '要桌子吗？', ['是', '否'], '数量'], ['question', second, 'T1', '要椅子吗？', ['是', '否'], '数量']]);
  await draft(resultOf('T1')); // 等的时候照样能写

  await rejects(answer(first, '是', f.reader), 'forbidden');
  await rejects(answer(first, '是', f.outsider), 'not_found');
  await rejects(answer(first, ' '), 'invalid');
  assert.deepEqual(await answer(first), {version: 1});
  assert.equal(status(), 'waiting');
  await answer(second);
  assert.deepEqual([status(), (await f.step('T1')).state, (await f.progress()).todo], ['running', '正在做', []]);
  assert.deepEqual(f.db.prepare('SELECT version, created_by FROM answer_versions WHERE question_id = ?').all(first).map(row => ({...row})),
    [{version: 1, created_by: f.users.member}]);
  assert.deepEqual(await answer(first, '否', f.owner), {version: 2});
  assert.deepEqual((await card()).questions.map((item: any) => [item.question, item.answer]), [['要桌子吗？', '否'], ['要椅子吗？', '是']]);
  await rejects(send(gpt, 'gpt.ask_user', {question: '？', options: Array(7).fill('甲'), affects: '数量'}), 'invalid');
});

test('还有没回答的问题时交不回', async t => {
  const f = await bench(t);
  const first = await f.round('T1');
  const {question_id} = await send(first.gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '清单'});
  await first.stop();
  const {draft, submit} = await f.round('T1'); // 上一轮问的也算
  await draft(resultOf('T1'));
  assert.deepEqual((await rejects(submit(), 'blocked')).details, {questions: [{question_id, question: '几层？'}]});
  await send(f.owner, 'answerQuestion', {question_id, answer: '三层'});
  await submit();
});

test('已交回和已退回的步骤，没答的问题不再列为待办，也不显示“等你”', async t => {
  const f = await bench(t);
  const first = await f.round('T1');
  await send(first.gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '清单'});
  await first.stop();
  const now = async () => {
    const {steps, todo} = await f.progress();
    return [steps[0].state, todo.length];
  };
  assert.deepEqual(await now(), ['等你', 1]);
  await f.deliver('T1');
  assert.deepEqual(await now(), ['做完了', 0]);
  f.sendBack('T1');
  assert.deepEqual(await now(), ['已退回', 0]);
  await f.round('T1');
  assert.deepEqual(await now(), ['等你', 1], '重做时又要答');
});

test('这一轮停了以后才回答：转为“停下了”，不会变成有人在做', async t => {
  const f = await bench(t);
  const first = await f.round('T1');
  const {question_id} = await send(first.gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '清单'});
  await first.stop();
  assert.equal((await f.step('T1')).state, '等你');
  await send(f.owner, 'answerQuestion', {question_id, answer: '三层'});
  assert.equal((await f.step('T1')).state, '停下了');

  const second = await f.round('T1');
  const next = await send(second.gpt, 'gpt.ask_user', {question: '几间？', options: [], affects: '清单'});
  f.clock.now = f.at(20);
  await send(f.owner, 'answerQuestion', {question_id: next.question_id, answer: '两间'});
  assert.equal(f.db.prepare("SELECT status FROM tasks WHERE step_id = 'T1'").get()!.status, 'paused');
});

test('别人在做的包，用户改不了它的成果', async t => {
  const f = await bench(t);
  await f.round('T1', {client: f.member});
  for (const client of [f.owner, f.member]) {
    const error = await rejects(f.save(client, 'T1', resultOf('T1')), 'busy');
    assert.equal((error.details as {name: string}).name, '钱乙');
  }
  // 过期以后能改；再收回那一轮，也不会把已交回的改成停下
  f.clock.now = f.at(20);
  await f.save(f.owner, 'T1', resultOf('T1'));
  await send(f.owner, 'releaseTask', {project_id: f.projectId, step_id: 'T1'});
  assert.equal((await f.step('T1')).state, '做完了');
});

test('进度只用这几个词，并说明谁在做、谁在复核', async t => {
  const f = await bench(t);
  const state = async (id: string) => (await f.step(id)).state;
  assert.deepEqual((await f.progress()).steps.map((item: any) => [item.step_id, item.state, item.version, item.latest_version]),
    ['T1', 'T2', 'T3', 'T4', 'T5'].map(id => [id, '还没做', null, null]));
  const {run_id} = await f.round('T1', {client: f.member});
  const first = await f.step('T1');
  assert.equal(first.state, '正在做');
  assert.deepEqual(first.working, {run_id, user_id: f.users.member, name: '钱乙', expires_at: f.at(15).toISOString()});
  f.clock.now = f.at(16);
  assert.deepEqual([await state('T1'), (await f.step('T1')).working], ['停下了', null]);
  await f.deliver('T1');
  assert.equal(await state('T1'), '做完了');
  f.sendBack('T1', '缺数量');
  assert.deepEqual([await state('T1'), (await f.step('T1')).returned_reason], ['已退回', '缺数量']);
  await f.deliver('T1');

  await f.deliver('T2');
  const review = await f.review('P1');
  const reviewed = await f.step('T2');
  assert.deepEqual([reviewed.state, reviewed.working], ['做完了', null]);
  assert.deepEqual(reviewed.reviewing, {run_id: review.run_id, user_id: f.users.member, name: '钱乙', expires_at: f.at(31).toISOString()});
});

test('查一次进度只读一遍流程定义，下一次重新读', async t => {
  const f = await bench(t);
  for (const step of ['T1', 'T2', 'T3']) await f.deliver(step);
  await f.request('P1');
  await f.request('P2');
  const parse = t.mock.method(JSON, 'parse');
  const reads = async () => {
    parse.mock.resetCalls();
    await f.progress();
    return parse.mock.calls.filter(item => String(item.arguments[0]).startsWith('{"format":')).length;
  };
  assert.deepEqual([await reads(), await reads()], [1, 1]);
  f.changeDefinition(step => { step('T1').title = '改了名'; });
  assert.equal((await f.step('T1')).title, '改了名');
});

test('进度里列出待确认的卡', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await f.deliver('T2');
  await f.deliver('T3');
  const states = async () => (await f.progress()).steps.map((item: any) => item.conclusions);
  assert.deepEqual((await f.progress()).todo, []);
  const [first, second] = [await f.request('P1'), await f.request('P2')];
  const card = {kind: 'confirmation', requested_at: f.at(0).toISOString()};
  const later = {...card, confirmation_id: second, point_id: 'P2', title: '确认任务'};
  assert.deepEqual((await f.progress()).todo,
    [{...card, confirmation_id: first, point_id: 'P1', title: '确认判断', can_confirm: true}, {...later, can_confirm: false}]);
  await f.confirm(first);
  assert.deepEqual((await f.progress()).todo, [{...later, can_confirm: true}]);
  assert.deepEqual(await states(), [[], [{id: '甲.1', state: '已确认'}], [{id: '甲.2', state: '已交回'}], [], [{id: '乙.1', state: '没有'}]]);
  await f.deliver('T3', {summary: '第二稿'});
  assert.deepEqual((await f.progress()).todo, [], '内容变了的卡不再列出');
  await rejects(call(f.outsider, 'getProgress', {project_id: f.projectId}), 'not_found');
});
