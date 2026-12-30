import assert from 'node:assert/strict';
import test from 'node:test';
import type {TestContext} from 'node:test';
import type {ApiError} from '../../src/core/errors.ts';
import type {Client} from '../../src/core/service.ts';
import {bench, call, fact, moduleVariant, rejects, resultOf, send} from '../helpers.ts';

const missing = (error: ApiError) => (error.details as {missing: {id: string; reason: string}[]}).missing;

// 按需的 T4 也写一条结论。together：和 T5 的结论放在同一张卡上，不然单独一张
async function ready(t: TestContext, together: boolean) {
  const modules = moduleVariant(t, (step, definition) => {
    step('T4').concludes = ['乙.0'];
    if (together) definition.confirm_points[2].conclusions.push('乙.0');
    else definition.confirm_points.push({id: 'P4', title: '确认补充', conclusions: ['乙.0']});
  });
  const f = await bench(t, {modules});
  for (const step of ['T1', 'T2', 'T3']) await f.deliver(step);
  await f.confirm(await f.request('P1'));
  await f.confirm(await f.request('P2'));
  const four = (summary = '补充') => ({...resultOf('T4'), conclusions: {'乙.0': {summary}}});
  return {
    ...f, four,
    saveFour: (expected_version = 0, summary = '补充') => f.save(f.owner, 'T4', four(summary), {expected_version}),
    drop: (step_id = 'T4', client: Client = f.owner, reason = '甲方说不用做') =>
      send(client, 'dropStep', {project_id: f.projectId, step_id, reason}),
  };
}
type Ready = Awaited<ReturnType<typeof ready>>;

for (const [how, begin] of Object.entries<(f: Ready) => Promise<unknown>>({
  存过草稿就停下: async f => {
    const round = await f.round('T4');
    await round.draft(f.four());
    await round.stop();
  },
  交回以后被退回: async f => {
    await f.saveFour();
    await f.save(f.owner, 'T5', resultOf('T5'), {origin: 'external', expected_version: 1});
    await send(f.owner, 'returnConfirmation', {confirmation_id: await f.request('P3'), reason: '不做了', step_ids: ['T4']});
  },
  问了没答就停下: async f => {
    const round = await f.round('T4');
    await send(round.gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '补充'});
    await round.stop();
  },
})) {
  test(`开始过的按需步骤可以写明不做，之后和没做过一样（${how}）`, async t => {
    const f = await ready(t, true);
    await f.deliver('T5');
    await begin(f);
    await rejects(f.request('P3'), 'blocked');
    await f.authorize('T5');
    assert.equal(missing(await rejects(send(f.owner, 'startRun', {project_id: f.projectId, step_id: 'T5'}), 'blocked'))[0].id, 'T4');
    f.clock.now = f.at(3);
    await f.drop();

    const step = await f.step('T4');
    assert.deepEqual([step.state, step.version, step.returned_reason, step.stale, step.conclusions],
      ['还没做', null, null, [], [{id: '乙.0', state: '没有'}]]);
    assert.deepEqual(step.dropped, {user_id: f.users.owner, name: '赵甲', at: f.at(3).toISOString(), reason: '甲方说不用做'});
    assert.deepEqual((await f.progress()).todo, []);
    if (how === '交回以后被退回') await f.deliver('T5'); // 它用过退回的那一版，要重新交
    const card = await f.request('P3');
    assert.deepEqual((await f.showCard(card)).items.map(item => item.conclusion), ['乙.1']);
    await f.confirm(card);
    assert.equal((await f.step('T5')).dropped, null);
  });
}

test('前面的按需步骤留着草稿，拦住了已经发出的卡：写明不做以后就能确认', async t => {
  const f = await ready(t, false);
  await f.deliver('T5');
  const card = await f.request('P3');
  const round = await f.round('T4');
  await round.draft(f.four());
  await round.stop();
  await rejects(f.confirm(card), 'blocked');
  await f.drop();
  await f.confirm(card);
});

test('用到它的成果要重看，有它的卡作废；去掉引用、重新交回以后就好了', async t => {
  const f = await ready(t, true);
  await f.saveFour();
  await f.deliver('T5', {facts: [fact({step: 'T4'})]});
  const card = await f.request('P3');
  await f.drop();
  const stale = async () => (await f.step('T5')).stale.map((item: any) => [item.kind, item.id, item.name, item.reason, item.cited_at]);
  assert.deepEqual(await stale(), [['result', 'T4', '补充', '上游不做了', ['facts[0]']]]);
  assert.equal((await f.showCard(card)).status, 'outdated');
  await rejects(f.confirm(card), 'changed');
  await rejects(f.request('P3'), 'blocked');

  // 又开始做、还没有交回：不能说它不做了，也不能说它退回了
  const again = await f.round('T4');
  assert.equal((await stale())[0][3], '上游还没交回');
  await again.stop();

  await rejects(f.deliver('T5', {facts: [fact({step: 'T4'})]}), 'invalid');
  await f.deliver('T5');
  assert.deepEqual(await stale(), []);
  await f.confirm(await f.request('P3'));
});

