import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import type {TestContext} from 'node:test';
import type {Json} from '../../src/core/errors.ts';
import type {Client} from '../../src/core/service.ts';
import {bench, call, fact, moduleVariant, rejects, resultOf, seenIn, send, shownIn} from '../helpers.ts';
import type {Bench} from '../helpers.ts';

// bench 自带的项目当上级项目

const carry = (f: Bench, conclusions: string[], o: {client?: Client; from?: string; type_id?: string | null; name?: string} = {}) =>
  send(o.client ?? f.owner, 'createProject', {name: o.name ?? '下级项目', module_id: 'k-test', type_id: o.type_id ?? null,
    parent: {project_id: o.from ?? f.projectId, conclusions}});

// 对某一个项目做事；bench 上的同名方法只管上级项目
function on(f: Bench, project_id: string) {
  const progress = (client: Client = f.owner) => call(client, 'getProgress', {project_id});
  const step = async (step_id: string) => (await progress()).steps.find((item: any) => item.step_id === step_id);
  const authorize = (step_id: string, o: {material_ids?: string[]; waived?: string[]} = {}) =>
    send(f.owner, 'authorizeWork', {project_id, step_ids: [step_id], material_ids: [], waived: [], ...o});
  const start = (step_id: string, client: Client = f.owner) => send(client, 'startRun', {project_id, step_id});
  return {
    project_id, progress, step, authorize, start,
    info: (client: Client = f.owner) => call(client, 'getProject', {project_id}),
    changed: async (): Promise<string[]> => (await call(f.owner, 'getProject', {project_id})).parent.changed,
    async stale(step_id: string) {
      return (await step(step_id)).stale.map((item: any) => [item.kind, item.id, item.reason, item.cited_at]);
    },
    // 用户直接交一份
    async deliver(step_id: string, extra: {[key: string]: Json} = {}) {
      const {latest_version} = await step(step_id);
      return send(f.owner, 'saveUserResult',
        {project_id, step_id, expected_version: latest_version ?? 0, result: resultOf(step_id, extra), origin: 'user'});
    },
    async confirm(point_id: string) {
      const {confirmation_id} = await send(f.owner, 'requestConfirmation', {project_id, point_id});
      await send(f.owner, 'confirm', {confirmation_id, review_id: null});
      return String(confirmation_id);
    },
    withdraw: (confirmation_id: string) => send(f.owner, 'withdrawConfirmation', {confirmation_id, reason: '要改'}),
    async acknowledge(step_id: string) {
      const shown = await step(step_id);
      return send(f.owner, 'acknowledgeChanges',
        {project_id, step_id, version: shownIn(shown), note: '看过', seen: seenIn(shown.stale)});
    },
    async round(step_id: string, client: Client = f.owner) {
      await authorize(step_id);
      const {run_id} = await start(step_id, client);
      const gpt = f.service.connect((await call(client, 'openRunToken', {run_id})).token);
      return {
        run_id, gpt,
        card: () => call(gpt, 'gpt.get_work_card'),
        draft: (result: Json) => send(gpt, 'gpt.save_draft', {result}),
        submit: () => send(gpt, 'gpt.submit_package', {answers: [{item: '有依据', ok: true, note: ''}]}),
      };
    },
  };
}

// 上级做完并确认了两条结论
async function ready(t: TestContext, options: Parameters<typeof bench>[1] = {}) {
  const f = await bench(t, options);
  const up = on(f, f.projectId);
  await up.deliver('T1');
  await up.deliver('T2');
  const first = await up.confirm('P1');
  await up.deliver('T3');
  const second = await up.confirm('P2');
  return {f, up, first, second};
}

async function childOf(f: Bench, conclusions: string[], o: Parameters<typeof carry>[2] = {}) {
  return on(f, (await carry(f, conclusions, o)).project_id);
}

const reasons = async (promise: Promise<unknown>) => (await rejects(promise, 'blocked')).details;
const fromParent = (conclusion = '甲.1') => ({facts: [fact({conclusion})]});

