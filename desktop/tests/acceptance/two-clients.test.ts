import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {pathToFileURL} from 'node:url';
import {bench, call, fact, rejects, resultOf, send} from '../helpers.ts';

// 两个服务开同一个库：赵甲（负责人）在这边，钱乙（成员）在那边，像两台电脑
async function twoSides(t: TestContext) {
  const f = await bench(t);
  const there = f.open();
  return {...f, there, partner: f.connect(there, 'member'), project_id: f.projectId};
}

for (const first of ['owner', 'partner'] as const) {
  test(`两边抢同一个包，只有一个成功；放开后另一边能接手（先${first === 'owner' ? '负责人' : '成员'}）`, async t => {
    const f = await twoSides(t);
    const {project_id} = f;
    await f.authorize('T1');
    const [winner, loser] = first === 'owner' ? [f.owner, f.partner] : [f.partner, f.owner];
    const start = {project_id, step_id: 'T1'};
    const [won, lost] = await Promise.allSettled([send(winner, 'startRun', start), send(loser, 'startRun', start)]);
    assert.ok(won.status === 'fulfilled' && lost.status === 'rejected');
    const error = await rejects(Promise.reject(lost.reason), 'busy');
    assert.equal((error.details as {name: string}).name, first === 'owner' ? '赵甲' : '钱乙');
    assert.equal(f.count('runs'), 1);

    await send(winner, 'stopRun', {run_id: won.value.run_id, reason: '停'});
    await send(loser, 'startRun', start);
  });
}

test('两边同时做不同的包，交错保存 20 次，都成功', async t => {
  const f = await twoSides(t);
  await f.deliver('T1');
  const here = await f.round('T1'); // 上游正在重做，不影响下一步接着用已经交回的那一版
  const there = await f.round('T2', {client: f.partner, service: f.there});
  for (let i = 1; i <= 20; i++) {
    const [a, b] = await Promise.all([here.draft(resultOf('T1', {title: `清单 ${i}`})), there.draft(resultOf('T2', {summary: `判断 ${i}`}))]);
    assert.deepEqual([a.version, b.version], [i + 1, i]);
  }
  await there.submit();
  await here.stop();
  assert.equal((await call(f.partner, 'readResult', {project_id: f.project_id, step_id: 'T2'})).result.conclusions['甲.1'].summary, '判断 20');
  assert.equal(f.count('result_versions'), 41);
});

test('一边改了资料，另一边引用它的保存被拒；没引用的照常', async t => {
  const f = await twoSides(t);
  const material_id = await f.material('规划条件.pdf', 'a');
  await f.deliver('T1');
  const here = await f.round('T1', {material_ids: [material_id]});
  const there = await f.round('T2', {client: f.partner, service: f.there, material_ids: [material_id]});
  const cites = resultOf('T2', {facts: [fact({material_id, page: 3, grade: 'A'})]});
  await there.draft(cites);
  await f.material('规划条件.pdf', 'b');
  const error = await rejects(there.draft(cites), 'changed');
  assert.deepEqual((error.details as {changes: any[]}).changes.map(item => [item.name, item.version, item.change]), [['规划条件.pdf', 2, '有新版']]);
  await here.draft(resultOf('T1'));
  await there.card();
  assert.deepEqual(await there.draft(cites), {version: 2}, '重新读过工作卡就能存');
});

test('同一请求从两边各发一次，只生效一次', async t => {
  const f = await twoSides(t);
  const sameUser = f.connect(f.there, 'owner');
  const request = {request_id: randomUUID(), project_id: f.project_id, step_id: 'T1', expected_version: 0,
    result: resultOf('T1'), origin: 'user'};
  const [a, b] = await Promise.all([call(f.owner, 'saveUserResult', request), call(sameUser, 'saveUserResult', request)]);
  assert.deepEqual([a, b], [{version: 1}, {version: 1}]);
  assert.equal(f.count('result_versions'), 1);
  // 别人碰巧用了同一个编号，不会拿到第一个人的结果
  await rejects(call(f.partner, 'saveUserResult', request), 'request_conflict');
});

