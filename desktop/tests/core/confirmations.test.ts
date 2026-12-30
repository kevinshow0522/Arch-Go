import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import type {TestContext} from 'node:test';
import type {ApiError, Json} from '../../src/core/errors.ts';
import {bench, call, fact, moduleVariant, places, rejects, resultOf, seedResult, send} from '../helpers.ts';
import type {Bench} from '../helpers.ts';

// 甲段的三步都交回，资料由 T2 引用
async function ready(t: TestContext, options: Parameters<typeof bench>[1] = {}) {
  const f = await bench(t, options);
  const material_id = await f.material('规划条件.pdf', 'a');
  await f.deliver('T1');
  await f.deliver('T2', {facts: [fact({material_id, page: 3, grade: 'A'})]});
  await f.deliver('T3');
  return {...f, material_id};
}

const giveBack = (f: Bench, confirmation_id: string, step_ids: string[], reason = '数量不对') =>
  send(f.owner, 'returnConfirmation', {confirmation_id, reason, step_ids});
const reasons = (error: ApiError) => (error.details as {reasons: string[]}).reasons;
const rowOf = (f: Bench, id: string) => f.db.prepare('SELECT * FROM confirmations WHERE id = ?').get(id)!;
const stepOfRun = (f: Bench, run_id: string) =>
  String(f.db.prepare('SELECT t.step_id FROM runs r JOIN tasks t ON t.id = r.task_id WHERE r.id = ?').get(run_id)!.step_id);
const count = (f: Bench, table: string) => Number(f.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n);
// 成员请求、还没有决定的卡
const undecided = {requested_by_name: '钱乙', decided_by_name: null, decided_at: null, return_reason: null,
  withdrawn_by_name: null, withdrawn_at: null, withdrawn_reason: null};
const staleOf = async (f: Bench, step: string) => (await f.step(step)).stale.map((item: any) => [item.id, item.reason]);

test('成员和只读不能确认、退回、撤回', async t => {
  const f = await ready(t);
  const confirmation_id = await f.request('P1');
  const actions: [string, {[key: string]: Json}][] = [['confirm', {confirmation_id, review_id: null}],
    ['returnConfirmation', {confirmation_id, reason: '要改', step_ids: ['T2']}], ['withdrawConfirmation', {confirmation_id, reason: '要改'}]];
  for (const [method, input] of actions) {
    await rejects(send(f.member, method, input), 'forbidden');
    await rejects(send(f.reader, method, input), 'forbidden');
    await rejects(send(f.outsider, method, input), 'not_found');
    await rejects(send(f.owner, method, {...input, confirmation_id: randomUUID()}), 'not_found');
  }
  await rejects(f.request('P1', f.reader), 'forbidden');
  await rejects(f.showCard(confirmation_id, f.outsider), 'not_found');
  assert.equal((await f.showCard(confirmation_id, f.member)).status, 'open');
  assert.equal(rowOf(f, confirmation_id).requested_by, f.users.member);
});

test('没交回、需要重看的，发不出确认请求', async t => {
  const f = await bench(t);
  const refused = async (point: string) => reasons(await rejects(f.request(point), 'blocked'));
  await rejects(f.request('没有这个'), 'not_found');
  assert.deepEqual(await refused('P1'), ['「判断」还没有交回。']);
  await f.deliver('T1');
  const round = await f.round('T2');
  await round.draft(resultOf('T2'));
  assert.deepEqual(await refused('P1'), ['「判断」还没有交回。'], '只有草稿不算');
  await round.submit();
  await f.request('P1');

  await f.deliver('T1', {narrative: '改了'});
  assert.deepEqual(await refused('P1'), ['「判断」需要重看：收集（有新版）。']);
  await f.acknowledge('T2');
  await f.request('P1');

  const redo = await f.round('T2');
  assert.deepEqual(await refused('P1'), ['「判断」正在重做，还没有交回新的一版。']);
  await redo.draft(resultOf('T2'));
  await redo.stop();
  assert.deepEqual(await refused('P1'), ['「判断」正在重做，还没有交回新的一版。'], '存了新草稿再停下，也不算交回');
});

test('一个确认点有好几步：没准备好的原因一次列全，按需又没做的不算', async t => {
  const modules = moduleVariant(t, (step, definition) => {
    definition.confirm_points = [{id: 'P1', title: '一起确认', conclusions: ['甲.1', '甲.2', '乙.1'], mainline: {'甲.1': ['1'], '甲.2': ['2']}}];
    step('T5').required = false;
    step('T5').inputs.conclusions = [];
  });
  const f = await bench(t, {modules});
  assert.deepEqual(reasons(await rejects(f.request('P1'), 'blocked')), ['「判断」还没有交回。', '「任务」还没有交回。']);
  for (const step of ['T1', 'T2', 'T3']) await f.deliver(step);
  const first = await f.request('P1');
  // 甲.2 用到同一张卡上的 甲.1，不用等它先确认
  const card = await f.showCard(first);
  assert.deepEqual([card.items.map(item => item.conclusion), card.can_confirm, card.blockers], [['甲.1', '甲.2'], true, []]);
  assert.deepEqual(await f.confirm(first), {mainline_version: 1});
  assert.match((await rejects(f.request('P1'), 'blocked')).message, /已经确认过/);

  // 误点了按需的步骤、什么都没存就停下，等于没做；存过草稿就要做完
  await (await f.round('T5')).stop();
  assert.match((await rejects(f.request('P1'), 'blocked')).message, /已经确认过/);
  const last = await f.round('T5');
  await last.draft(resultOf('T5'));
  await last.stop();
  assert.deepEqual(reasons(await rejects(f.request('P1'), 'blocked')), ['「收尾」还没有交回。']);
  // 补做完再确认一次；旧的一次不能单独撤回
  await f.deliver('T5');
  const second = await f.request('P1');
  assert.deepEqual((await f.showCard(second)).items.map(item => item.conclusion), ['甲.1', '甲.2', '乙.1']);
  await f.confirm(second);
  await rejects(f.withdraw(first), 'blocked');
  await f.withdraw(second);
  assert.deepEqual((await f.step('T2')).conclusions, [{id: '甲.1', state: '已撤回确认'}]);
});

test('确认点的步骤全是按需又没做：发不出确认请求，也不能复核', async t => {
  const f = await bench(t, {modules: moduleVariant(t, step => { step('T5').required = false; })});
  assert.equal(reasons(await rejects(f.request('P3'), 'blocked')).length, 1);
  await rejects(f.review('P3'), 'blocked');
});

test('卡片照原样显示结论、要写进主线卡的文字和待确认事项', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  const result = {...resultOf('T2', {summary: '值得做'}), questions: ['规划条件待取得正式文件']};
  await f.save(f.owner, 'T2', result);
  const confirmation_id = await f.request('P1');
  assert.deepEqual(await f.showCard(confirmation_id), {
    confirmation_id, status: 'open', title: '确认判断',
    items: [{conclusion: '甲.1', step_id: 'T2', version: 1, summary: '值得做'}],
    mainline: {1: '判断：值得做'},
    review: null, review_id: null,
    open_items: ['规划条件待取得正式文件'],
    replaces: [], can_confirm: true, blockers: [],
    ...undecided, requested_at: f.at(0).toISOString(),
  });
});

test('确认记录：每张卡都列出来，最近的在前，写明谁在什么时候请求、决定和撤回', async t => {
  const f = await ready(t);
  const list = (client = f.reader) => call(client, 'listConfirmations', {project_id: f.projectId});
  assert.deepEqual(await list(), []);
  const replaced = await f.request('P1');
  await f.deliver('T2', {summary: '第二稿'});
  f.clock.now = f.at(1);
  const returned = await f.request('P1');
  f.clock.now = f.at(2);
  await giveBack(f, returned, ['T2'], '数量不对');
  await f.deliver('T2', {summary: '第三稿'});
  const withdrawn = await f.request('P1', f.owner);
  f.clock.now = f.at(3);
  await f.confirm(withdrawn);
  await f.acknowledge('T3');
  const open = await f.request('P2');
  f.clock.now = f.at(4);
  await f.withdraw(withdrawn);

  const at = (minutes: number) => f.at(minutes).toISOString();
  const judge = {point_id: 'P1', title: '确认判断', conclusions: ['甲.1'], ...undecided};
  const expected = [
    {...judge, confirmation_id: open, point_id: 'P2', title: '确认任务', status: 'open', conclusions: ['甲.2'], requested_at: at(3)},
    {...judge, confirmation_id: withdrawn, status: 'withdrawn', requested_by_name: '赵甲', requested_at: at(2),
      decided_by_name: '赵甲', decided_at: at(3), withdrawn_by_name: '赵甲', withdrawn_at: at(4), withdrawn_reason: '要改'},
    {...judge, confirmation_id: returned, status: 'returned', requested_at: at(1),
      decided_by_name: '赵甲', decided_at: at(2), return_reason: '数量不对'},
    {...judge, confirmation_id: replaced, status: 'outdated', requested_at: at(0)},
  ];
  assert.deepEqual(await list(), expected);
  for (const item of expected) {
    const card: any = await f.showCard(item.confirmation_id);
    for (const key of ['status', ...Object.keys(undecided), 'requested_at']) assert.equal(card[key], (item as any)[key], key);
  }
  await f.deliver('T3', {summary: '第二稿'});
  assert.equal((await list())[0].status, 'outdated', '还没换新卡，但内容已经变了');
  await rejects(list(f.outsider), 'not_found');
});