test('转出后，下级第一步的工作卡里有上级结论', async t => {
  const {f, up} = await ready(t);
  const down = await childOf(f, ['甲.2', '甲.1']);
  const info = await down.info();
  const {conclusions: _, ...parent} = info.parent; // 带下来的内容另有一条测试
  assert.deepEqual(parent, {project_id: f.projectId, name: '测试项目', changed: []});
  assert.deepEqual(info.children, []);
  assert.deepEqual(info.members.map((item: any) => [item.user_id, item.role]), [[f.users.owner, '负责人']]);
  assert.deepEqual((await up.info()).children, [{project_id: down.project_id, name: '下级项目'}]);
  // 只记编号，不复制内容
  assert.deepEqual(f.db.prepare('SELECT conclusion, parent_id FROM project_inputs WHERE project_id = ? ORDER BY rowid')
    .all(down.project_id).map(row => [row.conclusion, row.parent_id]), [['甲.2', f.projectId], ['甲.1', f.projectId]]);

  const round = await down.round('T1');
  const card = await round.card();
  assert.deepEqual(card.upstream.map((item: any) => [item.kind, item.id, item.version, item.state, item.content]), [
    ['parent', '甲.2', 1, '已确认', {summary: '第一稿', mainline: {2: '任务：第一稿'}}],
    ['parent', '甲.1', 1, '已确认', {summary: '第一稿', mainline: {1: '判断：第一稿'}}],
  ]);
  await round.draft(resultOf('T1', fromParent()));
  await round.submit();
  assert.equal((await down.step('T1')).state, '做完了');
});

test('没确认的结论不能转出；不是上级负责人不能转出', async t => {
  const f = await bench(t);
  const up = on(f, f.projectId);
  const projects = () => f.db.prepare('SELECT count(*) AS n FROM projects').get()!.n;

  await up.deliver('T1');
  await up.deliver('T2');
  assert.deepEqual(await reasons(carry(f, ['甲.1'])), {reasons: ['上级项目的结论「甲.1」还没有确认。']});
  const first = await up.confirm('P1');
  await up.deliver('T3');
  // 一条需要重看、一条没确认、一条没做，一次说全
  await up.deliver('T1', {narrative: '第二稿'});
  assert.deepEqual(await reasons(carry(f, ['甲.1', '甲.2', '乙.1'])),
    {reasons: ['上级项目的结论「甲.1」需要重看。', '上级项目的结论「甲.2」还没有确认。', '上级项目的结论「乙.1」还没有交回。']});
  await up.withdraw(first);
  assert.deepEqual(await reasons(carry(f, ['甲.1'])), {reasons: ['上级项目的结论「甲.1」确认已撤回。']});

  await up.acknowledge('T2');
  await up.confirm('P1');
  const unknown = await rejects(carry(f, ['甲.1', '没这条']), 'invalid');
  assert.deepEqual(unknown.details, {ids: ['没这条'], reasons: ['上级项目里没有结论「没这条」。']});
  // 不存在的和没准备好的一起列
  await up.deliver('T5');
  const mixed = await rejects(carry(f, ['甲.1', '没这条', '乙.1']), 'invalid');
  assert.deepEqual(mixed.details,
    {ids: ['没这条'], reasons: ['上级项目里没有结论「没这条」。', '上级项目的结论「乙.1」还没有确认。']});
  assert.equal((await rejects(carry(f, []), 'invalid')).message, '请至少选一条要带给下级项目的结论。');
  assert.equal((await rejects(carry(f, ['甲.1', '甲.1']), 'invalid')).message, '同一条结论选了两次，请每条只选一次。');

  // 上级的成员、只读和外人；答复和别的操作一样
  for (const client of [f.member, f.reader]) {
    const error = await rejects(carry(f, ['甲.1'], {client}), 'forbidden');
    const usual = await rejects(send(client, 'setMember', {project_id: f.projectId, user_id: f.users.reader, role: null}), 'forbidden');
    assert.deepEqual([error.message, error.details], [usual.message, usual.details]);
  }
  const hidden = await rejects(call(f.outsider, 'getProject', {project_id: f.projectId}), 'not_found');
  for (const from of [f.projectId, '没有这个项目']) {
    const error = await rejects(carry(f, ['甲.1'], {client: f.outsider, from}), 'not_found');
    assert.deepEqual([error.message, error.details], [hidden.message, hidden.details]);
  }
  assert.equal(projects(), 1);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM project_inputs').get()!.n, 0);
  await carry(f, ['甲.1']);
  assert.equal(projects(), 2);
});

