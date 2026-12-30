import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import type {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {z} from 'zod';
import {conclusionState, currentRef, digest, freezeBasis, staleRefs} from '../../src/core/basis.ts';
import type {Ref} from '../../src/core/basis.ts';
import {liveClaim} from '../../src/core/claims.ts';
import type {ApiError, Json} from '../../src/core/errors.ts';
import {endRun} from '../../src/core/methods/runs.ts';
import {METHODS} from '../../src/core/service.ts';
import type {Client, Ctx, MethodDef} from '../../src/core/service.ts';
import {call, fixture, rejects, seedConfirmation, seedResult, send} from '../helpers.ts';

const at = (minutes: number) => new Date(Date.parse('2026-01-01T00:00:00.000Z') + minutes * 60_000);

// 时间由测试拨动；写草稿换成一个什么都不干的方法，这里只看写不写得进去
async function setup(t: TestContext, options: {typeId?: string} = {}) {
  const clock = {now: at(0)};
  const f = await fixture(t, {...options, now: () => clock.now});
  const db = f.openDb();
  const methods = METHODS as Map<string, MethodDef>;
  const before = methods.get('gpt.save_draft');
  methods.set('gpt.save_draft', {name: 'gpt.save_draft', who: 'gpt', write: true, minRole: null,
    input: z.strictObject({}), projectOf: () => null, run: () => '写进去了'});
  t.after(() => before ? methods.set('gpt.save_draft', before) : methods.delete('gpt.save_draft'));

  const project_id = f.projectId;
  return {
    ...f, db, clock,
    authorize: (client: Client, step_ids: string[], o: {material_ids?: string[]; waived?: string[]} = {}) =>
      send(client, 'authorizeWork', {project_id, step_ids, material_ids: [], waived: [], ...o}),
    start: (client: Client, step_id: string) => send(client, 'startRun', {project_id, step_id}),
    stop: (client: Client, run_id: string, reason = '停') => send(client, 'stopRun', {run_id, reason}),
    task: (step: string) => db.prepare('SELECT * FROM tasks WHERE project_id = ? AND step_id = ?').get(project_id, step)!,
    run: (id: string) => db.prepare('SELECT * FROM runs WHERE id = ?').get(id)!,
    seed: (step: string, payload?: {[key: string]: Json}, o?: {basis?: Json; submit?: boolean}) =>
      seedResult(db, project_id, step, payload, o),
    confirm: (step: string, id: string, status?: 'open' | 'confirmed' | 'withdrawn') =>
      seedConfirmation(db, project_id, step, id, status),
    ctx: () => ({db, now: clock.now, actor: {kind: 'user', user_id: f.users.owner, name: '赵甲'}}) as Ctx,
    async gpt(client: Client, run_id: string, service = f.service) {
      return service.connect((await call(client, 'openRunToken', {run_id})).token);
    },
    async material(name: string, sha: string) {
      const saved = await send(f.owner, 'registerMaterial',
        {project_id, name, rel_path: `项目资料/${name}`, sha256: sha.repeat(64), size: 1});
      return String(saved.material_id);
    },
  };
}

const write = (gpt: Client) => send(gpt, 'gpt.save_draft');
const missing = (error: ApiError) => (error.details as {missing: {id: string; reason: string}[]}).missing;
const missingIds = (error: ApiError) => missing(error).map(item => item.id);
const count = (db: DatabaseSync, table: string) => Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n);
const conclusion = (id: string, summary = '第一稿') => ({conclusions: {[id]: {summary}}});

test('没有授权不能开工；授权没包含的步骤不能开工', async t => {
  const f = await setup(t);
  assert.match((await rejects(f.start(f.member, 'T1'), 'blocked')).message, /授权/);
  await f.authorize(f.member, ['T2', 'T3']);
  const error = await rejects(f.start(f.member, 'T1'), 'blocked');
  assert.deepEqual(missing(error), [{id: 'T1', reason: '还没有开工授权'}]);
  assert.equal(count(f.db, 'runs') + count(f.db, 'claims'), 0);

  await f.authorize(f.member, ['T1']);
  const started = await f.start(f.member, 'T1');
  assert.deepEqual(started, {run_id: started.run_id, task_id: f.task('T1').id, expires_at: at(15).toISOString()});
  assert.equal(f.task('T1').status, 'running');
  await rejects(f.start(f.reader, 'T1'), 'forbidden');
  await rejects(f.start(f.outsider, 'T1'), 'not_found');
  await rejects(f.start(f.member, '没有'), 'not_found');
});