test('两个确认点写主线卡的同一栏：卡上说明会替换谁写的，先确认前一张不让后一张作废', async t => {
  const f = await bench(t, {modules: moduleVariant(t, (_, definition) => { definition.confirm_points[1].mainline = {'甲.2': ['1', '2']}; })});
  await f.deliver('T1');
  await f.deliver('T2');
  const both = (summary: string) => ({...resultOf('T3'), conclusions: {'甲.2': {summary, mainline: {1: `一：${summary}`, 2: '二'}}}});
  await f.save(f.owner, 'T3', both('初稿'));
  const [first, second] = [await f.request('P1'), await f.request('P2')];
  const replaces = async (id: string) => (await f.showCard(id)).replaces;
  assert.deepEqual([await replaces(first), await replaces(second)], [[], []], '还没有已确认的文字');
  await f.confirm(first);
  assert.deepEqual([(await f.showCard(second)).status, await replaces(second)], ['open', ['会替换「确认判断」写的「第 1 栏」']]);
  await f.confirm(second);
  assert.deepEqual(await replaces(second), [], '已经确认的卡不再说会替换');

  // 换自己以前写的，不用说；对方撤回以后，也没有已确认的文字可替换
  await f.withdraw(second);
  const again = await f.request('P2');
  assert.deepEqual(await replaces(again), []);
  await f.withdraw(first);
  const back = await f.request('P1');
  assert.deepEqual(await replaces(back), [], 'P2 写的已经撤回');
  await f.confirm(back);
  await f.confirm(again);
  await f.withdraw(back);
  assert.deepEqual(await replaces(await f.request('P1')), ['会替换「确认任务」写的「第 1 栏」']);
});

test('不写主线卡的确认，重开服务以后也找得到、撤得回', async t => {
  const f = await ready(t);
  await f.confirm(await f.request('P1'));
  await f.confirm(await f.request('P2'));
  await f.deliver('T5');
  await f.confirm(await f.request('P3'));
  const owner = f.connect(f.open(), 'owner');
  const [last] = await call(owner, 'listConfirmations', {project_id: f.projectId});
  assert.deepEqual([last.point_id, last.status], ['P3', 'confirmed']);
  await send(owner, 'withdrawConfirmation', {confirmation_id: last.confirmation_id, reason: '要改'});
  assert.deepEqual((await f.step('T5')).conclusions, [{id: '乙.1', state: '已撤回确认'}]);
});

test('内容没变时再发请求，得到原来那张；变了才换新卡，旧卡落库为作废', async t => {
  const f = await ready(t);
  const first = await f.request('P1');
  assert.equal(await f.request('P1'), first);
  await f.deliver('T2', {summary: '第二稿'});
  assert.equal(rowOf(f, first).status, 'open', '作废是当场算的，还没写库');
  assert.equal((await f.showCard(first)).status, 'outdated');
  const second = await f.request('P1');
  assert.notEqual(second, first);
  assert.equal(rowOf(f, first).status, 'outdated');
  const old = await f.showCard(first);
  assert.deepEqual([old.status, old.can_confirm, old.items[0].version, old.items[0].summary], ['outdated', false, 1, '第一稿']);
  await rejects(f.confirm(first), 'blocked');
  await f.confirm(second);
});

test('卡片打开后成果又改了：确认失败，卡片变为 outdated', async t => {
  const f = await ready(t);
  const confirmation_id = await f.request('P1');
  await f.deliver('T2', {summary: '第二稿'});
  await rejects(f.confirm(confirmation_id), 'changed');
  await rejects(giveBack(f, confirmation_id, ['T2']), 'changed');
  const card = await f.showCard(confirmation_id);
  assert.deepEqual([card.status, card.can_confirm, card.blockers.length], ['outdated', false, 1]);
  assert.equal((await f.step('T2')).version, 2);
  assert.equal(count(f, 'mainline_versions'), 0);
});

test('只改了正文、结论没改，也要重新看', async t => {
  const f = await ready(t);
  await f.confirm(await f.request('P1'));
  const confirmation_id = await f.request('P2');
  await f.deliver('T3', {narrative: '改了正文'}); // 依据和原来完全一样
  await rejects(f.confirm(confirmation_id), 'changed');
});

test('卡片打开后依据变了：同样失败', async t => {
  const f = await ready(t);
  const confirmation_id = await f.request('P1');
  await f.material('规划条件.pdf', 'b');
  await rejects(f.confirm(confirmation_id), 'changed');
  assert.equal((await f.showCard(confirmation_id)).status, 'outdated');
  // 看过、不用改，也要按新的依据重新发卡
  await f.acknowledge('T2');
  await rejects(f.confirm(confirmation_id), 'changed');
  await f.confirm(await f.request('P1'));
});

test('隔了一层的上游要重看：卡片还在，但不能确认', async t => {
  const f = await ready(t);
  await f.confirm(await f.request('P1'));
  const second = await f.request('P2');
  await f.material('规划条件.pdf', 'b');
  const card = await f.showCard(second);
  assert.deepEqual([card.status, card.can_confirm, card.blockers], ['open', false, ['「任务」需要重看：甲.1（上游要重看）。']]);
  assert.deepEqual(reasons(await rejects(f.confirm(second), 'blocked')), card.blockers);
});

test('卡片打开后有人开始重做：不能确认，也不能退回', async t => {
  const f = await ready(t);
  const confirmation_id = await f.request('P1');
  const redo = await f.round('T2');
  assert.deepEqual(reasons(await rejects(f.confirm(confirmation_id), 'blocked')), ['「判断」正在重做，还没有交回新的一版。']);
  await rejects(giveBack(f, confirmation_id, ['T2']), 'busy');
  await redo.stop();
  await giveBack(f, confirmation_id, ['T2']);
  assert.equal((await f.step('T2')).state, '已退回');
});

test('退回时还留着过期的占用：清掉以后仍是已退回', async t => {
  const f = await ready(t);
  const confirmation_id = await f.request('P1');
  const {run_id} = await f.round('T2');
  f.clock.now = f.at(16);
  await giveBack(f, confirmation_id, ['T2']);
  await send(f.owner, 'stopRun', {run_id, reason: '停'});
  assert.equal((await f.step('T2')).state, '已退回');
});

test('确认后：结论为已确认，主线卡原样写入，记下用户编号和名字', async t => {
  const f = await ready(t);
  assert.deepEqual(await f.mainline(), {version: null, columns: {}});
  const first = await f.request('P1');
  f.clock.now = f.at(1);
  assert.deepEqual(await f.confirm(first), {mainline_version: 1});
  assert.deepEqual((await f.step('T2')).conclusions, [{id: '甲.1', state: '已确认'}]);
  const row = rowOf(f, first);
  assert.deepEqual([row.status, row.decided_by, row.decided_name, row.decided_at],
    ['confirmed', f.users.owner, '赵甲', f.at(1).toISOString()]);
  const card = await f.showCard(first);
  assert.deepEqual([card.status, card.can_confirm, card.mainline], ['confirmed', false, {1: '判断：第一稿'}]);

  // 后一张卡只换它自己的栏，前面的栏照旧
  const second = await f.request('P2');
  assert.deepEqual(await f.confirm(second), {mainline_version: 2});
  const one = {text: '判断：第一稿', conclusion: '甲.1', confirmation_id: first, withdrawn: false};
  assert.deepEqual(await f.mainline(1), {version: 1, columns: {1: one}});
  assert.deepEqual(await f.mainline(), {version: 2,
    columns: {1: one, 2: {text: '任务：第一稿', conclusion: '甲.2', confirmation_id: second, withdrawn: false}}});
  await rejects(f.mainline(3), 'not_found');
  await rejects(call(f.outsider, 'getMainline', {project_id: f.projectId}), 'not_found');

  // 不写主线卡的确认点，不多出一版
  await f.deliver('T5');
  assert.deepEqual(await f.confirm(await f.request('P3')), {mainline_version: null});
  assert.equal(count(f, 'mainline_versions'), 2);
});

test('写主线卡失败时，确认也不生效', async t => {
  const f = await ready(t);
  const confirmation_id = await f.request('P1');
  f.db.exec("CREATE TRIGGER boom BEFORE INSERT ON mainline_versions BEGIN SELECT RAISE(ABORT,'坏'); END");
  await assert.rejects(f.owner.call('confirm', {confirmation_id, review_id: null, request_id: randomUUID()}));
  assert.equal((await f.showCard(confirmation_id)).status, 'open');
  assert.equal(rowOf(f, confirmation_id).decided_by, null);
  assert.deepEqual((await f.step('T2')).conclusions, [{id: '甲.1', state: '已交回'}]);
  f.db.exec('DROP TRIGGER boom');
  assert.deepEqual(await f.confirm(confirmation_id), {mainline_version: 1});
});