test('下级的定义里没有接收上级结论的步骤，不能转出', async t => {
  const {f} = await ready(t, {modules: moduleVariant(t, step => { step('T1').inputs.from_parent = false; })});
  await rejects(carry(f, ['甲.1']), 'invalid');
});

test('上级结论改了并重新确认：下级第一步“需要重看”，后面的步骤“上游要重看”', async t => {
  const {f, up, first} = await ready(t);
  const down = await childOf(f, ['甲.1']);
  await down.deliver('T1', fromParent());
  await down.deliver('T2');

  await up.withdraw(first);
  await up.deliver('T2', {summary: '第二稿'});
  await up.confirm('P1');
  const [one, two] = (await down.progress()).steps;
  assert.deepEqual([one.state, two.state], ['需要重看', '需要重看']);
  assert.deepEqual(await down.stale('T1'), [['parent', '甲.1', '有新版', ['facts[0]']]]);
  assert.deepEqual((await down.stale('T2')).map((item: any) => [item[1], item[2]]), [['T1', '上游要重看']]);
  assert.deepEqual(await down.changed(), ['甲.1']);

  await down.acknowledge('T1');
  assert.deepEqual([(await down.step('T1')).state, (await down.step('T2')).state, await down.changed()], ['做完了', '做完了', []]);
});

test('上级撤回确认：下级同样提示，且不能新开工', async t => {
  const {f, up, first} = await ready(t);
  const down = await childOf(f, ['甲.1']);
  await down.deliver('T1');
  const fresh = await childOf(f, ['甲.1']);

  await up.withdraw(first);
  assert.deepEqual(await down.stale('T1'), [['parent', '甲.1', '已撤回确认', []]]);
  assert.equal((await down.step('T1')).state, '需要重看');
  // 还没开始做的下级，步骤上没有提示，但项目上有
  assert.deepEqual([await down.changed(), await fresh.changed()], [['甲.1'], ['甲.1']]);
  await fresh.authorize('T1');
  assert.deepEqual(await reasons(fresh.start('T1')), {missing: [{id: '甲.1', reason: '上级项目里确认已撤回'}]});
  await down.authorize('T2');
  assert.deepEqual(await reasons(down.start('T2')), {missing: [{id: 'T1', reason: '需要重看'}]});

  await up.confirm('P1');
  assert.deepEqual([await down.changed(), await fresh.changed()], [[], []]);
  await fresh.start('T1');
});

test('上级交回了新版还没确认：下级当作没确认，不能新开工', async t => {
  const {f, up, first} = await ready(t);
  const down = await childOf(f, ['甲.1']);
  const fresh = await childOf(f, ['甲.1']);
  await down.deliver('T1', fromParent());

  await up.withdraw(first);
  await up.deliver('T2', {summary: '第二稿'});
  assert.deepEqual(await down.stale('T1'), [['parent', '甲.1', '有新版', ['facts[0]']]]);
  assert.deepEqual([await down.changed(), await fresh.changed()], [['甲.1'], ['甲.1']]);
  await fresh.authorize('T1');
  assert.deepEqual(await reasons(fresh.start('T1')), {missing: [{id: '甲.1', reason: '上级项目里还没有确认'}]});
  // 点“看过，不用改”能消掉步骤上的提示，项目上的要等上级确认
  await down.acknowledge('T1');
  assert.deepEqual([(await down.step('T1')).state, await down.changed()], ['做完了', ['甲.1']]);
  await up.confirm('P1');
  assert.deepEqual(await down.changed(), []);
});

test('上级改了没带下去的结论：下级没有提示', async t => {
  const {f, up, second} = await ready(t);
  const down = await childOf(f, ['甲.1']);
  await down.deliver('T1', fromParent());
  await down.deliver('T2');
  const before = await down.progress();

  await up.withdraw(second);
  await up.deliver('T3', {summary: '第二稿'});
  assert.deepEqual([await down.progress(), await down.changed()], [before, []]);
  await up.confirm('P2');
  assert.deepEqual([await down.progress(), await down.changed()], [before, []]);
});

