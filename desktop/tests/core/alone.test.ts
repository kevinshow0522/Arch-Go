// 单独做一件事：不建项目，自己做自己的；软件算的结果存成一版一版
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import type {TestContext} from 'node:test';
import type {Client} from '../../src/core/service.ts';
import type {Json} from '../../src/core/errors.ts';
import {aloneModules, bench, call, fact, moduleVariant, places, rejects, resultOf, send} from '../helpers.ts';

type Fields = {[key: string]: Json};

const doubled = (n: number, source?: Json): any => ({
  title: `翻倍是 ${n * 2}`, narrative: '', facts: [], assumptions: [], questions: [], actions: [],
  data: {tables: {结果: {columns: ['原来', '翻倍'], rows: [{cells: {原来: n, 翻倍: n * 2}, ...source ? {source} : {}}]}}},
});

async function alone(t: TestContext) {
  const f = await bench(t, {modules: aloneModules});
  const start = async (name = '翻一倍', module_id = 'k-double', client: Client = f.owner): Promise<string> =>
    (await send(client, 'startAlone', {module_id, name})).project_id;
  return {
    ...f, start,
    put: async (project_id: string, name: string, sha: string) => {
      const {material_id, version} = await send(f.owner, 'registerMaterial',
        {project_id, name, rel_path: `项目资料/${name}`, sha256: sha.repeat(64), size: 1});
      return {material_id: String(material_id), version: Number(version)};
    },
    compute: (project_id: string, o: Fields = {}, client: Client = f.owner) => send(client, 'saveComputed', {
      project_id, step_id: 'D1', expected_version: 0, result: doubled(3), used: [], view: {n: 3},
      headline: '翻倍是 6', engine: {name: '翻一倍', version: '1', setup: {choices: []}}, ...o}),
  };
}

test('不建项目就能开始一件事；它不在项目列表里，在做过的里；新的在前', async t => {
  const f = await alone(t);
  const {project_id} = await send(f.owner, 'startAlone', {module_id: 'k-double', name: '第一件'});
  f.clock.now = f.at(1);
  const second = await f.start('第二件', 'k-minutes');
  assert.deepEqual((await call(f.owner, 'listProjects')).map((item: any) => item.project_id), [f.projectId]);
  const first = {project_id, module_id: 'k-double', name: '第一件', made_at: f.at(0).toISOString(), latest: null};
  assert.deepEqual(await call(f.owner, 'listAlone'),
    [{project_id: second, module_id: 'k-minutes', name: '第二件', made_at: f.at(1).toISOString(), latest: null}, first]);
  assert.deepEqual(await call(f.owner, 'listAlone', {module_id: 'k-double'}), [first]);
  const {members, definition} = await call(f.owner, 'getProject', {project_id});
  assert.deepEqual(members.map((item: any) => [item.user_id, item.role]), [[f.users.owner, '负责人']]);
  assert.equal(definition.gives, '每个数翻一倍是多少');

  f.clock.now = f.at(2);
  await f.compute(project_id);
  const again = await call(f.owner, 'listAlone');
  assert.deepEqual(again.map((item: any) => item.name), ['第一件', '第二件'], '刚又做过的排前面');
  assert.deepEqual(again[0].latest, {version: 1, made_at: f.at(2).toISOString(), title: '翻倍是 6'});

  await send(f.owner, 'renameAlone', {project_id, name: ' 改过的 '});
  assert.equal((await call(f.owner, 'listAlone'))[0].name, '改过的');
  await rejects(send(f.owner, 'renameAlone', {project_id, name: ' '}), 'invalid');
  await rejects(send(f.owner, 'renameAlone', {project_id: f.projectId, name: '甲'}), 'invalid');
  assert.equal((await call(f.owner, 'getProject', {project_id: f.projectId})).name, '测试项目');
});

test('流程模块、没写 alone 的模块，不能单独做；gpt 的步骤不能用 saveComputed，本机的步骤不能开工', async t => {
  const f = await alone(t);
  for (const module_id of ['k-test', 'k-shelf']) await rejects(send(f.owner, 'startAlone', {module_id, name: '甲'}), 'invalid');
  await rejects(send(f.owner, 'startAlone', {module_id: '没有', name: '甲'}), 'not_found');
  assert.equal(f.count('projects'), 1);

  const minutes = await f.start('记', 'k-minutes');
  assert.match((await rejects(f.compute(minutes, {step_id: 'M1'}), 'invalid')).message, /不是软件自己算的/);
  await rejects(f.compute(f.projectId, {step_id: 'T1', result: resultOf('T1')}), 'invalid');
  await rejects(f.compute(minutes), 'not_found');

  const project_id = await f.start();
  await send(f.owner, 'authorizeWork', {project_id, step_ids: ['D1'], material_ids: [], waived: []});
  assert.match((await rejects(send(f.owner, 'startRun', {project_id, step_id: 'D1'}), 'invalid')).message, /软件自己算/);
  assert.equal(f.count('runs'), 0);
});