test('授权里只能写本项目的步骤、资料和结论', async t => {
  const f = await setup(t);
  const other = await send(f.owner, 'createProject', {name: '另一个', module_id: 'k-test', type_id: null});
  const {material_id} = await send(f.owner, 'registerMaterial', {project_id: other.project_id, name: '别处.pdf',
    rel_path: '项目资料/别处.pdf', sha256: 'a'.repeat(64), size: 1});
  assert.deepEqual((await rejects(f.authorize(f.owner, ['T1', '没有']), 'not_found')).details, {ids: ['没有']});
  assert.deepEqual((await rejects(f.authorize(f.owner, ['T1'], {material_ids: [material_id]}), 'not_found')).details,
    {ids: [material_id]});
  assert.deepEqual((await rejects(f.authorize(f.owner, ['T1'], {waived: ['T2', '甲.1', '甲.9']}), 'not_found')).details,
    {ids: ['甲.9']});
  await rejects(f.authorize(f.owner, []), 'invalid');
  await rejects(f.authorize(f.reader, ['T1']), 'forbidden');
  assert.equal(count(f.db, 'authorizations'), 0);
});

test('前一步没交回不能开工；负责人写明跳过后可以', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T2', 'T3']);
  assert.deepEqual(missingIds(await rejects(f.start(f.member, 'T2'), 'blocked')), ['T1']);
  const both = missing(await rejects(f.start(f.member, 'T3'), 'blocked'));
  assert.deepEqual(both, [{id: 'T2', reason: '还没交回'}, {id: '甲.1', reason: '还没交回'}], '缺的全部列出来');

  await rejects(f.authorize(f.member, ['T2'], {waived: ['T1']}), 'forbidden');
  await rejects(f.start(f.member, 'T2'), 'blocked');
  await f.authorize(f.owner, ['T2'], {waived: ['T1']});
  await f.start(f.member, 'T2');
  // 跳过一步，它写的结论也一起跳过
  await f.authorize(f.owner, ['T3'], {waived: ['T2']});
  const {run_id} = await f.start(f.member, 'T3');
  assert.equal(f.run(run_id).basis, '[]');
});

test('没做的按需步骤不挡后面', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T4', 'T5']);
  f.seed('T3', conclusion('甲.2'));
  assert.deepEqual(missing(await rejects(f.start(f.member, 'T5'), 'blocked')), [{id: '甲.2', reason: '还没确认'}]);
  f.confirm('T3', '甲.2');
  const {run_id} = await f.start(f.member, 'T5');
  assert.deepEqual(JSON.parse(String(f.run(run_id).basis)).map((ref: Ref) => ref.id), ['甲.2']);
  await f.stop(f.member, run_id);

  // 有人在做、或者存过草稿的按需步骤，就要等它交回；什么都没存就停下，等于没做
  const optional = await f.start(f.member, 'T4');
  assert.deepEqual(missingIds(await rejects(f.start(f.member, 'T5'), 'blocked')), ['T4']);
  await f.stop(f.member, optional.run_id);
  assert.equal(f.task('T4').status, 'todo');
  await f.stop(f.member, (await f.start(f.member, 'T5')).run_id);
  f.seed('T4', {}, {submit: false});
  assert.deepEqual(missingIds(await rejects(f.start(f.member, 'T5'), 'blocked')), ['T4']);
});

test('没做的按需步骤写的结论，也不挡后面、不记进依据', async t => {
  const f = await setup(t);
  const definition = JSON.parse(String(f.db.prepare('SELECT definition FROM projects').get()!.definition));
  const step = (id: string) => definition.steps.find((item: {id: string}) => item.id === id);
  step('T4').concludes = ['乙.0'];
  step('T5').inputs.conclusions.push({id: '乙.0', state: '已确认'});
  f.db.prepare('UPDATE projects SET definition = ?').run(JSON.stringify(definition));
  f.seed('T3', conclusion('甲.2'));
  f.confirm('T3', '甲.2');
  await f.authorize(f.member, ['T4', 'T5']);
  const {run_id} = await f.start(f.member, 'T5');
  assert.deepEqual(JSON.parse(String(f.run(run_id).basis)).map((ref: Ref) => ref.id), ['甲.2']);
  await f.stop(f.member, run_id);

  f.seed('T4', {}, {submit: false});
  assert.deepEqual(missing(await rejects(f.start(f.member, 'T5'), 'blocked')),
    [{id: 'T4', reason: '还没交回'}, {id: '乙.0', reason: '还没交回'}]);
});