test('下级改了什么，上级都不受影响', async t => {
  const {f, up, first} = await ready(t);
  const down = await childOf(f, ['甲.1', '甲.2']);
  const snapshot = async () => ({
    project: await up.info(), progress: await up.progress(),
    mainline: await call(f.owner, 'getMainline', {project_id: f.projectId}),
    card: await call(f.owner, 'getConfirmation', {confirmation_id: first}),
  });
  const before = await snapshot();

  await down.deliver('T1', fromParent());
  await down.deliver('T2', {summary: '下级的判断'});
  const card = await down.confirm('P1');
  await down.withdraw(card);
  await down.deliver('T1', {narrative: '第二稿'});
  await down.acknowledge('T2');
  await down.confirm('P1');
  const round = await down.round('T3');
  await round.draft(resultOf('T3'));
  await round.submit();

  assert.deepEqual(await snapshot(), before);
});

test('下级成员不是上级成员：看得到带下来的结论，打不开上级项目', async t => {
  const f = await bench(t);
  const up = on(f, f.projectId);
  const material_id = await f.material('上级内部资料.pdf', 'a');
  await up.authorize('T1', {material_ids: [material_id]});
  await up.deliver('T1', {title: '上级内部标题', narrative: '上级内部正文',
    facts: [fact({material_id, page: 3, grade: 'A'})]});
  await up.authorize('T2', {material_ids: [material_id]});
  await up.deliver('T2', {narrative: '上级内部正文', facts: [fact({material_id, page: 1, grade: 'A'}), fact({step: 'T1'})]});
  const first = await up.confirm('P1');

  const down = await childOf(f, ['甲.1']);
  await send(f.owner, 'setMember', {project_id: down.project_id, user_id: f.users.outsider, role: '成员'});
  const inside = f.outsider;
  await rejects(call(inside, 'getProject', {project_id: f.projectId}), 'not_found');
  await rejects(call(inside, 'getProgress', {project_id: f.projectId}), 'not_found');
  await rejects(call(inside, 'readResult', {project_id: f.projectId, step_id: 'T2'}), 'not_found');
  await rejects(call(inside, 'getConfirmation', {confirmation_id: first}), 'not_found');

  const seen: unknown[] = [];
  const gptSeen: unknown[] = [];
  const lookGpt = async (promise: Promise<any>) => {
    const value = await look(promise);
    gptSeen.push(value);
    return value;
  };
  const look = async (promise: Promise<any>) => {
    const value = await promise;
    seen.push(value);
    return value;
  };
  const refused = async (promise: Promise<unknown>, code: 'blocked' | 'invalid') => {
    const error = await rejects(promise, code);
    seen.push([error.message, error.details]);
  };

  await down.authorize('T1');
  const {run_id} = await send(inside, 'startRun', {project_id: down.project_id, step_id: 'T1'});
  const gpt = f.service.connect((await call(inside, 'openRunToken', {run_id})).token);
  const card = await lookGpt(call(gpt, 'gpt.get_work_card'));
  assert.deepEqual(card.upstream.map((item: any) => item.content), [{summary: '第一稿', mainline: {1: '判断：第一稿'}}]);
  await lookGpt(call(gpt, 'gpt.list_materials'));
  await refused(send(gpt, 'gpt.save_draft', {result: resultOf('T1', {facts: [fact({material_id, page: 1, grade: 'A'})]})}), 'invalid');
  gptSeen.push(seen.at(-1));
  await lookGpt(send(gpt, 'gpt.save_draft', {result: resultOf('T1', fromParent())}));
  await lookGpt(send(gpt, 'gpt.submit_package', {answers: [{item: '有依据', ok: true, note: ''}]}));
  await down.deliver('T2', {facts: [fact({step: 'T1'})]});

  // 上级改了、撤回了，下级看到的提示里也只有结论编号
  await up.withdraw(first);
  await up.deliver('T2', {summary: '第二稿', narrative: '上级内部正文'});
  await look(call(inside, 'getProject', {project_id: down.project_id}));
  await look(down.progress(inside));
  await look(call(inside, 'readResult', {project_id: down.project_id, step_id: 'T1'}));
  await look(call(inside, 'readResult', {project_id: down.project_id, step_id: 'T2'}));
  const {run_id: review} = await send(inside, 'startReview', {project_id: down.project_id, point_id: 'P1'});
  const reviewer = f.service.connect((await call(inside, 'openRunToken', {run_id: review})).token);
  await lookGpt(call(reviewer, 'gpt.get_work_card'));
  await lookGpt(call(reviewer, 'gpt.read_results'));
  await send(reviewer, 'gpt.save_review', {items: []});
  await refused(send(inside, 'requestConfirmation', {project_id: down.project_id, point_id: 'P1'}), 'blocked');
  await down.authorize('T1');
  await refused(send(inside, 'startRun', {project_id: down.project_id, step_id: 'T1'}), 'blocked');
  await look(call(inside, 'listProjects'));
  await look(call(inside, 'listMaterials', {project_id: down.project_id}));

  const text = JSON.stringify(seen);
  for (const secret of [material_id, '上级内部资料', '项目资料/', 'a'.repeat(64), '上级内部标题', '上级内部正文']) {
    assert.ok(!text.includes(secret), `下级成员看到了上级的：${secret}`);
  }
  const tasks = f.db.prepare('SELECT id FROM tasks WHERE project_id = ?').all(f.projectId).map(row => String(row.id));
  const toGpt = JSON.stringify(gptSeen);
  for (const secret of [f.projectId, '测试项目', ...tasks]) assert.ok(!toGpt.includes(secret), `GPT 看到了上级的：${secret}`);
});