test('别人单独做的看不到，也改不了', async t => {
  const f = await alone(t);
  const project_id = await f.start();
  await f.compute(project_id);
  assert.deepEqual(await call(f.member, 'listAlone'), []);
  const only = {project_id, step_id: 'D1'};
  for (const [method, input] of [['getProject', {project_id}], ['listMaterials', {project_id}], ['readSetup', {project_id}],
    ['readResult', only], ['readComputed', {...only, version: 1}]] as [string, Fields][]) {
    await rejects(call(f.member, method, input), 'not_found');
  }
  await rejects(send(f.member, 'renameAlone', {project_id, name: '抢过来'}), 'not_found');
  await rejects(send(f.member, 'saveSetup', {project_id, slots: {}, answers: {}}), 'not_found');
  await rejects(f.compute(project_id, {expected_version: 1}, f.member), 'not_found');
  assert.equal((await call(f.owner, 'listAlone'))[0].name, '翻一倍');
});

test('同一件事做第二遍：存成第 2 版，第 1 版照样能看，设置也还是当时的', async t => {
  const f = await alone(t);
  const project_id = await f.start();
  const old = await f.put(project_id, '数.txt', 'a');
  const source = {material_id: old.material_id, page: null, grade: 'A'};
  const setup = (times: number) => ({slots: {数: [old]}, answers: {倍数: times}});
  assert.deepEqual(await f.compute(project_id, {result: doubled(3, source), used: [old],
    engine: {name: '翻一倍', version: '1', setup: setup(2)}}), {version: 1});
  const renewed = await f.put(project_id, '数.txt', 'b');
  assert.equal(renewed.version, 2);
  const before = await call(f.owner, 'readResult', {project_id, step_id: 'D1'});
  assert.deepEqual(before.stale.map((item: any) => [item.name, item.version, item.current_version, item.reason]), [['数.txt', 1, 2, '有新版']]);

  // 两边同时算：后存的那边要先看过新的一版
  await rejects(f.compute(project_id), 'changed');
  await f.compute(project_id, {expected_version: 1, result: doubled(5, source), used: [renewed], view: {n: 5}, headline: '翻倍是 10，比上次多 4',
    engine: {name: '翻一倍', version: '2', setup: setup(3)}});
  const read = (version: number) => call(f.owner, 'readComputed', {project_id, step_id: 'D1', version});
  assert.deepEqual(await read(1), {engine: {name: '翻一倍', version: '1'}, setup: setup(2), headline: '翻倍是 6', view: {n: 3}});
  assert.deepEqual(await read(2), {engine: {name: '翻一倍', version: '2'}, setup: setup(3), headline: '翻倍是 10，比上次多 4', view: {n: 5}});
  const [first, latest] = [await call(f.owner, 'readResult', {project_id, step_id: 'D1', version: 1}), await call(f.owner, 'readResult', {project_id, step_id: 'D1'})];
  assert.deepEqual([first.result.title, latest.result.title, latest.version, latest.submitted_version, latest.stale], ['翻倍是 6', '翻倍是 10', 2, 2, []]);
  assert.deepEqual(latest.basis.map((item: any) => [item.name, item.version]), [['数.txt', 2]]);
  await rejects(read(3), 'not_found');
});

test('放进去的都算依据，引用没引用都一样；别的事里的、没有的那一版，不收', async t => {
  const f = await alone(t);
  const project_id = await f.start();
  const [used, aside] = [await f.put(project_id, '数.txt', 'a'), await f.put(project_id, '说明.txt', 'b')];
  const elsewhere = await f.put(await f.start('另一件'), '别处.txt', 'c');
  for (const wrong of [elsewhere, {...used, version: 2}, {...used, material_id: '没有'}]) {
    await rejects(f.compute(project_id, {used: [used, wrong]}), 'not_found');
  }
  // 成果里写的来源，只能是放进去的
  const source = {material_id: aside.material_id, page: null, grade: 'A'};
  assert.deepEqual(places(await rejects(f.compute(project_id, {used: [used], result: doubled(3, source)}), 'invalid')), ['data.tables.结果.rows[0].source']);
  await f.compute(project_id, {used: [used, aside, used]});
  const {basis} = await call(f.owner, 'readResult', {project_id, step_id: 'D1'});
  assert.deepEqual(basis.map((item: any) => item.name), ['数.txt', '说明.txt'], '同一份放在两处，只记一次');
});