test('确认被撤回的结论不能接着用；负责人可以只跳过这一条', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T3']);
  f.seed('T2', conclusion('甲.1'));
  f.confirm('T2', '甲.1', 'withdrawn');
  assert.deepEqual(missing(await rejects(f.start(f.member, 'T3'), 'blocked')), [{id: '甲.1', reason: '确认已撤回'}]);
  await f.authorize(f.owner, ['T3'], {waived: ['甲.1']});
  await f.start(f.member, 'T3');
});

test('整份引用的上游，确认被撤回时也不能开工', async t => {
  const f = await setup(t, {typeId: '改造'});
  await f.authorize(f.member, ['T2']);
  f.seed('T1');
  f.seed('T1x', conclusion('甲.0'));
  f.confirm('T1x', '甲.0', 'withdrawn');
  assert.deepEqual(missing(await rejects(f.start(f.member, 'T2'), 'blocked')), [{id: 'T1x', reason: '确认已撤回'}]);
  f.confirm('T1x', '甲.0');
  await f.start(f.member, 'T2');
});

test('上游要重看时不能开工', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T3']);
  const first = f.seed('T1', {narrative: '第一稿'});
  const basis = [{kind: 'result', id: first.task_id, project_id: f.projectId, version: 1, digest: digest({narrative: '第一稿'})}];
  f.seed('T2', conclusion('甲.1'), {basis});
  f.seed('T1', {narrative: '第二稿'});
  assert.deepEqual(missing(await rejects(f.start(f.member, 'T3'), 'blocked')), [{id: 'T2', reason: '需要重看'}]);
  await f.authorize(f.owner, ['T3'], {waived: ['T2']});
  await f.start(f.member, 'T3');
});

test('结论已确认的步骤要先撤回确认才能重做', async t => {
  const f = await setup(t);
  f.seed('T1');
  f.seed('T2', conclusion('甲.1'));
  f.confirm('T2', '甲.1');
  await f.authorize(f.owner, ['T2'], {waived: ['甲.1', 'T2']});
  const error = await rejects(f.start(f.owner, 'T2'), 'blocked');
  assert.match(error.message, /先撤回确认/);
  assert.deepEqual(missingIds(error), ['甲.1']);
  f.confirm('T2', '甲.1', 'withdrawn');
  await f.start(f.owner, 'T2');
});

test('上级结论没确认时不能开工；确认后记进依据', async t => {
  const f = await setup(t);
  const child = (await send(f.owner, 'createProject', {name: '下级', module_id: 'k-test', type_id: null})).project_id;
  f.db.prepare('UPDATE projects SET parent_id = ? WHERE id = ?').run(f.projectId, child);
  f.db.prepare('INSERT INTO project_inputs VALUES (?, ?, ?)').run(child, '甲.1', f.projectId);
  const start = () => send(f.owner, 'startRun', {project_id: child, step_id: 'T1'});
  await send(f.owner, 'authorizeWork', {project_id: child, step_ids: ['T1'], material_ids: [], waived: []});
  assert.deepEqual(missing(await rejects(start(), 'blocked')), [{id: '甲.1', reason: '上级项目里还没有交回'}]);
  f.seed('T2', conclusion('甲.1'));
  assert.deepEqual(missing(await rejects(start(), 'blocked')), [{id: '甲.1', reason: '上级项目里还没有确认'}]);
  f.confirm('T2', '甲.1');
  const {run_id} = await start();
  assert.deepEqual(JSON.parse(String(f.run(run_id).basis)),
    [{kind: 'parent', id: '甲.1', project_id: f.projectId, version: 1, digest: digest({summary: '第一稿'})}]);
});

test('两人同时开同一个包，只有一个成功', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T1']);
  const r = await Promise.allSettled([f.start(f.owner, 'T1'), f.start(f.member, 'T1')]);
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 1);
  const failed = r.find(x => x.status === 'rejected')!.reason;
  assert.equal(failed.code, 'busy');
  const claim = liveClaim(f.ctx(), String(f.task('T1').id))!;
  assert.equal(failed.details.name, claim.name);
  assert.ok(['赵甲', '钱乙'].includes(claim.name));
  assert.equal(count(f.db, 'runs'), 1);
});

test('两个服务实例开同一个库，结果一样', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T1']);
  const other = f.connect(f.open(), 'member');
  const r = await Promise.allSettled([f.start(f.owner, 'T1'), f.start(other, 'T1')]);
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 1);
  const {code, details} = r.find(x => x.status === 'rejected')!.reason;
  assert.equal(code, 'busy');
  assert.equal(details.name, liveClaim(f.ctx(), String(f.task('T1').id))!.name);

  // 在另一个服务里收回，这边的 GPT 凭证也写不进去
  const holder = f.run(details.run_id).user_id === f.users.owner ? f.owner : f.member;
  const gpt = await f.gpt(holder, details.run_id);
  await write(gpt);
  await send(f.connect(f.open(), 'owner'), 'releaseTask', {project_id: f.projectId, step_id: 'T1'});
  assert.match((await rejects(write(gpt), 'forbidden')).message, /这一轮已经结束/);
});