test('甲.1 没确认前不能确认 甲.2', async t => {
  const f = await ready(t);
  const second = await f.request('P2');
  const card = await f.showCard(second);
  assert.deepEqual([card.status, card.can_confirm, card.blockers], ['open', false, ['前面的结论「甲.1」还没有确认。']]);
  assert.deepEqual(reasons(await rejects(f.confirm(second), 'blocked')), card.blockers);
  assert.deepEqual((await f.step('T3')).conclusions, [{id: '甲.2', state: '已交回'}]);
});

test('两张卡同时打开，确认完前一张，后一张不用重新打开', async t => {
  const f = await ready(t);
  const [first, second] = [await f.request('P1'), await f.request('P2')];
  await f.showCard(first);
  await f.showCard(second);
  await f.confirm(first);
  assert.deepEqual(await f.confirm(second), {mainline_version: 2});
});

for (const user of ['T1', 'T2']) test(`用到的上级结论没确认前，也不能确认；编号和自己的一样也不会弄混（${user} 用到）`, async t => {
  const f = await bench(t, {modules: moduleVariant(t, step => {
    for (const id of ['T1', 'T2']) step(id).inputs.from_parent = id === user;
  })});
  const {project_id: parent} = await send(f.owner, 'createProject', {name: '上级项目', module_id: 'k-test', type_id: null});
  for (const step_id of ['T1', 'T2']) await f.save(f.owner, step_id, resultOf(step_id), {project_id: parent});
  f.db.prepare("INSERT INTO project_inputs VALUES (?, '甲.1', ?)").run(f.projectId, parent);
  await f.deliver('T1');
  await f.deliver('T2');
  const confirmation_id = await f.request('P1');
  assert.deepEqual((await f.showCard(confirmation_id)).blockers, ['上级项目的结论「甲.1」还没有确认。']);
  await rejects(f.confirm(confirmation_id), 'blocked');
  const above = (await send(f.owner, 'requestConfirmation', {project_id: parent, point_id: 'P1'})).confirmation_id;
  await f.confirm(above);
  await f.withdraw(above);
  const {blockers} = await f.showCard(confirmation_id);
  assert.ok(blockers.includes('上级项目的结论「甲.1」已撤回确认。'), '撤回了就不说“还没有确认”');
  assert.ok(!blockers.join().includes('还没有确认'));
  await f.confirm((await send(f.owner, 'requestConfirmation', {project_id: parent, point_id: 'P1'})).confirmation_id);
  await f.confirm(confirmation_id);
});

test('前面的结论撤回了确认：后面的卡上写“已撤回确认”', async t => {
  const f = await bench(t);
  for (const step of ['T1', 'T2', 'T3']) await f.deliver(step);
  const first = await f.request('P1');
  const second = await f.request('P2');
  await f.confirm(first);
  await f.withdraw(first);
  const {blockers} = await f.showCard(second);
  assert.ok(blockers.includes('前面的结论「甲.1」已撤回确认。'));
  assert.ok(!blockers.join().includes('还没有确认'));
});

test('负责人写明跳过的上游不拦确认，但每一条都写在卡上', async t => {
  const f = await bench(t);
  const round = await f.round('T3', {waived: ['T2', '甲.1', 'T1']});
  await round.draft(resultOf('T3'));
  await round.submit();
  const second = await f.request('P2');
  const card = await f.showCard(second);
  assert.deepEqual([card.can_confirm, card.open_items], [true,
    ['做「任务」时跳过了「判断」（结论「甲.1」）。', '做「任务」时跳过了结论「甲.1」。', '做「任务」时跳过了「收集」。']]);
  await f.confirm(second);

  // 用户在这一版上改，跳过照样沿用，不看后来的授权
  await f.withdraw(second);
  await f.authorize('T3');
  await f.deliver('T3', {summary: '第二稿'});
  const third = await f.request('P2');
  assert.deepEqual((await f.showCard(third)).open_items, card.open_items);
  await f.confirm(third);
});

test('跳过跟着版本走：交回以后才写明的跳过，不改变卡上的提示，也不放行', async t => {
  const f = await bench(t);
  const external = (expected_version: number) => f.save(f.owner, 'T3', resultOf('T3'), {origin: 'external', expected_version});
  await external(0);
  const confirmation_id = await f.request('P2');
  const before = await f.showCard(confirmation_id);
  assert.deepEqual([before.blockers, before.open_items], [['前面的结论「甲.1」还没有确认。'], []]);
  await f.authorize('T3', {waived: ['T2']});
  assert.deepEqual(await f.showCard(confirmation_id), before);
  await rejects(f.confirm(confirmation_id), 'blocked');
  // 重新登记一次，才用上新写明的跳过
  await external(1);
  const next = await f.showCard(await f.request('P2'));
  assert.deepEqual([next.blockers, next.open_items], [[], ['做「任务」时跳过了「判断」（结论「甲.1」）。']]);
});

test('存过草稿以后改了跳过：要再存一次草稿才能交回', async t => {
  const f = await bench(t);
  const round = await f.round('T3', {waived: ['T2']});
  await round.draft(resultOf('T3'));
  await f.authorize('T3', {waived: ['T2', 'T1']});
  await rejects(round.submit(), 'changed');
  await round.draft(resultOf('T3'));
  await round.submit();
});

test('前面隔几步的结论都要先确认，没列在这一步里的也算', async t => {
  const f = await bench(t, {typeId: '改造'});
  for (const step of ['T1', 'T1x', 'T2']) await f.deliver(step);
  const first = await f.request('P1');
  assert.deepEqual((await f.showCard(first)).blockers, ['前面的结论「甲.0」还没有确认。']);
  await rejects(f.confirm(first), 'blocked');
  await f.confirm(await f.request('P0'));
  await f.confirm(first);

  const modules = moduleVariant(t, step => {
    step('T5').after = ['T4'];
    step('T5').inputs.conclusions = [];
  });
  for (const optional of [true, false]) { // 中间隔着的 T4 做没做都一样
    const g = await bench(t, {modules});
    for (const step of ['T1', 'T2', 'T3', ...optional ? ['T4'] : [], 'T5']) await g.deliver(step);
    const last = await g.request('P3');
    assert.deepEqual((await g.showCard(last)).blockers, ['前面的结论「甲.2」还没有确认。', '前面的结论「甲.1」还没有确认。']);
    await g.confirm(await g.request('P1'));
    await rejects(g.confirm(last), 'blocked');
    await g.confirm(await g.request('P2'));
    await g.confirm(last);
  }
});

test('前面没做的按需步骤写的结论，不用等它确认；做了就要', async t => {
  const modules = moduleVariant(t, (step, definition) => {
    step('T4').concludes = ['乙.0'];
    definition.confirm_points.push({id: 'P4', title: '确认补充', conclusions: ['乙.0']});
  });
  const f = await bench(t, {modules});
  for (const step of ['T1', 'T2', 'T3', 'T5']) await f.deliver(step);
  await f.confirm(await f.request('P1'));
  await f.confirm(await f.request('P2'));
  assert.deepEqual((await f.showCard(await f.request('P3'))).blockers, []);
  await f.save(f.owner, 'T4', {...resultOf('T4'), conclusions: {'乙.0': {summary: '补充'}}});
  await f.acknowledge('T5');
  assert.deepEqual((await f.showCard(await f.request('P3'))).blockers, ['前面的结论「乙.0」还没有确认。']);
});

test('写明跳过的步骤，不再往它前面找；前面的步骤自己写明跳过的也不再找', async t => {
  const f = await bench(t, {typeId: '改造'});
  await f.authorize('T3', {waived: ['T2']});
  await f.save(f.owner, 'T3', resultOf('T3'), {origin: 'external'});
  assert.deepEqual((await f.showCard(await f.request('P2'))).blockers, []);

  const g = await bench(t, {typeId: '改造'});
  await g.authorize('T2', {waived: ['T1x']});
  await g.save(g.owner, 'T2', resultOf('T2'), {origin: 'external'});
  await g.deliver('T3');
  const second = await g.request('P2');
  assert.deepEqual((await g.showCard(second)).blockers, ['前面的结论「甲.1」还没有确认。']);
  await g.confirm(await g.request('P1'));
  await g.confirm(second);
});

// T1 写结论 甲.0，T3 直接用它
const farInput = (t: TestContext) => moduleVariant(t, (step, definition) => {
  step('T1').concludes = ['甲.0'];
  step('T3').inputs.conclusions.push({id: '甲.0', state: '已交回'});
  definition.confirm_points.unshift({id: 'P0', title: '确认现状', conclusions: ['甲.0']});
  definition.types = [];
});