test('结果记着哪个算法的哪一版；记录里写“软件算出第 1 版”', async t => {
  const f = await alone(t);
  const project_id = await f.start();
  await f.compute(project_id);
  const step = {project_id, step_id: 'D1'};
  assert.deepEqual(JSON.parse(String(f.db.prepare('SELECT computed_by FROM result_versions').get()!.computed_by)),
    {name: '翻一倍', version: '1', setup: {choices: []}});
  assert.deepEqual((await call(f.owner, 'readResult', step)).computed_by, {name: '翻一倍', version: '1'});
  assert.deepEqual(await call(f.owner, 'getStepHistory', step),
    [{at: f.at(0).toISOString(), by_name: '赵甲', kind: '软件计算', text: '软件算出第 1 版', version: 1}]);
  assert.deepEqual((await call(f.owner, 'getProgress', {project_id})).steps.map((item: any) => [item.state, item.version]), [['做完了', 1]]);

  await f.deliver('T1');
  assert.equal((await call(f.owner, 'readResult', {project_id: f.projectId, step_id: 'T1'})).computed_by, null, '人写的是空的');
  await rejects(call(f.owner, 'readComputed', {project_id: f.projectId, step_id: 'T1', version: 1}), 'not_found');
});

test('算出来的不标可信度，更不能有 ✔；缺了必有的表、图太大，都不存', async t => {
  const f = await alone(t);
  const project_id = await f.start();
  const change = (edit: (result: any) => void) => {
    const result = doubled(3);
    edit(result);
    return f.compute(project_id, {result});
  };
  const row = 'data.tables.结果.rows[0]';
  assert.deepEqual(places(await rejects(change(r => { r.data.tables.结果.rows[0].mark = '●'; }), 'invalid')), [`${row}.mark`]);
  assert.deepEqual(places(await rejects(change(r => { r.data.tables.结果.rows[0].cells.原来 = '3 ✓'; }), 'invalid')), [`${row}.cells.原来`]);
  const used = await f.put(project_id, '数.txt', 'a');
  assert.deepEqual(places(await rejects(f.compute(project_id, {used: [used],
    result: {...doubled(3), facts: [fact({material_id: used.material_id, page: null, grade: 'A'})]}}), 'invalid')), ['facts[0].mark']);
  assert.deepEqual(places(await rejects(change(r => { delete r.data; }), 'invalid')), ['data.tables.结果']);
  const view = (size: number) => ['字'.repeat(size)];
  assert.match((await rejects(f.compute(project_id, {view: view(1_400_000)}), 'invalid')).message, /太多/);
  await rejects(send(f.owner, 'saveComputed', {project_id, step_id: 'D1', expected_version: 0, result: doubled(3), used: [], headline: '翻倍是 6',
    engine: {name: '翻一倍', version: '1', setup: null}}), 'invalid');
  assert.equal(f.count('result_versions') + f.count('computed_views'), 0);
  await f.compute(project_id, {view: view(1_390_000)});
  await f.compute(project_id, {expected_version: 1, view: null});
  assert.equal((await call(f.owner, 'readComputed', {project_id, step_id: 'D1', version: 2})).view, null);
});

test('项目里由软件算的步骤也这样存：上游交回了才能存，上游改了提示重看', async t => {
  const modules = moduleVariant(t, (step, d) => {
    const check = step('T2');
    Object.assign(check, {engine: '本机', concludes: []});
    delete check.method;
    step('T3').inputs = {tables: ['清单']};
    d.confirm_points.shift();
    d.types = [];
  });
  const f = await bench(t, {modules});
  const save = (expected_version: number, client = f.member) => send(client, 'saveComputed', {project_id: f.projectId, step_id: 'T2', expected_version,
    result: resultOf('T4'), used: [], headline: '对上了', view: null, engine: {name: '核对', version: '1', setup: null}});
  assert.deepEqual((await rejects(save(0), 'blocked')).details, {missing: [{id: 'T1', reason: '还没交回'}]});
  await f.deliver('T1');
  await save(0);
  assert.equal((await f.step('T2')).state, '做完了');
  await f.deliver('T1', {title: '改过'});
  assert.equal((await f.step('T2')).state, '需要重看');
  await save(1);
  assert.equal((await f.step('T2')).state, '做完了');
  await rejects(save(2, f.reader), 'forbidden');
});