test('同一项目的不同包可以同时做', async t => {
  const f = await setup(t);
  f.seed('T1');
  await f.authorize(f.member, ['T1', 'T2']);
  const [a, b] = await Promise.all([f.start(f.owner, 'T1'), f.start(f.member, 'T2')]);
  assert.equal(await write(await f.gpt(f.owner, a.run_id)), '写进去了');
  assert.equal(await write(await f.gpt(f.member, b.run_id)), '写进去了');
  assert.equal(count(f.db, 'claims'), 2);
});

test('过了 15 分钟自动释放，别人能接手，原来那轮写不进去', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T1']);
  const {run_id, task_id} = await f.start(f.member, 'T1');
  const gpt = await f.gpt(f.member, run_id);
  f.seed('T1', {narrative: '草稿'}, {submit: false});
  f.clock.now = new Date(at(15).getTime() - 1);
  await rejects(f.start(f.owner, 'T1'), 'busy');

  f.clock.now = at(30);
  assert.equal(liveClaim(f.ctx(), task_id), null);
  const late = [
    await rejects(write(gpt), 'forbidden'),
    await rejects(send(f.member, 'renewRun', {run_id}), 'forbidden'),
    await rejects(call(f.member, 'openRunToken', {run_id}), 'forbidden'),
  ];
  const next = await f.start(f.owner, 'T1');
  late.push(await rejects(write(gpt), 'forbidden'), await rejects(send(f.member, 'renewRun', {run_id}), 'forbidden'));
  for (const {message} of late) {
    assert.match(message, /这一轮已经结束/);
    assert.match(message, /草稿还在/);
    assert.match(message, /继续/);
    assert.equal(message, late[0].message, '有没有人接手，说法都一样');
  }
  assert.deepEqual([f.run(run_id).end_reason, f.run(run_id).ended_at], ['占用过期', at(15).toISOString()], '停下的时间是过期那一刻，不是有人接手的时候');
  assert.equal(liveClaim(f.ctx(), task_id)!.name, '赵甲');
  assert.equal(await write(await f.gpt(f.owner, next.run_id)), '写进去了');
  assert.equal(count(f.db, 'result_versions'), 1, '草稿保留');
});

test('电脑醒来后，同一个人点继续就能接上', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T1']);
  const old = await f.start(f.member, 'T1');
  f.clock.now = at(30);
  const next = await f.start(f.member, 'T1');
  assert.notEqual(next.run_id, old.run_id);
  assert.equal(next.task_id, old.task_id);
  assert.equal(f.task('T1').status, 'running');
  assert.equal(await write(await f.gpt(f.member, next.run_id)), '写进去了');
});

test('按时续期就不会释放', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T1']);
  const {run_id} = await f.start(f.member, 'T1');
  f.clock.now = at(14);
  assert.deepEqual(await send(f.member, 'renewRun', {run_id}), {expires_at: at(29).toISOString()});
  await rejects(send(f.owner, 'renewRun', {run_id}), 'forbidden');
  await rejects(send(f.outsider, 'renewRun', {run_id}), 'not_found');
  await rejects(send(f.member, 'renewRun', {run_id: randomUUID()}), 'not_found');

  // GPT 写成功一次也算有动静，没写成不算
  f.clock.now = at(28);
  const gpt = await f.gpt(f.member, run_id);
  await write(gpt);
  f.clock.now = at(42);
  await rejects(f.start(f.owner, 'T1'), 'busy');
  await rejects(send(gpt, 'gpt.save_draft', {多余: 1}), 'invalid');
  f.clock.now = at(43);
  await rejects(write(gpt), 'forbidden');
});

test('GPT 只是读也算有动静；被拒绝的不算', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T1']);
  const {run_id, task_id} = await f.start(f.member, 'T1');
  const gpt = await f.gpt(f.member, run_id);
  const expires = () => liveClaim(f.ctx(), task_id)!.expires_at;
  f.clock.now = at(10);
  await call(gpt, 'gpt.list_materials');
  assert.equal(expires(), at(25).toISOString());
  f.clock.now = at(20);
  await call(gpt, 'gpt.get_work_card');
  assert.equal(expires(), at(35).toISOString());
  f.clock.now = at(30);
  await rejects(call(gpt, 'gpt.read_results'), 'forbidden');
  await rejects(call(gpt, 'gpt.list_materials', {多余: 1}), 'invalid');
  await rejects(call(gpt, 'getProgress', {project_id: f.projectId}), 'forbidden');
  assert.equal(expires(), at(35).toISOString());
});