for (const skipper of ['T3', 'T2']) {
  test(`卡上的步骤自己要用的结论，隔在跳过的步骤后面也要先确认（${skipper} 跳过前一步）`, async t => {
    const f = await bench(t, {modules: farInput(t)});
    const external = (step: string) => f.save(f.owner, step, resultOf(step), {origin: 'external'});
    await f.save(f.owner, 'T1', {...resultOf('T1'), conclusions: {'甲.0': {summary: '现状'}}});
    await f.authorize(skipper, {waived: [skipper === 'T3' ? 'T2' : 'T1']});
    await external('T2');
    await external('T3');
    if (skipper === 'T2') await f.confirm(await f.request('P1'));
    const card = await f.request('P2');
    assert.deepEqual((await f.showCard(card)).blockers, ['前面的结论「甲.0」还没有确认。']);
    await rejects(f.confirm(card), 'blocked');
    await f.confirm(await f.request('P0'));
    await f.confirm(card);
  });
}

test('写明跳过的每一条都写在卡上，藏在别的跳过后面的也写', async t => {
  const f = await bench(t, {modules: farInput(t)});
  await f.save(f.owner, 'T1', {...resultOf('T1'), conclusions: {'甲.0': {summary: '现状'}}});
  await f.authorize('T3', {waived: ['T2', 'T1']});
  await f.save(f.owner, 'T3', resultOf('T3'), {origin: 'external'});
  const card = await f.request('P2');
  const {open_items} = await f.showCard(card);
  assert.deepEqual(open_items, ['做「任务」时跳过了「判断」（结论「甲.1」）。', '做「任务」时跳过了「收集」（结论「甲.0」）。']);
  await f.confirm(card);
  assert.deepEqual((await f.showCard(card)).open_items, open_items);
});

test('更前面的步骤跳过了什么也都写，不管中间又跳过了谁', async t => {
  const modules = moduleVariant(t, (step, definition) => {
    step('T1').concludes = ['甲.0'];
    step('T4').inputs.conclusions.push({id: '甲.0', state: '已交回'});
    step('T5').after = ['T4'];
    step('T5').inputs.conclusions = [];
    definition.confirm_points.unshift({id: 'P0', title: '确认现状', conclusions: ['甲.0']});
    definition.types = [];
  });
  const f = await bench(t, {modules});
  await f.authorize('T2', {waived: ['T1']});
  await f.authorize('T4', {waived: ['T3', 'T1']});
  for (const step of ['T2', 'T4']) await f.save(f.owner, step, resultOf(step), {origin: 'external'});
  await f.deliver('T5');
  const card = await f.request('P3');
  const skipped = ['前面的「判断」跳过了「收集」。', '前面的「补充」跳过了「任务」（结论「甲.2」）。', '前面的「补充」跳过了「收集」（结论「甲.0」）。'];
  assert.deepEqual((await f.showCard(card)).open_items, skipped);
  // 隔在跳过的步骤后面的那一步换了跳过，打开的卡也作废
  await f.authorize('T2');
  await f.save(f.owner, 'T2', resultOf('T2'), {origin: 'external', expected_version: 1});
  await rejects(f.confirm(card), 'changed');
  assert.deepEqual((await f.showCard(await f.request('P3'))).open_items, skipped.slice(1));
});

test('前面的步骤跳过了上级结论：不等它确认，但写在卡上', async t => {
  const f = await bench(t);
  const {project_id: parent} = await send(f.owner, 'createProject', {name: '上级项目', module_id: 'k-test', type_id: null});
  f.db.prepare("INSERT INTO project_inputs VALUES (?, '甲.2', ?)").run(f.projectId, parent);
  await f.authorize('T1', {waived: ['甲.2']});
  await f.save(f.owner, 'T1', resultOf('T1'), {origin: 'external'});
  await f.deliver('T2');
  const card = await f.showCard(await f.request('P1'));
  const skipped = '前面的「收集」跳过了上级项目的结论「甲.2」。';
  // 本项目也有一条同编号的结论，但它在后面才写，不算跳过
  assert.deepEqual([card.blockers, card.open_items], [[], [skipped]]);
  // 上级结论是 T1 在用，T2 也写明跳过了它，同样算
  await f.authorize('T2', {waived: ['甲.2']});
  await f.save(f.owner, 'T2', resultOf('T2'), {origin: 'external', expected_version: 1});
  assert.deepEqual((await f.showCard(await f.request('P1'))).open_items, ['做「判断」时跳过了上级项目的结论「甲.2」。', skipped]);
});

test('一份授权管两步：只在后一步前面的跳过，不写成前一步跳过了', async t => {
  const f = await bench(t);
  await f.deliver('T1');
  await send(f.owner, 'authorizeWork', {project_id: f.projectId, step_ids: ['T2', 'T5'], material_ids: [], waived: ['T3', '甲.2']});
  for (const step of ['T2', 'T5']) await f.save(f.owner, step, resultOf(step), {origin: 'external'});
  assert.deepEqual((await f.showCard(await f.request('P1'))).open_items, []);
  assert.deepEqual((await f.showCard(await f.request('P3'))).open_items,
    ['做「收尾」时跳过了「任务」（结论「甲.2」）。', '做「收尾」时跳过了结论「甲.2」。']);
});

test('同一张卡上有前后两步：前一步跳过了什么只写一次', async t => {
  const modules = moduleVariant(t, (_, definition) => {
    definition.confirm_points.splice(0, 2, {id: 'P1', title: '一起确认', conclusions: ['甲.1', '甲.2'], mainline: {'甲.1': ['1'], '甲.2': ['2']}});
    definition.types = [];
  });
  const f = await bench(t, {modules});
  await f.authorize('T2', {waived: ['T1']});
  await f.save(f.owner, 'T2', resultOf('T2'), {origin: 'external'});
  await f.deliver('T3');
  assert.deepEqual((await f.showCard(await f.request('P1'))).open_items, ['做「判断」时跳过了「收集」。']);
});

for (const skipped of [false, true]) {
  test(`用了隔几步的表，表前面的结论也要先确认${skipped ? '；做表的步骤写明跳过了就不等，但写在卡上' : ''}`, async t => {
    const modules = moduleVariant(t, (step, definition) => {
      const extra = {...structuredClone(step('T1')), id: 'T0', title: '摸底', concludes: ['甲.0'], output: {}};
      definition.steps.unshift(extra);
      step('T1').after = ['T0'];
      step('T3').inputs.tables = ['清单'];
      definition.confirm_points.unshift({id: 'P0', title: '确认现状', conclusions: ['甲.0']});
      definition.types = [];
    });
    const f = await bench(t, {modules});
    await f.save(f.owner, 'T0', {...resultOf('T0'), conclusions: {'甲.0': {summary: '现状'}}});
    await f.authorize('T1', {waived: skipped ? ['T0'] : []});
    await f.save(f.owner, 'T1', resultOf('T1'), {origin: 'external'});
    await f.authorize('T3', {waived: ['T2']});
    await f.save(f.owner, 'T3', resultOf('T3'), {origin: 'external'});
    const card = await f.request('P2');
    const {blockers, open_items} = await f.showCard(card);
    assert.deepEqual(blockers, skipped ? [] : ['前面的结论「甲.0」还没有确认。']);
    assert.deepEqual(open_items, ['做「任务」时跳过了「判断」（结论「甲.1」）。', ...skipped ? ['前面的「收集」跳过了「摸底」。'] : []]);
    if (!skipped) {
      await rejects(f.confirm(card), 'blocked');
      await f.confirm(await f.request('P0'));
    }
    await f.confirm(card);
  });
}

test('整份用到的上游写的结论，中间的步骤跳过了也要先确认', async t => {
  const modules = moduleVariant(t, (step, definition) => {
    step('T1').concludes = ['甲.0'];
    step('T3').inputs = {tables: ['清单']};
    definition.confirm_points.unshift({id: 'P0', title: '确认现状', conclusions: ['甲.0']});
    definition.types = [];
  });
  const f = await bench(t, {modules});
  await f.save(f.owner, 'T1', {...resultOf('T1'), conclusions: {'甲.0': {summary: '现状'}}});
  await f.authorize('T2', {waived: ['T1']});
  await f.save(f.owner, 'T2', resultOf('T2'), {origin: 'external'});
  await f.confirm(await f.request('P1'));
  await f.deliver('T3');
  assert.deepEqual((await f.showCard(await f.request('P2'))).blockers, ['前面的结论「甲.0」还没有确认。']);
});