for (const first of ['确认', '退回'] as const) {
  test(`两个负责人各在一边点同一张卡，一个确认一个退回：先到的生效（先${first}）`, async t => {
    const f = await twoSides(t);
    await send(f.owner, 'setMember', {project_id: f.project_id, user_id: f.users.member, role: '负责人'});
    await f.deliver('T1');
    await f.deliver('T2');
    const confirmation_id = await f.request('P1', f.partner);
    const confirm = () => f.confirm(confirmation_id);
    const giveBack = () => send(f.partner, 'returnConfirmation', {confirmation_id, reason: '数量不对', step_ids: ['T2']});
    const [won, lost] = await Promise.allSettled(first === '确认' ? [confirm(), giveBack()] : [giveBack(), confirm()]);
    assert.ok(won.status === 'fulfilled' && lost.status === 'rejected');
    const error = await rejects(Promise.reject(lost.reason), 'blocked');
    assert.match(error.message, /已经处理过/);
    for (const client of [f.owner, f.partner]) {
      assert.equal((await f.showCard(confirmation_id, client)).status, first === '确认' ? 'confirmed' : 'returned');
    }
    assert.equal((await f.step('T2')).state, first === '确认' ? '做完了' : '已退回');
    assert.equal(f.count('mainline_versions'), first === '确认' ? 1 : 0);
  });
}

test('一边点确认，另一边改了卡片依据的资料：先改的，确认不生效；先确认的，提示要重看', async t => {
  const f = await twoSides(t);
  const material_id = await f.material('规划条件.pdf', 'a');
  await f.deliver('T1');
  await f.deliver('T2', {facts: [fact({material_id, page: 3, grade: 'A'})]});
  const change = (sha: string) => send(f.partner, 'registerMaterial',
    {project_id: f.project_id, name: '规划条件.pdf', rel_path: '项目资料/规划条件.pdf', sha256: sha.repeat(64), size: 1});

  const first = await f.request('P1');
  await change('b');
  await rejects(f.confirm(first), 'changed');
  assert.deepEqual([(await f.showCard(first)).status, f.count('mainline_versions')], ['outdated', 0]);

  await f.acknowledge('T2');
  const second = await f.request('P1');
  await f.confirm(second);
  await change('c');
  assert.equal((await f.showCard(second)).status, 'confirmed');
  const step = await f.step('T2');
  assert.deepEqual([step.state, step.stale[0].id, step.stale[0].reason], ['需要重看', material_id, '有新版']);
});

// 上面在一个程序里，两边的操作其实是一个接一个；这里用两个程序，真的抢着写
test('两个程序同时保存不同的包，各 20 次，都成功', async t => {
  const f = await twoSides(t);
  await f.deliver('T1');
  const url = (file: string) => pathToFileURL(path.join(import.meta.dirname, file)).href;
  const code = `
    const [service, helpers, dbPath, project_id, user, step_id, version, start] = process.argv.slice(1);
    const {openService} = await import(service);
    const {resultOf, send, testModules} = await import(helpers);
    const opened = openService({dbPath, modules: testModules});
    const client = opened.connect(opened.issueUserCredential(user));
    while (Date.now() < Number(start)) {}
    for (let i = 0; i < 20; i++) {
      await send(client, 'saveUserResult', {project_id, step_id, expected_version: Number(version) + i,
        result: resultOf(step_id, {title: '第 ' + i + ' 次'}), origin: 'user'});
    }
    opened.close();`;
  const start = String(Date.now() + 1500);
  const failures = await Promise.all([[f.users.owner, 'T1', '1'], [f.users.member, 'T2', '0']].map(args => new Promise<string>(resolve => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code,
      url('../../src/core/service.ts'), url('../helpers.ts'), f.dbPath, f.project_id, ...args, start]);
    let output = '';
    child.stderr.on('data', data => output += data);
    child.on('close', status => resolve(status === 0 ? '' : output || `退出码 ${status}`));
  })));
  assert.deepEqual(failures, ['', '']);
  assert.deepEqual([(await f.step('T1')).version, (await f.step('T2')).version], [21, 20]);
});