test('移出成员：占用释放，用户凭证和 GPT 凭证都不能再写', async t => {
  const f = await setup(t);
  const other = await send(f.member, 'createProject', {name: '自己的', module_id: 'k-test', type_id: null});
  await f.authorize(f.member, ['T1']);
  const {run_id, task_id} = await f.start(f.member, 'T1');
  const gpt = await f.gpt(f.member, run_id);
  f.seed('T1', {narrative: '草稿'}, {submit: false});
  await send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.member, role: null});

  assert.equal(liveClaim(f.ctx(), task_id), null);
  assert.equal(f.run(run_id).end_reason, '移出项目');
  assert.equal(f.task('T1').status, 'paused');
  assert.match((await rejects(write(gpt), 'forbidden')).message, /这一轮已经结束.*草稿还在/);
  for (const attempt of [
    () => f.start(f.member, 'T1'),
    () => f.authorize(f.member, ['T1']),
    () => send(f.member, 'renewRun', {run_id}),
    () => call(f.member, 'openRunToken', {run_id}),
    () => f.stop(f.member, run_id),
  ]) await rejects(attempt(), 'not_found');
  await call(f.member, 'getProject', {project_id: other.project_id});
  assert.equal(count(f.db, 'result_versions'), 1, '草稿保留');
  await f.start(f.owner, 'T1');

  // 再加回来，原来那一轮也不会活过来
  await send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.member, role: '成员'});
  await rejects(write(gpt), 'forbidden');
});

test('改成只读的人也放开占用；别的项目里的占用不动', async t => {
  const f = await setup(t);
  const {project_id} = await send(f.member, 'createProject', {name: '自己的', module_id: 'k-test', type_id: null});
  await send(f.member, 'authorizeWork', {project_id, step_ids: ['T1'], material_ids: [], waived: []});
  const elsewhere = await send(f.member, 'startRun', {project_id, step_id: 'T1'});
  await f.authorize(f.member, ['T1']);
  const {run_id, task_id} = await f.start(f.member, 'T1');
  const setRole = (role: string) => send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.member, role});
  await setRole('负责人');
  assert.ok(liveClaim(f.ctx(), task_id));
  await setRole('只读');
  assert.equal(liveClaim(f.ctx(), task_id), null);
  assert.equal(f.run(run_id).end_reason, '改为只读');
  assert.ok(liveClaim(f.ctx(), elsewhere.task_id));
});

test('凭证不进数据库', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T1']);
  const {run_id} = await f.start(f.member, 'T1');
  const {token} = await call(f.member, 'openRunToken', {run_id});
  await write(f.service.connect(token));
  await f.stop(f.member, run_id);
  assert.equal(METHODS.get('openRunToken')!.write, false, '写方法的返回值会存进库');
  assert.ok(existsSync(`${f.dbPath}-wal`));
  for (const file of [f.dbPath, `${f.dbPath}-wal`]) assert.equal(readFileSync(file).includes(token), false);
});

test('只有占用者能取凭证；再取一次，上一个作废', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T1']);
  const {run_id} = await f.start(f.member, 'T1');
  await rejects(call(f.owner, 'openRunToken', {run_id}), 'forbidden');
  await rejects(call(f.outsider, 'openRunToken', {run_id}), 'not_found');
  const first = await f.gpt(f.member, run_id);
  const second = await f.gpt(f.member, run_id);
  assert.match((await rejects(write(first), 'forbidden')).message, /凭证无效或已经作废/);
  await write(second);
});

test('在另一个服务里重新取凭证，这边的旧凭证也马上作废', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T1']);
  const {run_id} = await f.start(f.member, 'T1');
  const other = f.open();
  const here = await f.gpt(f.member, run_id);
  await write(here);
  const there = await f.gpt(f.connect(other, 'member'), run_id, other);
  assert.match((await rejects(write(here), 'forbidden')).message, /凭证无效或已经作废/);
  await write(there);
  const again = await f.gpt(f.member, run_id);
  await rejects(write(there), 'forbidden');
  await write(again);
});