test('只有负责人能去掉，只能去掉按需的；已确认的和有人占着的不能去掉', async t => {
  const f = await ready(t, true);
  await f.saveFour();
  await f.deliver('T5');
  for (const client of [f.member, f.reader]) await rejects(f.drop('T4', client), 'forbidden');
  await rejects(f.drop('T4', f.outsider), 'not_found');
  await rejects(f.drop('没有'), 'not_found');
  await rejects(f.drop('T4', f.owner, ' '), 'invalid');
  await rejects(f.drop('T5'), 'invalid');

  const review = await f.review('P3');
  await rejects(f.drop(), 'busy');
  await review.save();
  const card = await f.request('P3');
  await f.confirm(card, f.owner, (await f.showCard(card)).review_id);
  await rejects(f.drop(), 'blocked');
  await f.withdraw(card);
  const round = await f.round('T4', {client: f.member});
  const error = await rejects(f.drop(), 'busy');
  assert.equal((error.details as {name: string}).name, '钱乙');
  assert.equal(f.count('step_drops'), 0);

  // 过期了还没清掉的一轮不算有人占着
  await send(round.gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '补充'});
  f.clock.now = f.at(16);
  await f.drop();
  await send(f.member, 'stopRun', {run_id: round.run_id, reason: '停'});
  assert.deepEqual([(await f.step('T4')).state, (await f.progress()).todo], ['还没做', []]);
});

test('去掉以后又开始做，或者用户自己交了一份，就又算数了', async t => {
  const f = await ready(t, false);
  await f.saveFour();
  await f.drop();
  const now = async () => {
    const {state, dropped, version, latest_version} = await f.step('T4');
    return [state, dropped?.reason ?? null, version, latest_version];
  };
  assert.deepEqual(await now(), ['还没做', '甲方说不用做', null, 1]);

  const misclick = await f.round('T4');
  assert.deepEqual(await now(), ['正在做', null, null, 1]);
  await misclick.stop();
  assert.deepEqual(await now(), ['还没做', '甲方说不用做', null, 1], '什么都没存，等于没开始');

  const round = await f.round('T4');
  await round.draft(f.four('第二稿'));
  await round.stop();
  assert.deepEqual(await now(), ['停下了', null, null, 2]);
  await f.drop('T4', f.owner, '还是不做');
  assert.deepEqual(await now(), ['还没做', '还是不做', null, 2]);

  await f.saveFour(2, '自己写的');
  assert.deepEqual(await now(), ['做完了', null, 3, 3]);
  await f.confirm(await f.request('P4'));
});

async function asking(t: TestContext) {
  const f = await ready(t, false);
  await f.deliver('T5');
  await f.drop();
  const round = await f.round('T4', {client: f.member});
  const {question_id} = await send(round.gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '补充'});
  const listed = () => call(f.reader, 'listQuestions', {project_id: f.projectId});
  return {
    f, round, question_id,
    async now() {
      const {state, dropped} = await f.step('T4');
      const todo = (await f.progress()).todo.filter((item: any) => item.kind === 'question');
      return [state, dropped?.reason ?? null, todo.length, (await listed()).filter((item: any) => item.answer === null).length];
    },
  };
}
const WAITING = ['等你', null, 1, 1];
const DROPPED = ['还没做', '甲方说不用做', 0, 0];

for (const [how, end] of Object.entries<(a: Awaited<ReturnType<typeof asking>>) => Promise<unknown>>({
  自己停下: ({round}) => round.stop(),
  负责人收回: ({f}) => send(f.owner, 'releaseTask', {project_id: f.projectId, step_id: 'T4'}),
  移出项目: ({f}) => send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.member, role: null}),
  改为只读: ({f}) => send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.member, role: '只读'}),
  回答以后停下: async ({f, round, question_id}) => {
    await send(f.owner, 'answerQuestion', {question_id, answer: '三层'});
    await round.stop();
  },
})) test(`不做了的步骤又开工，只提了问题就由人结束（${how}）：仍算不做了，问题不留在待办里`, async t => {
  const a = await asking(t);
  const {f, question_id} = a;
  assert.deepEqual(await a.now(), WAITING);
  await end(a);
  assert.deepEqual(await a.now(), DROPPED);
  await f.confirm(await f.request('P3', f.owner)); // 也不挡后面的

  // 再开工，旧问题不会冒出来，也不挡交回
  const again = await f.round('T4');
  assert.deepEqual(await a.now(), ['正在做', null, 0, 0]);
  await again.draft(f.four());
  await again.submit();
  await send(f.owner, 'answerQuestion', {question_id, answer: '四层'}); // 界面晚了一步，答了也不影响
  assert.equal((await f.step('T4')).state, '做完了');
});

test('不做了的步骤又开工，提了问题以后太久没动静：问题还等着回答，不退回“不做了”', async t => {
  const a = await asking(t);
  const {f, round, question_id} = a;
  f.clock.now = f.at(16);
  assert.deepEqual(await a.now(), WAITING);
  await round.stop(); // 过期以后才点停下，那一轮早就结束了
  assert.deepEqual(await a.now(), WAITING);

  // 有人接手，问题还在；接手的人什么都没做就停下，等于没接手
  const next = await f.round('T4');
  assert.deepEqual(await a.now(), WAITING);
  await send(next.gpt, 'gpt.ask_user', {question: '多大？', options: [], affects: '补充'});
  await next.stop();
  assert.deepEqual(await a.now(), WAITING);

  // 回答以后等人继续，也不退回去；再写明一次才算不做
  await send(f.owner, 'answerQuestion', {question_id, answer: '三层'});
  assert.deepEqual(await a.now(), ['停下了', null, 0, 0]);
  await f.drop();
  assert.deepEqual(await a.now(), DROPPED);
});

test('不做了的步骤又开工，过期以后直接由别人接手做完：问题要先回答', async t => {
  const a = await asking(t);
  const {f, question_id} = a;
  f.clock.now = f.at(16);
  const next = await f.round('T4');
  assert.deepEqual(await a.now(), WAITING);
  await next.draft(f.four());
  await rejects(next.submit(), 'blocked');
  await send(f.owner, 'answerQuestion', {question_id, answer: '三层'});
  await next.submit();
  assert.equal((await f.step('T4')).state, '做完了');
});