test('一个上级可以转出多个下级，两个项目类型可以不同', async t => {
  const {f, up} = await ready(t);
  const plain = await childOf(f, ['甲.1'], {name: '新建楼'});
  const retrofit = await childOf(f, ['甲.2'], {name: '旧楼改造', type_id: '改造'});
  assert.deepEqual((await up.info(f.reader)).children,
    [{project_id: plain.project_id, name: '新建楼'}, {project_id: retrofit.project_id, name: '旧楼改造'}]);
  assert.deepEqual((await retrofit.progress()).steps.map((item: any) => item.step_id), ['T1', 'T1x', 'T2', 'T3', 'T4']);
  assert.deepEqual((await plain.progress()).steps.map((item: any) => item.step_id), ['T1', 'T2', 'T3', 'T4', 'T5']);
  for (const [down, id] of [[plain, '甲.1'], [retrofit, '甲.2']] as const) {
    const card = await (await down.round('T1')).card();
    assert.deepEqual(card.upstream.map((item: any) => [item.kind, item.id]), [['parent', id]]);
  }
});

test('上级和下级的结论编号一样：两边的变化都不会漏掉', async t => {
  const modules = moduleVariant(t, step => { step('T3').inputs.from_parent = true; });
  const {f, up, first} = await ready(t, {modules});
  const down = await childOf(f, ['甲.1']);
  await down.deliver('T1');
  await down.deliver('T2', {summary: '下级的判断'});
  const own = await down.confirm('P1');
  await down.deliver('T3', fromParent());
  const basis = async () => (await call(f.owner, 'readResult', {project_id: down.project_id, step_id: 'T3'})).basis
    .filter((item: any) => item.id === '甲.1').map((item: any) => item.kind);
  assert.deepEqual(await basis(), ['conclusion', 'parent']);

  // 只改上级的
  await up.withdraw(first);
  await up.deliver('T2', {summary: '第二稿'});
  const again = await up.confirm('P1');
  const t3 = async () => (await down.stale('T3')).filter((item: any) => item[1] === '甲.1');
  // 下级自己的那条内容没变，只是写它的步骤也用了上级结论，要跟着重看
  assert.deepEqual(await t3(), [['conclusion', '甲.1', '上游要重看', ['facts[0]']], ['parent', '甲.1', '有新版', ['facts[0]']]]);
  assert.deepEqual(await down.changed(), ['甲.1']);
  await down.acknowledge('T1');
  await down.acknowledge('T3');
  assert.deepEqual([await t3(), await down.changed()], [[], []]);

  // 只改下级自己的：不算上级的变化
  await down.withdraw(own);
  await down.deliver('T2', {summary: '下级改了判断'});
  assert.deepEqual(await t3(), [['conclusion', '甲.1', '有新版', ['facts[0]']]]);
  assert.deepEqual(await down.changed(), []);

  // 两边都改了
  await up.withdraw(again);
  await up.deliver('T2', {summary: '第三稿'});
  await up.confirm('P1');
  assert.deepEqual((await t3()).map((item: any) => item[0]).sort(), ['conclusion', 'parent']);
  assert.deepEqual(await down.changed(), ['甲.1']);

  // 跳过只写编号，两边一起跳过，卡上两条都写明
  await down.authorize('T3', {waived: ['甲.1']});
  const {latest_version} = await down.step('T3');
  await send(f.owner, 'saveUserResult', {project_id: down.project_id, step_id: 'T3', expected_version: latest_version,
    result: resultOf('T3'), origin: 'external'});
  const {confirmation_id} = await send(f.owner, 'requestConfirmation', {project_id: down.project_id, point_id: 'P2'});
  const card = await call(f.owner, 'getConfirmation', {confirmation_id});
  assert.deepEqual(card.open_items.filter((line: string) => line.startsWith('做「任务」')),
    ['做「任务」时跳过了结论「甲.1」。', '做「任务」时跳过了上级项目的结论「甲.1」。']);
});