test('重开服务后，占用者能重新取凭证接着做', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T1']);
  const {run_id} = await f.start(f.member, 'T1');
  const {token} = await call(f.member, 'openRunToken', {run_id});
  f.service.close();

  const reopened = f.open();
  const member = f.connect(reopened, 'member');
  await rejects(write(reopened.connect(token)), 'forbidden');
  const busy = await rejects(f.start(member, 'T1'), 'busy');
  assert.equal((busy.details as {run_id: string}).run_id, run_id, '从这里能找回自己那一轮');
  assert.equal(await write(await f.gpt(member, run_id, reopened)), '写进去了');
});

test('加了资料再点开始：进行中的轮次换用新授权', async t => {
  const f = await setup(t);
  f.seed('T1');
  const first = await f.authorize(f.member, ['T1', 'T2']);
  const one = await f.start(f.member, 'T1');
  const two = await f.start(f.owner, 'T2');
  const second = await f.authorize(f.member, ['T1'], {material_ids: [await f.material('任务书.pdf', 'a')]});
  assert.equal(f.run(one.run_id).authorization_id, second.authorization_id);
  assert.equal(f.run(two.run_id).authorization_id, first.authorization_id, '没包含的步骤不动');

  await f.stop(f.member, one.run_id);
  await f.authorize(f.member, ['T1', 'T2']);
  assert.equal(f.run(one.run_id).authorization_id, second.authorization_id, '已结束的轮次不动');
});

test('成员加资料再点开始，负责人写明的跳过照样有效；多带了步骤就不沿用', async t => {
  const f = await setup(t);
  const waivedIn = (id: string) => JSON.parse(String(f.db.prepare('SELECT waived FROM authorizations WHERE id = ?').get(id)!.waived));
  await f.authorize(f.owner, ['T2', 'T3'], {waived: ['T1', 'T2']});
  const {run_id} = await f.start(f.member, 'T2');
  const gpt = await f.gpt(f.member, run_id);
  const material = await f.material('任务书.pdf', 'a');
  const again = await f.authorize(f.member, ['T2'], {material_ids: [material]});
  assert.deepEqual(waivedIn(again.authorization_id), ['T1', 'T2']);
  assert.equal(f.run(run_id).authorization_id, again.authorization_id);
  await write(gpt);
  await f.stop(f.member, run_id);
  const next = await f.start(f.member, 'T2');
  assert.deepEqual(JSON.parse(String(f.run(next.run_id).basis)).map((ref: Ref) => ref.id), [material]);
  await f.stop(f.member, next.run_id);

  // 两步现在来自两份授权，但跳过的内容相同，仍然沿用
  const both = await f.authorize(f.member, ['T2', 'T3']);
  assert.deepEqual(waivedIn(both.authorization_id), ['T1', 'T2']);

  const wider = await f.authorize(f.member, ['T2', 'T4']);
  assert.deepEqual(waivedIn(wider.authorization_id), []);
  assert.deepEqual(missingIds(await rejects(f.start(f.member, 'T2'), 'blocked')), ['T1']);

  // 两步跳过的内容不同，不能混用
  const mixed = await f.authorize(f.member, ['T2', 'T3']);
  assert.deepEqual(waivedIn(mixed.authorization_id), []);

  // 负责人自己再点，以这次写的为准
  await f.authorize(f.owner, ['T2'], {waived: ['T1']});
  const replaced = await f.authorize(f.owner, ['T2']);
  assert.deepEqual(waivedIn(replaced.authorization_id), []);
  await rejects(f.start(f.member, 'T2'), 'blocked');
});

test('停下自己的，收回别人的', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T1']);
  const release = (client: Client) => send(client, 'releaseTask', {project_id: f.projectId, step_id: 'T1'});
  const first = await f.start(f.member, 'T1');
  const gpt = await f.gpt(f.member, first.run_id);
  await rejects(f.stop(f.owner, first.run_id), 'forbidden');
  await rejects(f.stop(f.member, first.run_id, ' '), 'invalid');
  await rejects(release(f.member), 'forbidden');
  await f.stop(f.member, first.run_id, '先停一下');
  assert.deepEqual([f.run(first.run_id).end_reason, f.task('T1').status], ['先停一下', 'paused']);
  assert.match((await rejects(write(gpt), 'forbidden')).message, /这一轮已经结束.*草稿还在/);
  await f.stop(f.member, first.run_id, '又点一次');
  assert.equal(f.run(first.run_id).end_reason, '先停一下');

  const second = await f.start(f.member, 'T1');
  const released = await f.gpt(f.member, second.run_id);
  await release(f.owner);
  assert.match((await rejects(write(released), 'forbidden')).message, /这一轮已经结束.*草稿还在/);
  assert.equal(f.run(second.run_id).end_reason, '负责人收回');
  assert.equal(liveClaim(f.ctx(), second.task_id), null);
  await release(f.owner);

  // 过期以后才来收回，记的仍是过期
  const third = await f.start(f.owner, 'T1');
  f.clock.now = at(20);
  await release(f.owner);
  assert.equal(f.run(third.run_id).end_reason, '占用过期');
  await rejects(send(f.owner, 'releaseTask', {project_id: f.projectId, step_id: '没有'}), 'not_found');
});