test('单列一条结论，写它的步骤前面的结论也要先确认，中间的步骤跳过了也一样', async t => {
  const modules = moduleVariant(t, (step, definition) => {
    definition.steps.unshift({...structuredClone(step('T1')), id: 'T0', title: '摸底', concludes: ['甲.0'], output: {}});
    step('T1').after = ['T0'];
    step('T1').concludes = ['甲.9', '甲.8'];
    step('T3').inputs.conclusions = [{id: '甲.9', state: '已交回'}];
    definition.confirm_points.unshift(...['甲.0', '甲.9', '甲.8'].map(id => ({id: `P${id}`, title: `确认${id}`, conclusions: [id]})));
    definition.types = [];
  });
  const f = await bench(t, {modules});
  const survey = (summary: string, expected_version: number) =>
    f.save(f.owner, 'T0', {...resultOf('T0'), conclusions: {'甲.0': {summary}}}, {expected_version});
  await survey('现状', 0);
  await f.save(f.owner, 'T1', {...resultOf('T1'), conclusions: {'甲.9': {summary: '规模'}, '甲.8': {summary: '没人用'}}});
  const before = await f.request('P甲.0');
  await f.confirm(before);
  await f.confirm(await f.request('P甲.9'));
  await f.authorize('T3', {waived: ['T2']});
  await f.save(f.owner, 'T3', resultOf('T3'), {origin: 'external'});

  await f.withdraw(before);
  await survey('现状改了', 1);
  await f.acknowledge('T1');
  const card = await f.request('P2');
  // 甲.8 也是 T1 写的，但 T3 没有用，不用等
  assert.deepEqual((await f.showCard(card)).blockers, ['前面的结论「甲.0」还没有确认。']);
  await rejects(f.confirm(card), 'blocked');
  await f.confirm(await f.request('P甲.0'));
  await f.confirm(card);
});

for (const [uses, inputs] of [['用了更前面的表', {tables: ['清单']}], ['列了更前面的结论', {conclusions: [{id: '甲.0', state: '已交回'}]}],
  ['没有用更前面的', {}]] as const) {
  const free = uses === '没有用更前面的';
  test(`前面的步骤跳过了一步、${uses}：${free ? '不用等那条结论' : '那条结论也要先确认'}`, async t => {
    const modules = moduleVariant(t, (step, definition) => {
      step('T1').concludes = ['甲.0'];
      step('T3').concludes = [];
      step('T3').inputs = inputs;
      step('T5').after = ['T3'];
      step('T5').inputs = {};
      definition.steps = definition.steps.filter((item: {id: string}) => item.id !== 'T4');
      definition.confirm_points.splice(1, 1, {id: 'P0', title: '确认现状', conclusions: ['甲.0']});
      definition.types = [];
    });
    const f = await bench(t, {modules});
    await f.save(f.owner, 'T1', {...resultOf('T1'), conclusions: {'甲.0': {summary: '现状'}}});
    await f.deliver('T2');
    await f.authorize('T3', {waived: ['T2']});
    await f.save(f.owner, 'T3', resultOf('T4'), {origin: 'external'});
    await f.deliver('T5');
    const card = await f.request('P3');
    assert.deepEqual((await f.showCard(card)).blockers, free ? [] : ['前面的结论「甲.0」还没有确认。']);
    if (!free) {
      await rejects(f.confirm(card), 'blocked');
      await f.confirm(await f.request('P0'));
    }
    await f.confirm(card);
  });
}

test('四十步层层交叉、每步都跳过一条结论，也很快找完', async t => {
  const layers = Array.from({length: 20}, (_, layer) => ['左', '右'].map(side => `${side}${layer}`));
  const modules = moduleVariant(t, (step, definition) => {
    const make = (id: string, after: string[]) =>
      ({...structuredClone(step('T1')), id, title: id, after, inputs: {}, output: {}, concludes: [`甲.${id}`]});
    definition.steps = [...layers.flatMap((ids, layer) => ids.map(id => make(id, layers[layer - 1] ?? []))), make('末', layers.at(-1)!)];
    definition.confirm_points = [...layers.flat(), '末'].map(id => ({id: `P${id}`, title: id, conclusions: [`甲.${id}`]}));
    definition.types = [];
  });
  const f = await bench(t, {modules});
  for (const [layer, ids] of [...layers, ['末']].entries()) {
    for (const [side, id] of ids.entries()) {
      // 左边跳过上一层右边的结论，右边跳过左边的：每条路跳过的都不一样
      const waived = layer > 0 && id !== '末' ? [`甲.${layers[layer - 1][1 - side]}`] : [];
      seedResult(f.db, f.projectId, id, {...resultOf(id), conclusions: {[`甲.${id}`]: {summary: id}}}, {waived});
    }
  }
  const card = await f.request('P末');
  const start = performance.now();
  const {blockers} = await f.showCard(card);
  assert.ok(performance.now() - start < 5000);
  // 每条结论都有一条路没跳过它
  assert.deepEqual(blockers.toSorted(), layers.flat().map(id => `前面的结论「甲.${id}」还没有确认。`).toSorted());
});

test('前面的步骤跳过了什么，写在后面的卡上；后来补做、确认了也照样写着', async t => {
  const f = await bench(t, {typeId: '改造'});
  await f.authorize('T2', {waived: ['T1x', 'T1']});
  await f.save(f.owner, 'T2', resultOf('T2'), {origin: 'external'});
  await f.confirm(await f.request('P1'));
  await f.deliver('T3');
  const card = await f.request('P2');
  const skipped = ['前面的「判断」跳过了「现状评估」。', '前面的「判断」跳过了「收集」。'];
  const shown = await f.showCard(card);
  assert.deepEqual([shown.open_items, shown.can_confirm], [skipped, true]);
  await f.deliver('T1');
  await f.deliver('T1x');
  await f.confirm(await f.request('P0'));
  assert.deepEqual((await f.showCard(card)).open_items, skipped);
  assert.equal((await f.showCard(card)).status, 'open');
});

for (const [waived, name] of [['T1x', '「现状评估」'], ['甲.0', '结论「甲.0」']]) {
  test(`不是直接要用的，只要靠跳过才放行，也写在卡上（${waived}）`, async t => {
    const f = await bench(t, {typeId: '改造'});
    await f.deliver('T1');
    await f.deliver('T1x');
    await f.deliver('T2');
    await f.authorize('T3', {waived: [waived]});
    await f.save(f.owner, 'T3', resultOf('T3'), {origin: 'external'});
    const card = await f.showCard(await f.request('P2'));
    assert.deepEqual([card.blockers, card.open_items], [['前面的结论「甲.1」还没有确认。'], [`做「任务」时跳过了${name}。`]]);
  });
}

// 中间的 T4 不写结论；T5 只跟在它后面，不直接用别的
const throughT4 = (t: TestContext) => moduleVariant(t, step => {
  step('T5').after = ['T4'];
  step('T5').inputs.conclusions = [];
});

test('中间不写结论的步骤后来才写明跳过：打开的卡作废，新卡写着跳过了什么', async t => {
  const f = await bench(t, {modules: throughT4(t)});
  for (const step of ['T1', 'T2', 'T3', 'T4', 'T5']) await f.deliver(step);
  const card = await f.request('P3');
  assert.equal((await f.showCard(card)).blockers.length, 2);
  await f.authorize('T4', {waived: ['T3']});
  assert.equal((await f.showCard(card)).status, 'open', '只是授权，还没有新的一版');
  await f.save(f.owner, 'T4', resultOf('T4'), {origin: 'external', expected_version: 1}); // 内容完全一样
  assert.deepEqual(await staleOf(f, 'T5'), []);
  assert.equal((await f.showCard(card)).status, 'outdated');
  await rejects(f.confirm(card), 'changed');
  const next = await f.showCard(await f.request('P3'));
  assert.deepEqual([next.blockers, next.open_items], [[], ['前面的「补充」跳过了「任务」（结论「甲.2」）。']]);
});

for (const decision of ['确认', '退回']) {
  test(`${decision}过的卡，一直显示当时的待确认事项`, async t => {
    const f = await bench(t, {modules: throughT4(t)});
    const register = (waived: string[], expected_version: number) => f.authorize('T4', {waived})
      .then(() => f.save(f.owner, 'T4', resultOf('T4'), {origin: 'external', expected_version}));
    await register(['T3'], 0);
    await f.save(f.owner, 'T5', {...resultOf('T5'), questions: ['面积待核']});
    const card = await f.request('P3');
    const {open_items} = await f.showCard(card);
    assert.deepEqual(open_items, ['面积待核', '前面的「补充」跳过了「任务」（结论「甲.2」）。']);
    await (decision === '确认' ? f.confirm(card) : giveBack(f, card, ['T5']));
    await register([], 1);
    assert.deepEqual((await f.showCard(card)).open_items, open_items);
  });
}