test('放了什么、答了什么，没算以前也记着；换成新的就盖掉旧的', async t => {
  const f = await alone(t);
  const project_id = await f.start();
  assert.deepEqual(await call(f.owner, 'readSetup', {project_id}), {slots: {}, answers: {}});
  const slots = {数: [{material_id: '甲', version: 1}]};
  const first = {slots, answers: {倍数: [{value: '2', slots: {}}, {value: '3', slots}], ' 图层 ': [{value: ' 墙 ', slots}], 对照: []}}; // 空格照样
  await send(f.owner, 'saveSetup', {project_id, ...first});
  const reopened = f.connect(f.open(), 'owner');
  assert.deepEqual(await call(reopened, 'readSetup', {project_id}), first);
  await send(f.owner, 'saveSetup', {project_id, slots: {}, answers: {}});
  assert.deepEqual(await call(f.owner, 'readSetup', {project_id}), {slots: {}, answers: {}});
  await rejects(send(f.owner, 'saveSetup', {project_id, slots: {}, answers: {倍数: '3'}}), 'invalid'); // 没写是对着哪几份文件答的
  await rejects(send(f.owner, 'saveSetup', {project_id: f.projectId, slots: {}, answers: {}}), 'invalid');
  await rejects(call(f.owner, 'readSetup', {project_id: f.projectId}), 'invalid');
  assert.equal(f.count('alone_setups'), 1);
});

test('资料库一人一个，没有就建；项目列表和做过的里都没有它，找全部的时候有', async t => {
  const f = await alone(t);
  await rejects(send(f.owner, 'ensureLibrary', {module_id: 'k-double'}), 'invalid');
  await rejects(send(f.owner, 'ensureLibrary', {module_id: 'k-test'}), 'invalid');
  const made = await send(f.owner, 'ensureLibrary', {module_id: 'k-shelf'});
  assert.deepEqual(await send(f.owner, 'ensureLibrary', {module_id: 'k-shelf'}), made);
  const other = await send(f.member, 'ensureLibrary', {module_id: 'k-shelf'});
  assert.notEqual(other.project_id, made.project_id);
  const thing = await f.start('一件');
  assert.deepEqual((await call(f.owner, 'listProjects')).map((item: any) => item.project_id), [f.projectId]);
  assert.deepEqual((await call(f.owner, 'listAlone')).map((item: any) => item.project_id), [thing]);
  assert.deepEqual(await call(f.owner, 'listAllProjects'), [
    {project_id: f.projectId, name: '测试项目', module_id: 'k-test', use: '项目', role: '负责人'},
    {project_id: made.project_id, name: '书架', module_id: 'k-shelf', use: '资料库', role: '负责人'},
    {project_id: thing, name: '一件', module_id: 'k-double', use: '单独做', role: '负责人'},
  ]);
  await rejects(call(f.member, 'getProject', {project_id: made.project_id}), 'not_found');
  await rejects(send(f.owner, 'renameAlone', {project_id: made.project_id, name: '甲'}), 'invalid');
  await f.put(made.project_id, '规范.pdf', 'a');
  assert.equal((await call(f.owner, 'listMaterials', {project_id: made.project_id})).length, 1);
});

test('单独做的事和资料库现在只有自己能看，加不了人，也移不掉自己；项目照旧', async t => {
  const f = await alone(t);
  const thing = await f.start();
  const {project_id: library} = await send(f.owner, 'ensureLibrary', {module_id: 'k-shelf'});
  for (const [project_id, message] of [[thing, '单独做的事现在只有自己能看，不能加人。'], [library, '资料库现在只有自己能看，不能加人。']] as const) {
    for (const change of [{user_id: f.users.member, role: '负责人'}, {user_id: f.users.reader, role: '只读'}, {user_id: f.users.owner, role: null}]) {
      assert.equal((await rejects(send(f.owner, 'setMember', {project_id, ...change}), 'invalid')).message, message);
    }
    await rejects(send(f.member, 'setMember', {project_id, user_id: f.users.member, role: '成员'}), 'not_found');
    await rejects(call(f.member, 'getProject', {project_id}), 'not_found');
  }
  await send(f.owner, 'setMember', {project_id: f.projectId, user_id: f.users.outsider, role: '成员'});
});

test('编号可以先定好再开始：文件夹要先建好', async t => {
  const f = await alone(t);
  const project_id = randomUUID();
  assert.deepEqual(await send(f.owner, 'startAlone', {project_id, module_id: 'k-double', name: '甲'}), {project_id});
  assert.equal((await call(f.owner, 'listAlone'))[0].project_id, project_id);
  await rejects(send(f.owner, 'startAlone', {project_id: '随便', module_id: 'k-double', name: '甲'}), 'invalid');
});