test('有没答的问题时停下，任务仍是“等你”；退回原因留着', async t => {
  const f = await setup(t);
  await f.authorize(f.member, ['T1']);
  f.db.prepare("UPDATE tasks SET status = 'returned', returned_reason = '缺数量' WHERE id = ?").run(f.task('T1').id);
  const {run_id, task_id} = await f.start(f.member, 'T1');
  assert.deepEqual([f.task('T1').status, f.task('T1').returned_reason], ['running', '缺数量']);
  const question = randomUUID();
  f.db.prepare("INSERT INTO questions (id, project_id, task_id, run_id, payload, created_at) VALUES (?, ?, ?, ?, '{}', ?)")
    .run(question, f.projectId, task_id, run_id, at(0).toISOString());
  await f.stop(f.member, run_id);
  assert.equal(f.task('T1').status, 'waiting');

  const next = await f.start(f.member, 'T1');
  f.db.prepare("INSERT INTO answer_versions VALUES (?, 1, '{}', ?, ?)").run(question, f.users.owner, at(0).toISOString());
  await f.stop(f.member, next.run_id);
  assert.equal(f.task('T1').status, 'paused');
});

test('复核的轮次占好几个任务：能取凭证，结束时全部放开，不改任务状态', async t => {
  const f = await setup(t);
  const tasks = ['T1', 'T2'].map(step => f.seed(step).task_id);
  const run_id = randomUUID();
  f.db.prepare(`INSERT INTO runs (id, project_id, point_id, kind, basis, user_id, started_at)
    VALUES (?, ?, 'P1', 'review', '[]', ?, ?)`).run(run_id, f.projectId, f.users.member, at(0).toISOString());
  for (const id of tasks) {
    f.db.prepare('INSERT INTO claims VALUES (?, ?, ?, ?)').run(id, run_id, f.users.member, at(15).toISOString());
  }
  await f.authorize(f.member, ['T1', 'T2']);
  await rejects(f.start(f.owner, 'T1'), 'busy');
  // 复核凭证认得出来，只是没有写草稿这个工具
  assert.match((await rejects(write(await f.gpt(f.member, run_id)), 'forbidden')).message, /没有给 GPT 这个工具/);
  f.clock.now = at(10);
  await send(f.member, 'renewRun', {run_id});
  assert.deepEqual(tasks.map(id => liveClaim(f.ctx(), id)!.expires_at), [at(25).toISOString(), at(25).toISOString()]);

  endRun(f.ctx(), run_id, '停');
  assert.equal(count(f.db, 'claims'), 0);
  assert.deepEqual([f.task('T1').status, f.task('T2').status], ['submitted', 'submitted']);
});

test('开工时记下依据：结论、整份成果和没隐藏的资料', async t => {
  const f = await setup(t, {typeId: '改造'});
  const shown = await f.material('甲.pdf', 'a');
  const hidden = await f.material('乙.pdf', 'b');
  await f.material('没授权.pdf', 'c');
  const {authorization_id} = await f.authorize(f.owner, ['T2', 'T3'], {material_ids: [shown, hidden], waived: ['T1x']});
  await send(f.owner, 'setMaterialHidden', {project_id: f.projectId, material_id: hidden, hidden: true});
  const payload = {narrative: '正文'};
  const first = f.seed('T1', payload);
  f.seed('T1x', conclusion('甲.0'));
  const material: Ref = {kind: 'material', id: shown, project_id: f.projectId, version: 1, digest: 'a'.repeat(64)};
  const {run_id} = await f.start(f.member, 'T2');
  const basis = [{kind: 'result', id: first.task_id, project_id: f.projectId, version: 1, digest: digest(payload)}, material];
  assert.deepEqual(JSON.parse(String(f.run(run_id).basis)), basis);
  assert.deepEqual(freezeBasis(f.ctx(), String(f.task('T2').id), authorization_id), basis);
  await f.stop(f.member, run_id);

  f.seed('T2', {narrative: '不影响', ...conclusion('甲.1')});
  const third = await f.start(f.member, 'T3');
  assert.deepEqual(JSON.parse(String(f.run(third.run_id).basis)),
    [{kind: 'conclusion', id: '甲.1', project_id: f.projectId, version: 1, digest: digest({summary: '第一稿'})}, material]);

  await send(f.owner, 'registerMaterial',
    {project_id: f.projectId, name: '甲.pdf', rel_path: '项目资料/甲.pdf', sha256: 'd'.repeat(64), size: 1});
  assert.deepEqual(currentRef(f.ctx(), material), {...material, version: 2, digest: 'd'.repeat(64)});
});