test('先登记了成果、上游后来才交回：需要重看，打开的卡作废', async t => {
  const f = await bench(t);
  await f.save(f.owner, 'T3', resultOf('T3'), {origin: 'external'});
  assert.deepEqual(await staleOf(f, 'T3'), []);
  const card = await f.request('P2');
  await f.deliver('T1');
  assert.deepEqual(await staleOf(f, 'T3'), []);
  await f.deliver('T2');
  assert.deepEqual((await f.step('T3')).stale, [{kind: 'conclusion', id: '甲.1', name: '甲.1', version: 1, current_version: 1, reason: '有新版',
    cited_at: []}]);
  assert.equal((await f.step('T3')).state, '需要重看');
  assert.equal((await f.showCard(card)).status, 'outdated');
  await rejects(f.confirm(card), 'changed');
  await rejects(f.request('P2'), 'blocked');

  // 改错字不算看过
  await f.deliver('T3', {narrative: '改了错字'});
  assert.deepEqual(await staleOf(f, 'T3'), [['甲.1', '有新版']]);
  await f.acknowledge('T3');
  assert.deepEqual(await staleOf(f, 'T3'), []);
  // 看过以后照样盯着它：撤回、再改都会提示，打开的卡也作废
  const first = await f.request('P1');
  await f.confirm(first);
  const next = await f.request('P2');
  await f.withdraw(first);
  assert.deepEqual(await staleOf(f, 'T3'), [['甲.1', '已撤回确认']]);
  await f.deliver('T2', {summary: '第二稿'});
  assert.deepEqual(await staleOf(f, 'T3'), [['甲.1', '有新版']]);
  await rejects(f.confirm(next), 'changed');
  // 看过以后再改错字，不会又提示
  await f.acknowledge('T3');
  await f.deliver('T3', {narrative: '又改了错字'});
  assert.deepEqual(await staleOf(f, 'T3'), []);
});

test('按需的上游在这一步交回以后才做完：也要重看', async t => {
  const f = await ready(t);
  await f.confirm(await f.request('P1'));
  await f.confirm(await f.request('P2'));
  await f.deliver('T5');
  const card = await f.request('P3');
  const optional = await f.round('T4');
  assert.equal((await f.showCard(card)).status, 'open', '只是开始做，还没有内容');
  await optional.draft(resultOf('T4'));
  await optional.submit();
  assert.deepEqual(await staleOf(f, 'T5'), [['T4', '有新版']]);
  await rejects(f.confirm(card), 'changed');
  const redo = await f.round('T5');
  await redo.draft(resultOf('T5'));
  await redo.submit();
  assert.deepEqual(await staleOf(f, 'T5'), []);
  await f.confirm(await f.request('P3'));
});

// 一轮做包没有交回就结束的几种情况
const ENDS = Object.entries<(f: Bench, run_id: string) => Promise<unknown> | void>({
  停下: (f, run_id) => send(f.member, 'stopRun', {run_id, reason: '停'}),
  负责人收回: (f, run_id) => send(f.owner, 'releaseTask', {project_id: f.projectId, step_id: stepOfRun(f, run_id)}),
  移出成员: f => send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.member, role: null}),
  过期还没清掉: f => { f.clock.now = new Date(f.clock.now.getTime() + 16 * 60_000); },
});

for (const [how, end] of ENDS) {
  test(`误点了按需的步骤，什么都没存就结束，等于没做（${how}）`, async t => {
    const modules = moduleVariant(t, (step, definition) => {
      definition.confirm_points = [{id: 'P1', title: '一起确认', conclusions: ['甲.1', '甲.2', '乙.1'],
        mainline: {'甲.1': ['1'], '甲.2': ['2']}}];
      step('T5').required = false;
      step('T4').inputs.conclusions = [];
      step('T5').inputs.conclusions = [];
    });
    const f = await bench(t, {modules});
    for (const step of ['T1', 'T2', 'T3']) await f.deliver(step);
    const start = async (step: string) => (await f.round(step, {client: f.member})).run_id;
    const card = await f.request('P1', f.owner);
    const run_id = await start('T4');
    assert.equal((await f.step('T4')).state, '正在做');
    await f.authorize('T5');
    const startLast = () => send(f.owner, 'startRun', {project_id: f.projectId, step_id: 'T5'});
    await rejects(startLast(), 'blocked');
    await end(f, run_id);
    assert.deepEqual([(await f.step('T4')).state, (await f.showCard(card)).status], ['还没做', 'open']);
    const last = await startLast();
    assert.equal((await f.showCard(card)).status, 'outdated', '卡上的按需步骤有人开始做了');
    if (how !== '移出成员') {
      await send(f.owner, 'stopRun', {run_id: last.run_id, reason: '停'});
      await end(f, await start('T5'));
      assert.deepEqual([(await f.step('T5')).state, (await f.showCard(card)).status], ['还没做', 'open']);
    }
  });
}

for (const [how, end] of ENDS) {
  test(`误点了重做，什么都没存就结束：回到已交回，打开的卡照样能确认（${how}）`, async t => {
    const f = await ready(t);
    await (await f.review('P1', f.owner)).save([{severity: '提醒', text: '看一下', step_id: 'T2'}]);
    const card = await f.request('P1', f.owner);
    const before = await f.showCard(card);
    const {run_id, gpt} = await f.round('T2', {client: f.member});
    await send(gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '判断'});
    assert.deepEqual([(await f.step('T2')).state, (await f.showCard(card)).can_confirm], ['等你', false]);
    await end(f, run_id);
    assert.equal((await f.step('T2')).state, '做完了');
    assert.deepEqual(await f.showCard(card), before);
    assert.deepEqual((await f.progress()).todo.map((item: any) => [item.kind, item.can_confirm]), [['confirmation', true]]);
    await f.confirm(card, f.owner, before.review_id);

    // 那一轮没答的问题跟着那一轮一起不算了，以后真要重做也不用答
    await f.withdraw(card);
    const redo = await f.round('T2');
    assert.deepEqual([(await f.step('T2')).state, (await redo.card()).questions], ['正在做', []]);
    await redo.draft(resultOf('T2'));
    await redo.submit();
  });
}

test('误点的重做过期了还没清掉：能复核，用户也能改成果，那一轮的问题不再要答', async t => {
  const f = await ready(t);
  const misclick = async () => {
    const {gpt} = await f.round('T2');
    await send(gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '判断'});
    f.clock.now = new Date(f.clock.now.getTime() + 16 * 60_000);
  };
  await misclick();
  const review = await f.review('P1');
  assert.equal((await f.step('T2')).state, '做完了');
  await review.save();
  await misclick();
  await f.deliver('T2', {summary: '第二稿'});
  const redo = await f.round('T2');
  assert.deepEqual([(await f.step('T2')).state, (await redo.card()).questions], ['正在做', []]);
});

test('重做存过草稿再停下：仍是“停下了”，没答的问题留着，卡不能确认', async t => {
  const f = await ready(t);
  const card = await f.request('P1');
  const {gpt, draft, stop} = await f.round('T2');
  const ask = async (question: string) => (await send(gpt, 'gpt.ask_user', {question, options: [], affects: '判断'})).question_id;
  const first = await ask('几层？');
  const second = await ask('几间？');
  await send(f.owner, 'answerQuestion', {question_id: first, answer: '三层'});
  assert.equal(f.db.prepare("SELECT status FROM tasks WHERE step_id = 'T2'").get()!.status, 'waiting', '还有一个没答');
  await draft(resultOf('T2', {summary: '第二稿'}));
  await stop();
  assert.equal((await f.step('T2')).state, '等你');
  await send(f.owner, 'answerQuestion', {question_id: second, answer: '两间'});
  assert.equal((await f.step('T2')).state, '停下了');
  await rejects(f.confirm(card), 'blocked');
});

test('按需的步骤还有没回答的问题，不算没做；回答以后又没人在做，就算没做', async t => {
  const f = await bench(t, {modules: moduleVariant(t, step => { step('T5').required = false; })});
  for (const step of ['T1', 'T2', 'T3']) await f.deliver(step);
  await f.confirm(await f.request('P1'));
  await f.confirm(await f.request('P2'));
  const round = await f.round('T5');
  const {question_id} = await send(round.gpt, 'gpt.ask_user', {question: '要不要做', options: [], affects: '收尾'});
  await round.stop();
  assert.equal((await f.step('T5')).state, '等你');
  assert.deepEqual(reasons(await rejects(f.request('P3'), 'blocked')), ['「收尾」还没有交回。']);
  await send(f.owner, 'answerQuestion', {question_id, answer: '不做'});
  assert.equal((await f.step('T5')).state, '还没做');
  assert.deepEqual(reasons(await rejects(f.request('P3'), 'blocked')), ['这个确认点的步骤都还没有做。']);
});