test('孙项目也一样：变化只沿着带下去的结论一级一级传', async t => {
  const {f, up, first, second} = await ready(t);
  const down = await childOf(f, ['甲.1'], {name: '子项目'});
  await down.deliver('T1', fromParent());
  await down.deliver('T2', {summary: '子项目的判断'});
  const own = await down.confirm('P1');
  const grand = await childOf(f, ['甲.1'], {from: down.project_id, name: '孙项目'});
  await grand.deliver('T1', fromParent());
  const {parent} = await grand.info();
  assert.deepEqual([parent.project_id, parent.name, parent.changed], [down.project_id, '子项目', []]);
  assert.deepEqual((await down.info()).children, [{project_id: grand.project_id, name: '孙项目'}]);
  assert.deepEqual((await up.info()).children, [{project_id: down.project_id, name: '子项目'}]);

  // 子项目没带下来的结论改了：两级都没有提示
  await up.withdraw(second);
  await up.deliver('T3', {summary: '第二稿'});
  assert.deepEqual([await down.changed(), await grand.changed()], [[], []]);

  // 最上级改了带下去的结论：子项目要重看，孙项目带的那条也因此要重看
  await up.withdraw(first);
  await up.deliver('T2', {summary: '第二稿'});
  await up.confirm('P1');
  assert.deepEqual(await grand.stale('T1'), [['parent', '甲.1', '上游要重看', ['facts[0]']]]);
  assert.deepEqual([await down.changed(), await grand.changed()], [['甲.1'], ['甲.1']]);
  // 子项目看过、不用改：孙项目的提示跟着消失
  await down.acknowledge('T1');
  assert.deepEqual([await down.changed(), await grand.changed(), await grand.stale('T1')], [[], [], []]);

  // 子项目改了结论并重新确认：这才是孙项目的新版
  await down.withdraw(own);
  await down.deliver('T2', {summary: '子项目改了判断'});
  await down.confirm('P1');
  assert.deepEqual(await grand.stale('T1'), [['parent', '甲.1', '有新版', ['facts[0]']]]);
  assert.deepEqual([await down.changed(), await grand.changed()], [[], ['甲.1']]);
});

test('getProject 列出带下来的结论现在交回的内容，按带下来的顺序', async t => {
  const {f, up, first} = await ready(t);
  const down = await childOf(f, ['甲.2', '甲.1']);
  const listed = async () => (await down.info()).parent.conclusions;
  const two = {id: '甲.2', state: '已确认', summary: '第一稿', mainline: {2: '任务：第一稿'}};
  assert.deepEqual(await listed(), [two, {id: '甲.1', state: '已确认', summary: '第一稿', mainline: {1: '判断：第一稿'}}]);

  await up.withdraw(first);
  await up.deliver('T2', {summary: '第二稿'});
  assert.deepEqual(await listed(), [two, {id: '甲.1', state: '已交回', summary: '第二稿', mainline: {1: '判断：第二稿'}}]);

  const {confirmation_id} = await send(f.owner, 'requestConfirmation', {project_id: f.projectId, point_id: 'P1'});
  await send(f.owner, 'returnConfirmation', {confirmation_id, reason: '要改', step_ids: ['T2']});
  assert.deepEqual(await listed(), [two, {id: '甲.1', state: '没有', summary: null, mainline: null}]);
});