test('用到隔了几步的结论，也记进依据，也查它要不要重看', async t => {
  const f = await setup(t);
  const definition = JSON.parse(String(f.db.prepare('SELECT definition FROM projects').get()!.definition));
  definition.steps.find((step: {id: string}) => step.id === 'T5').inputs.conclusions.push({id: '甲.1', state: '已交回'});
  f.db.prepare('UPDATE projects SET definition = ?').run(JSON.stringify(definition));
  await f.authorize(f.member, ['T5']);
  const first = f.seed('T1');
  const basis = [currentRef(f.ctx(), {kind: 'result', id: first.task_id, project_id: f.projectId})!];
  f.seed('T2', conclusion('甲.1'), {basis});
  f.seed('T3', conclusion('甲.2'));
  f.confirm('T3', '甲.2');
  const {run_id} = await f.start(f.member, 'T5');
  assert.deepEqual(JSON.parse(String(f.run(run_id).basis)).map((ref: Ref) => ref.id), ['甲.2', '甲.1']);
  await f.stop(f.member, run_id);
  f.seed('T1', {narrative: '改了'});
  assert.deepEqual(missing(await rejects(f.start(f.member, 'T5'), 'blocked')),
    [{id: 'T3', reason: '需要重看'}, {id: '甲.1', reason: '需要重看'}]);
});

test('结论的状态：只看现在交回的这一版，撤回后重新发卡不算已确认', async t => {
  const f = await setup(t);
  const state = () => conclusionState(f.ctx(), f.projectId, '甲.1');
  assert.equal(state(), '没有');
  f.seed('T2', conclusion('甲.1'), {submit: false});
  assert.equal(state(), '没有');
  f.seed('T2', conclusion('甲.1'));
  assert.equal(state(), '已交回');
  for (const [status, expected] of [['open', '已交回'], ['confirmed', '已确认'], ['withdrawn', '已撤回确认'],
    ['open', '已撤回确认'], ['confirmed', '已确认']] as const) {
    f.confirm('T2', '甲.1', status);
    assert.equal(state(), expected);
  }
  f.seed('T2', conclusion('甲.1', '第二稿'));
  assert.equal(state(), '已交回');
  assert.equal(conclusionState(f.ctx(), f.projectId, '没有这条'), '没有');
});

test('过期的依据：按顺序只报一个原因；看过的不再报；隔一层报“上游要重看”', async t => {
  const f = await setup(t);
  const refTo = (id: string) => currentRef(f.ctx(), {kind: 'conclusion', id, project_id: f.projectId})!;
  f.seed('T2', conclusion('甲.1'));
  const ref = refTo('甲.1');
  const third = f.seed('T3', conclusion('甲.2'), {basis: [ref]});
  const fifth = f.seed('T5', {}, {basis: [refTo('甲.2')]});
  const reasons = () => [third, fifth].map(({task_id}) => staleRefs(f.ctx(), task_id).map(item => item.reason));
  assert.deepEqual(reasons(), [[], []]);

  f.seed('T2', conclusion('甲.1', '第二稿'));
  assert.deepEqual(reasons(), [['有新版'], ['上游要重看']]);
  assert.deepEqual(staleRefs(f.ctx(), third.task_id), [{ref, reason: '有新版', cited_at: []}]);
  f.db.prepare("INSERT INTO basis_acks VALUES (?, 1, 'conclusion:甲.1', ?, '看过', ?, ?)")
    .run(third.task_id, digest({summary: '第二稿'}), f.users.owner, at(0).toISOString());
  assert.deepEqual(reasons(), [[], []]);

  f.seed('T2', conclusion('甲.1', '第三稿'));
  assert.deepEqual(reasons(), [['有新版'], ['上游要重看']]);
  f.confirm('T2', '甲.1', 'withdrawn');
  assert.deepEqual(reasons(), [['已撤回确认'], ['上游要重看']]);
  f.db.prepare("UPDATE tasks SET submitted_version = NULL, status = 'returned', returned_reason = '要改' WHERE step_id = 'T2'").run();
  assert.deepEqual(reasons(), [['上游已退回'], ['上游要重看']]);
});