for (const order of [['confirm', 'returnConfirmation'], ['returnConfirmation', 'confirm']]) {
  test(`一个确认、一个退回同时到：先到的生效，后到的 blocked“已经处理过”（先${order[0] === 'confirm' ? '确认' : '退回'}）`, async t => {
    const f = await ready(t);
    await send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.member, role: '负责人'});
    const confirmation_id = await f.request('P1');
    const inputs: Record<string, {[key: string]: Json}> = {confirm: {confirmation_id, review_id: null},
      returnConfirmation: {confirmation_id, reason: '数量不对', step_ids: ['T2']}};
    // 两个人各用一个服务实例，开着同一个库
    const other = f.connect(f.open(), 'member');
    const [first, second] = await Promise.allSettled([send(f.owner, order[0], inputs[order[0]]), send(other, order[1], inputs[order[1]])]);
    assert.equal(first.status, 'fulfilled');
    const error = await rejects(second.status === 'rejected' ? Promise.reject(second.reason) : Promise.resolve(), 'blocked');
    assert.match(error.message, /已经处理过/);

    const confirmed = order[0] === 'confirm';
    assert.equal(rowOf(f, confirmation_id).status, confirmed ? 'confirmed' : 'returned');
    assert.equal(rowOf(f, confirmation_id).decided_name, '赵甲');
    assert.equal(count(f, 'mainline_versions'), confirmed ? 1 : 0);
    assert.equal((await f.step('T2')).state, confirmed ? '做完了' : '已退回');
  });
}

test('同一次确认重发，只生效一次', async t => {
  const f = await ready(t);
  const input = {confirmation_id: await f.request('P1'), review_id: null, request_id: randomUUID()};
  assert.deepEqual(await call(f.owner, 'confirm', input), {mainline_version: 1});
  assert.deepEqual(await call(f.owner, 'confirm', input), {mainline_version: 1});
  assert.equal(count(f, 'mainline_versions'), 1);
});

test('退回：对应步骤变“已退回”，下一轮工作卡里有原因', async t => {
  const f = await ready(t);
  const [first, second] = [await f.request('P1'), await f.request('P2')];
  await rejects(giveBack(f, first, ['T2'], '  '), 'invalid');
  await rejects(giveBack(f, first, []), 'invalid');
  await rejects(giveBack(f, first, ['T3']), 'invalid');
  assert.equal((await f.step('T2')).state, '做完了');

  await giveBack(f, first, ['T2']);
  const step = await f.step('T2');
  assert.deepEqual([step.state, step.returned_reason, step.version, step.latest_version], ['已退回', '数量不对', null, 1]);
  const row = rowOf(f, first);
  assert.deepEqual([row.status, row.reason, row.decided_by, row.decided_name], ['returned', '数量不对', f.users.owner, '赵甲']);
  assert.equal((await f.showCard(first)).status, 'returned');
  assert.equal((await f.showCard(second)).status, 'outdated', '用到它的另一张卡也作废');
  assert.equal((await call(f.reader, 'readResult', {project_id: f.projectId, step_id: 'T2'})).version, 1);

  const round = await f.round('T2');
  assert.equal((await round.card()).returned_reason, '数量不对');
  await round.draft(resultOf('T2', {summary: '第二稿'}));
  await round.submit();
  assert.equal((await f.step('T2')).returned_reason, null);
  await f.confirm(await f.request('P1'));
});

test('只退回卡上的一步，其余的照旧；另有结论已确认的步骤不能退回', async t => {
  const modules = moduleVariant(t, (step, definition) => {
    step('T2').concludes = ['甲.1', '甲.3'];
    definition.confirm_points[0].conclusions = ['甲.3'];
    definition.confirm_points[0].mainline = {};
    definition.confirm_points[1].conclusions = ['甲.1', '甲.2'];
  });
  const f = await bench(t, {modules});
  await f.deliver('T1');
  await f.save(f.owner, 'T2', {...resultOf('T2'), conclusions: {'甲.1': {summary: '一'}, '甲.3': {summary: '三'}}});
  await f.deliver('T3');
  const [first, second] = [await f.request('P1'), await f.request('P2')];
  await f.confirm(first);
  await rejects(giveBack(f, second, ['T2', 'T3']), 'blocked');
  assert.deepEqual([(await f.step('T3')).state, rowOf(f, second).status], ['做完了', 'open'], '有一步退不了，就都不退');
  await giveBack(f, second, ['T3', 'T3']);
  assert.deepEqual([(await f.step('T2')).state, (await f.step('T3')).state], ['做完了', '已退回']);
  assert.deepEqual((await f.step('T2')).conclusions, [{id: '甲.1', state: '已交回'}, {id: '甲.3', state: '已确认'}]);
});

test('撤回：历史还在，下游提示“已撤回确认”，主线卡该栏标为已撤回', async t => {
  const f = await ready(t);
  const [first, second] = [await f.request('P1'), await f.request('P2')];
  assert.match((await rejects(f.withdraw(first), 'blocked')).message, /还没有确认/);
  await f.confirm(first);
  await f.confirm(second);
  await rejects(send(f.owner, 'withdrawConfirmation', {confirmation_id: first, reason: ' '}), 'invalid');
  f.clock.now = f.at(1);
  await f.withdraw(first);

  const row = rowOf(f, first);
  assert.deepEqual([row.status, row.decided_name, row.withdrawn_by, row.withdrawn_at, row.withdrawn_reason],
    ['withdrawn', '赵甲', f.users.owner, f.at(1).toISOString(), '要改']);
  assert.deepEqual((await f.showCard(first)).items, [{conclusion: '甲.1', step_id: 'T2', version: 1, summary: '第一稿'}]);
  assert.deepEqual([(await f.step('T2')).state, (await f.step('T2')).version], ['做完了', 1]);
  assert.deepEqual(await staleOf(f, 'T3'), [['甲.1', '已撤回确认']]);
  assert.equal((await f.step('T3')).state, '需要重看');
  const {version, columns} = await f.mainline();
  assert.deepEqual([version, columns[1].text, columns[1].withdrawn, columns[2].withdrawn], [2, '判断：第一稿', true, false]);
  assert.match((await rejects(f.withdraw(first), 'blocked')).message, /已经处理过/);
});

test('撤回后原样再确认：下游提示消失', async t => {
  const f = await ready(t);
  const first = await f.request('P1');
  const second = await f.request('P2');
  await f.confirm(first);
  await f.withdraw(first);
  await rejects(f.confirm(second), 'blocked');
  const again = await f.request('P1');
  assert.notEqual(again, first);
  assert.deepEqual(await staleOf(f, 'T3'), [['甲.1', '已撤回确认']], '重新发卡还不算确认');
  await f.confirm(again);
  assert.deepEqual(await staleOf(f, 'T3'), []);
  assert.deepEqual((await f.mainline()).columns[1], {text: '判断：第一稿', conclusion: '甲.1', confirmation_id: again, withdrawn: false});
  await f.confirm(second);
});

test('已确认的步骤要先撤回才能重做或改成果', async t => {
  const f = await ready(t);
  const confirmation_id = await f.request('P1');
  await f.confirm(confirmation_id);
  await f.authorize('T2');
  const start = () => send(f.owner, 'startRun', {project_id: f.projectId, step_id: 'T2'});
  await rejects(start(), 'blocked');
  await rejects(f.deliver('T2', {summary: '第二稿'}), 'blocked');
  await f.withdraw(confirmation_id);
  await f.deliver('T2', {summary: '第二稿'});
  await start();
});

test('登记“外部已有”的成果，走同一张确认卡', async t => {
  const f = await bench(t);
  await f.save(f.member, 'T2', resultOf('T2', {summary: '外部已有'}), {origin: 'external'});
  assert.deepEqual((await f.step('T2')).conclusions, [{id: '甲.1', state: '已交回'}], '登记不等于确认');
  const confirmation_id = await f.request('P1');
  assert.equal((await f.showCard(confirmation_id)).items[0].summary, '外部已有');
  await rejects(f.confirm(confirmation_id, f.member), 'forbidden');
  assert.deepEqual(await f.confirm(confirmation_id), {mainline_version: 1});
  assert.deepEqual((await f.step('T2')).conclusions, [{id: '甲.1', state: '已确认'}]);
});

test('复核对话只能用三个工具；复核期间别人改不了这些成果', async t => {
  const f = await ready(t);
  await f.authorize('T2');
  const review = await f.review('P1');
  for (const tool of ['list_materials', 'save_progress', 'save_draft', 'ask_user', 'submit_package', 'report_deviation']) {
    await rejects(call(review.gpt, `gpt.${tool}`), 'forbidden');
  }
  for (const method of ['confirm', 'requestConfirmation', 'returnConfirmation', 'withdrawConfirmation', 'startReview']) {
    await rejects(send(review.gpt, method), 'forbidden');
  }
  await call(review.gpt, 'gpt.get_work_card');
  await call(review.gpt, 'gpt.read_results');

  const start = () => send(f.owner, 'startRun', {project_id: f.projectId, step_id: 'T2'});
  await rejects(f.deliver('T2', {summary: '第二稿'}), 'busy');
  assert.match((await rejects(start(), 'busy')).message, /正在复核/);
  await rejects(f.review('P1', f.owner), 'busy');
  await f.deliver('T3', {summary: '别的步骤不受影响'});
  await review.save();
  assert.equal(count(f, 'claims'), 0);
  assert.match((await rejects(call(review.gpt, 'gpt.read_results'), 'forbidden')).message, /复核已经结束/);
  await start();
});