test('上级里写结论的步骤需要重看：没开始做的下级也列出来', async t => {
  const {f, up} = await ready(t);
  const down = await childOf(f, ['甲.1']);
  await up.deliver('T1', {narrative: '第二稿'});
  assert.deepEqual(await down.changed(), ['甲.1']);
  await down.authorize('T1');
  assert.deepEqual(await reasons(down.start('T1')), {missing: [{id: '甲.1', reason: '上级项目里需要重看'}]});
});

const RESTS = '上级项目的结论「甲.1」依据的内容还没有确认。';

test('隔几级的上级结论没确认：下面各级都不能确认，也不能再往下带', async t => {
  const {f, up, first} = await ready(t);
  const down = await childOf(f, ['甲.1'], {name: '子项目'});
  await down.deliver('T1', fromParent());
  await down.deliver('T2');
  await down.confirm('P1');
  const grand = await childOf(f, ['甲.1'], {from: down.project_id, name: '孙项目'});
  await grand.deliver('T1', fromParent());
  await grand.deliver('T2');
  await grand.confirm('P1');
  const great = await childOf(f, ['甲.1'], {from: grand.project_id, name: '曾孙项目'});
  await great.deliver('T1', fromParent());
  await great.deliver('T2');
  await send(f.owner, 'setMember', {project_id: great.project_id, user_id: f.users.outsider, role: '成员'});
  const {confirmation_id} = await send(f.outsider, 'requestConfirmation', {project_id: great.project_id, point_id: 'P1'});

  await up.withdraw(first);
  await up.deliver('T2', {summary: '第二稿'});
  await down.acknowledge('T1');
  // 子项目的结论还是已确认、不用重看，开工照旧
  await great.authorize('T3');
  await send(f.owner, 'stopRun', {run_id: (await great.start('T3')).run_id, reason: '停'});
  // 只在曾孙项目里的人，看到的只有直接上级的结论编号
  const card = await call(f.outsider, 'getConfirmation', {confirmation_id});
  assert.deepEqual([card.status, card.can_confirm, card.blockers], ['open', false, [RESTS]]);
  const refused = await rejects(send(f.owner, 'confirm', {confirmation_id, review_id: null}), 'blocked');
  assert.deepEqual(refused.details, {reasons: [RESTS]});
  for (const from of [down.project_id, grand.project_id]) {
    assert.deepEqual(await reasons(carry(f, ['甲.1'], {from})), {reasons: [RESTS]});
  }

  await up.confirm('P1');
  await send(f.owner, 'confirm', {confirmation_id, review_id: null});
  await carry(f, ['甲.1'], {from: down.project_id});
});

test('隔四级、每级都带八条结论，也很快查完', async t => {
  const ids = Array.from({length: 8}, (_, index) => `甲.${index + 1}`);
  const modules = moduleVariant(t, (step, definition) => {
    definition.steps = [step('T1'), step('T2')];
    step('T2').concludes = ids;
    definition.confirm_points = [{id: 'P1', title: '一起确认', conclusions: ids}];
    definition.types = [];
  });
  const f = await bench(t, {modules});
  const judge = async (project: ReturnType<typeof on>, summary: string) => {
    const {latest_version} = await project.step('T2');
    await send(f.owner, 'saveUserResult', {project_id: project.project_id, step_id: 'T2', expected_version: latest_version ?? 0,
      result: {...resultOf('T2'), conclusions: Object.fromEntries(ids.map(id => [id, {summary}]))}, origin: 'user'});
  };
  const levels = [on(f, f.projectId)];
  await levels[0].deliver('T1');
  await judge(levels[0], '第一稿');
  const first = await levels[0].confirm('P1');

  const start = performance.now();
  for (let level = 1; level <= 4; level++) {
    levels.push(await childOf(f, ids, {from: levels.at(-1)!.project_id}));
    await levels[level].deliver('T1', fromParent());
    await judge(levels[level], '第一稿');
    if (level < 4) await levels[level].confirm('P1');
  }
  const {confirmation_id} = await send(f.owner, 'requestConfirmation', {project_id: levels[4].project_id, point_id: 'P1'});
  const card = () => call(f.owner, 'getConfirmation', {confirmation_id});
  assert.deepEqual((await card()).blockers, []);
  assert.equal((await levels[4].progress()).todo[0].can_confirm, true);
  const spent = performance.now() - start;
  assert.ok(spent < 5000, `用了 ${Math.round(spent)} 毫秒`);

  // 最上面的改了还没确认：一条不漏地拦住
  await levels[0].withdraw(first);
  await judge(levels[0], '第二稿');
  await levels[1].acknowledge('T1');
  assert.deepEqual((await card()).blockers, ids.map(id => `上级项目的结论「${id}」依据的内容还没有确认。`));
});

test('上级项目里前面的结论没确认：后面的结论不能带，带下去的也不能确认', async t => {
  const {f, up, first} = await ready(t);
  const down = await childOf(f, ['甲.2']);
  await down.deliver('T1', fromParent('甲.2'));
  await down.deliver('T2');
  const {confirmation_id} = await send(f.owner, 'requestConfirmation', {project_id: down.project_id, point_id: 'P1'});

  await up.withdraw(first);
  await up.deliver('T2', {summary: '第二稿'});
  await up.acknowledge('T3');
  assert.deepEqual(await down.changed(), []);
  const reason = '上级项目的结论「甲.2」依据的内容还没有确认。';
  assert.deepEqual(await reasons(carry(f, ['甲.2'])), {reasons: [reason]});
  assert.deepEqual((await call(f.owner, 'getConfirmation', {confirmation_id})).blockers, [reason]);
  await up.confirm('P1');
  await carry(f, ['甲.2']);
  await send(f.owner, 'confirm', {confirmation_id, review_id: null});
});

test('上级项目里写明跳过的，不算它依据的内容', async t => {
  const {f, up, first} = await ready(t);
  const down = await childOf(f, ['甲.1']);
  await down.authorize('T2', {waived: ['T1']});
  await send(f.owner, 'saveUserResult',
    {project_id: down.project_id, step_id: 'T2', expected_version: 0, result: resultOf('T2'), origin: 'external'});
  await down.confirm('P1');
  await up.withdraw(first);
  await carry(f, ['甲.1'], {from: down.project_id});
});

test('说明里点到上级结论的，都写明是上级项目的', async t => {
  const modules = moduleVariant(t, step => { step('T2').inputs.from_parent = true; });
  const {f, up, first} = await ready(t, {modules});
  const down = await childOf(f, ['甲.1']);
  await down.deliver('T1');
  await down.deliver('T2', fromParent());
  await up.withdraw(first);
  await up.deliver('T2', {summary: '第二稿'});
  const error = await rejects(send(f.owner, 'requestConfirmation', {project_id: down.project_id, point_id: 'P1'}), 'blocked');
  assert.deepEqual(error.details,
    {reasons: ['「判断」需要重看：收集（上游要重看）、上级项目的结论「甲.1」（有新版）。']});

  const {confirmation_id} = await send(f.owner, 'requestConfirmation', {project_id: f.projectId, point_id: 'P1'});
  await send(f.owner, 'returnConfirmation', {confirmation_id, reason: '要改', step_ids: ['T2']});
  const {latest_version} = await down.step('T2');
  const absent = await rejects(send(f.owner, 'saveUserResult', {project_id: down.project_id, step_id: 'T2',
    expected_version: latest_version, result: resultOf('T2'), origin: 'user'}), 'blocked');
  assert.deepEqual(absent.details, {missing: [{id: '甲.1', reason: '上级项目里还没有交回'}]});
});

test('带上级结论建项目，同一个请求编号重发，只建一个', async t => {
  const {f, up, first} = await ready(t);
  const input = {request_id: randomUUID(), name: '下级项目', module_id: 'k-test', type_id: null,
    parent: {project_id: f.projectId, conclusions: ['甲.1']}};
  const created = await call(f.owner, 'createProject', input);
  // 重发时上级已经变了，也还是第一次的结果
  await up.withdraw(first);
  assert.deepEqual(await call(f.owner, 'createProject', input), created);
  assert.deepEqual((await up.info()).children, [{project_id: created.project_id, name: '下级项目'}]);
});