test('没交回或正在重做的步骤不能复核；复核和做包一样能续期、停下、过期，不改任务状态', async t => {
  const f = await ready(t);
  await rejects(f.review('P1', f.reader), 'forbidden');
  await rejects(f.review('没有这个'), 'not_found');
  assert.deepEqual(reasons(await rejects(f.review('P3'), 'blocked')), ['「收尾」还没有交回。']);
  const redo = await f.round('T2');
  await rejects(f.review('P1'), 'busy');
  await redo.draft(resultOf('T2'));
  await redo.stop();
  await rejects(f.review('P1'), 'blocked');
  await f.deliver('T2');

  const first = await f.review('P1');
  assert.equal(first.expires_at, f.at(15).toISOString());
  const run = f.db.prepare(`
    SELECT r.kind, r.point_id, t.step_id FROM runs r JOIN tasks t ON t.id = r.task_id WHERE r.id = ?`).get(first.run_id)!;
  assert.deepEqual([run.kind, run.point_id, run.step_id], ['review', 'P1', 'T2']);
  f.clock.now = f.at(10);
  assert.deepEqual(await send(f.member, 'renewRun', {run_id: first.run_id}), {expires_at: f.at(25).toISOString()});
  await send(f.member, 'stopRun', {run_id: first.run_id, reason: '停'});
  assert.equal((await f.step('T2')).state, '做完了');

  const second = await f.review('P1');
  f.clock.now = f.at(26);
  assert.match((await rejects(second.save(), 'forbidden')).message, /没有动静/);
  const third = await f.review('P1');
  assert.equal((await f.step('T2')).state, '做完了');
  assert.equal((await f.showCard(await f.request('P1'))).review, null);
  await third.save();
});

test('复核的工作卡有验收清单和交回时的回答，成果带着依据', async t => {
  const f = await bench(t);
  const seen = await f.material('甲.pdf', 'a');
  const hidden = await f.material('乙.pdf', 'b');
  await f.deliver('T1');
  const round = await f.round('T2', {material_ids: [seen, hidden]});
  const cite = (material_id: string, page: number) => fact({material_id, page, grade: 'A'});
  await round.draft(resultOf('T2', {facts: [cite(seen, 1), cite(hidden, 2)]}));
  const answers = [{item: '有依据', ok: true, note: '见第 1 页'}];
  await round.submit(answers);
  assert.deepEqual((await call(f.reader, 'readResult', {project_id: f.projectId, step_id: 'T2'})).answers, answers);
  assert.equal((await call(f.reader, 'readResult', {project_id: f.projectId, step_id: 'T1'})).answers, null);
  await f.hide(hidden);
  await f.material('乙.pdf', 'c');

  const {gpt} = await f.review('P1');
  assert.deepEqual(await call(gpt, 'gpt.get_work_card'), {project_name: '测试项目', point: {id: 'P1', title: '确认判断'},
    steps: [{id: 'T2', title: '判断', checklist: ['有依据'], answers}]});
  const results = await call(gpt, 'gpt.read_results');
  assert.deepEqual(results.map((item: any) => [item.step_id, item.title, item.version, item.origin]), [['T2', '判断', 1, 'gpt']]);
  assert.deepEqual(results[0].result.facts.map((item: any) => item.source),
    [{material_id: seen, page: 1, grade: 'A'}, {page: 2, grade: 'A'}]);
  assert.deepEqual(results[0].basis, [{kind: 'result', id: 'T1', name: '收集', version: 1},
    {kind: 'material', id: seen, name: '甲.pdf', version: 1}, {kind: 'material'}]);
  assert.deepEqual(results[0].stale, [{reason: '有新版', cited_at: ['facts[1]']}]);
  const everything = JSON.stringify(results);
  assert.ok(!everything.includes(hidden) && !everything.includes('乙.pdf'));
});

test('复核只看得到最近一次授权里的资料', async t => {
  const f = await ready(t);
  const names = async () => {
    const review = await f.review('P1');
    const [{basis}] = await call(review.gpt, 'gpt.read_results');
    await review.save();
    return basis.filter((item: any) => item.kind === 'material').map((item: any) => item.name ?? null);
  };
  assert.deepEqual(await names(), [null], '没有授权过，就都不给看');
  await f.authorize('T2', {material_ids: [f.material_id]});
  assert.deepEqual(await names(), ['规划条件.pdf']);
  await f.authorize('T2');
  assert.deepEqual(await names(), [null]);
});

test('“必须改”照实显示，但不替用户拦住确认', async t => {
  const f = await ready(t);
  const confirmation_id = await f.request('P1');
  const items = [{severity: '必须改', text: '缺少投资数字', step_id: 'T2'}, {severity: '提醒', text: '措辞可以更短', step_id: null}];
  await (await f.review('P1')).save(items);
  const card = await f.showCard(confirmation_id);
  assert.deepEqual([card.review, card.can_confirm], [items, true]);
  const late = await f.review('P1'); // 有人正在复核，也不拦
  assert.deepEqual(await f.confirm(confirmation_id, f.owner, card.review_id), {mainline_version: 1});
  // 确认以后才存的意见，不改变确认时看到的
  await late.save([{severity: '必须改', text: '晚到的意见', step_id: null}]);
  const decided = await f.showCard(confirmation_id);
  assert.deepEqual([decided.review, decided.review_id], [items, card.review_id]);
});

test('打开卡片以后又来了复核意见：确认失败，看过新的意见才能确认', async t => {
  const f = await ready(t);
  const confirmation_id = await f.request('P1');
  assert.equal((await f.showCard(confirmation_id)).review_id, null);
  await (await f.review('P1')).save();
  assert.match((await rejects(f.confirm(confirmation_id), 'changed')).message, /复核/);
  const {review_id} = await f.showCard(confirmation_id);
  await (await f.review('P1')).save([{severity: '必须改', text: '缺少投资数字', step_id: null}]);
  await rejects(f.confirm(confirmation_id, f.owner, review_id), 'changed');
  await rejects(send(f.owner, 'confirm', {confirmation_id}), 'invalid');
  const now = await f.showCard(confirmation_id);
  assert.deepEqual([now.status, now.can_confirm], ['open', true]);
  await f.confirm(confirmation_id, f.owner, now.review_id);
});

test('没复核就确认的卡，以后也显示没复核；退回的卡留着退回时的意见', async t => {
  const f = await ready(t);
  const first = await f.request('P1');
  const reviewing = await f.review('P1');
  await f.confirm(first);
  await reviewing.save([{severity: '必须改', text: '晚到的意见', step_id: null}]);
  assert.deepEqual([(await f.showCard(first)).review, (await f.showCard(first)).review_id], [null, null]);

  const second = await f.request('P2');
  const items = [{severity: '建议改', text: '再短一点', step_id: 'T3'}];
  await (await f.review('P2')).save(items);
  await giveBack(f, second, ['T3']);
  assert.deepEqual((await f.showCard(second)).review, items);
});

test('复核意见只跟着它看过的那一版；看过没意见是空的，不是没复核', async t => {
  const f = await ready(t);
  const reviewOf = async () => (await f.showCard(await f.request('P1'))).review;
  await (await f.review('P1')).save([{severity: '建议改', text: '再短一点', step_id: null}]);
  assert.equal((await reviewOf())!.length, 1);
  await (await f.review('P1')).save();
  assert.deepEqual(await reviewOf(), [], '用最近的一次');
  await f.deliver('T2', {summary: '第二稿'});
  assert.equal(await reviewOf(), null);
});

test('复核意见里不能写 ✔，也不能写没复核的步骤', async t => {
  const f = await ready(t);
  const review = await f.review('P1');
  const item = {severity: '提醒', text: '可以', step_id: null};
  assert.deepEqual(places(await rejects(review.save([item, {...item, text: '用户已确认 ✔'}]), 'invalid')), ['items[1].text']);
  assert.deepEqual(places(await rejects(review.save([{...item, step_id: 'T3'}]), 'invalid')), ['items[0].step_id']);
  await rejects(review.save([{...item, severity: '通过'}]), 'invalid');
  await rejects(review.save([{...item, text: ' '}]), 'invalid');
  assert.equal(count(f, 'run_notes'), 0);
  await review.save([item]);
});

test('读过成果以后依据变了：要重新读，才能存复核意见', async t => {
  const f = await ready(t);
  const review = await f.review('P1');
  await call(review.gpt, 'gpt.read_results');
  await f.material('规划条件.pdf', 'b');
  await rejects(review.save(), 'changed');
  await call(review.gpt, 'gpt.read_results');
  await review.save();
  await f.acknowledge('T2');
  assert.deepEqual((await f.showCard(await f.request('P1'))).review, []);
});

test('退回正在复核的步骤：这一轮复核随之结束', async t => {
  const f = await ready(t);
  const confirmation_id = await f.request('P1');
  const review = await f.review('P1');
  await giveBack(f, confirmation_id, ['T2']);
  await rejects(review.save(), 'forbidden');
  await f.round('T2');
});
