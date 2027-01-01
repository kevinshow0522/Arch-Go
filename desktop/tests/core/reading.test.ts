import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {bench, call, fact, moduleVariant, rejects, resultOf, send} from '../helpers.ts';
import type {Bench} from '../helpers.ts';
import type {ApiError, Json} from '../../src/core/errors.ts';
import type {ReadOutcome} from '../../src/core/methods/reading.ts';
import type {Client, Connection} from '../../src/core/service.ts';

// 和应用一样：先问能不能读，内容给了 GPT 再登记
async function deliver(gpt: Client, tool: 'search_materials' | 'read_pages' | 'view_page', input: {[key: string]: Json}): Promise<any> {
  const granted = await call(gpt, `gpt.${tool}`, input);
  // 用户凭证没有这一项，前一句就已经被拒绝了
  await (gpt as Connection).recordRead({tool, ...input, ...granted.version ? {version: granted.version} : {}, failure: null} as ReadOutcome);
  return granted;
}
const search = (gpt: Client, query: string, material_ids?: string[]) => deliver(gpt, 'search_materials', {query, ...material_ids ? {material_ids} : {}});
const read = (gpt: Client, material_id: string, from: number, to: number) => deliver(gpt, 'read_pages', {material_id, from, to});
const view = (gpt: Client, material_id: string, page: number, version?: number) =>
  deliver(gpt, 'view_page', {material_id, page, ...version ? {version} : {}});
const cite = (material_id: string, page: number | null) => fact({material_id, page, grade: 'A'});
const problems = (error: ApiError) => (error.details as any).problems;
const later = (f: Bench) => { f.clock.now = new Date(f.clock.now.getTime() + 60_000); };
const log = (f: Bench) => f.db.prepare('SELECT * FROM read_log ORDER BY rowid').all();
const list = (f: Bench) => call(f.reader, 'listMaterials', {project_id: f.projectId});
const readings = async (f: Bench, step_id = 'T1') =>
  (await call(f.reader, 'getStepHistory', {project_id: f.projectId, step_id}))
    .filter((item: any) => item.kind === '读资料').map((item: any) => item.text);

// 一份 8 页的规划条件，和正在做 T1 的一轮
async function stage(t: TestContext) {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.pages(paper, 8);
  const round = await f.round('T1', {material_ids: [paper], client: f.member});
  return {f, paper, round, gpt: round.gpt};
}

test('登记页数：资料列表的每一版都看得到，再登记以后一次为准', async t => {
  const f = await bench(t);
  const id = await f.material('规划条件.pdf', 'a');
  const pages = async () => (await list(f))[0].versions.map((item: any) => item.pages);
  assert.deepEqual(await pages(), [null]);
  await f.pages(id, 3, {state: '扫描件'});
  await f.material('规划条件.pdf', 'b');
  assert.deepEqual(await pages(), [{state: '扫描件', unit: '页', count: 3}, null]);
  await f.pages(id, 8);
  await f.pages(id, null, {version: 2, state: '读不了', unit: null});
  assert.deepEqual(await pages(), [{state: '已读', unit: '页', count: 8}, {state: '读不了', unit: null, count: null}]);
});

test('登记页数：成员才能做；状态、单位和页数要对得上；只认这个项目里有的那一版', async t => {
  const f = await bench(t);
  const id = await f.material('规划条件.pdf', 'a');
  const set = (client: Client, over: {[key: string]: Json} = {}) => send(client, 'setMaterialPages',
    {project_id: f.projectId, material_id: id, version: 1, state: '已读', unit: '页', count: 8, ...over});
  await rejects(set(f.reader), 'forbidden');
  await rejects(set(f.outsider), 'not_found');
  const wrong: {[key: string]: Json}[] = [{unit: null}, {count: null}, {unit: null, count: null}, {count: -1}, {count: 1.5}, {unit: '章'}, {state: '在读'},
    {state: '扫描件', count: 0}, {state: '未读'}, {state: '读不了', unit: null, count: 0}, {state: '未读', count: null}];
  for (const over of wrong) await rejects(set(f.member, over), 'invalid');
  const missing = await rejects(set(f.member, {version: 2}), 'not_found');
  const other = await send(f.owner, 'createProject', {name: '另一个', module_id: 'k-test', type_id: null});
  const foreign = await rejects(set(f.owner, {project_id: other.project_id}), 'not_found');
  assert.equal(foreign.message, missing.message);
  assert.equal(f.count('material_pages'), 0);
  await set(f.member, {count: 0}); // 空的文件
  await set(f.member, {state: '未读', unit: null, count: null});
});

test('只能读这一轮获准的资料；隐藏的、别的项目的、没授权的都是 not_found，三种报错一样', async t => {
  const f = await bench(t);
  const good = await f.material('规划条件.pdf', 'a');
  const hidden = await f.material('报价.xlsx', 'b');
  const outside = await f.material('没授权.pdf', 'c');
  const other = await send(f.owner, 'createProject', {name: '另一个', module_id: 'k-test', type_id: null});
  const {material_id: foreign} = await send(f.owner, 'registerMaterial',
    {project_id: other.project_id, name: '别处.pdf', rel_path: '项目资料/别处.pdf', sha256: 'd'.repeat(64), size: 1});
  for (const id of [good, hidden, outside]) await f.pages(id, 8);
  const {gpt} = await f.round('T1', {material_ids: [good, hidden]});
  await f.hide(hidden);
  await f.material('没授权.pdf', 'e'); // 有新版的，也不能因此换个说法

  assert.deepEqual(await search(gpt, '停车', [good]), {scope: [{material_id: good, name: '规划条件.pdf', version: 1}]});
  assert.deepEqual(await read(gpt, good, 2, 3), {material_id: good, name: '规划条件.pdf', version: 1, from: 2, to: 3});
  assert.deepEqual(await view(gpt, good, 8), {material_id: good, name: '规划条件.pdf', version: 1, page: 8});
  const before = log(f);
  const answers = new Set<string>();
  for (const id of [hidden, foreign, outside, randomUUID()]) {
    for (const attempt of [read(gpt, id, 1, 1), read(gpt, id, 50, 50), view(gpt, id, 1), search(gpt, '停车', [id]), search(gpt, '停车', [good, id])]) {
      const {code, message, details} = await rejects(attempt, 'not_found');
      answers.add(JSON.stringify([code, message, details]));
    }
  }
  assert.equal(answers.size, 1);
  assert.deepEqual(log(f), before, '被拒的不记');
});

test('搜索范围里没有隐藏的资料，和 list_materials 一样', async t => {
  const f = await bench(t);
  const [one, two, hidden] = [await f.material('甲.pdf', 'a'), await f.material('乙.docx', 'b'), await f.material('丙.pdf', 'c')];
  await f.pages(two, null, {state: '读不了', unit: null}); // 搜不了的也在范围里，好说明它没搜到
  const {gpt} = await f.round('T1', {material_ids: [one, two, hidden]});
  await f.hide(hidden);
  const {scope} = await search(gpt, '停车');
  assert.deepEqual(scope, [{material_id: one, name: '甲.pdf', version: 1}, {material_id: two, name: '乙.docx', version: 1}]);
  assert.deepEqual(await call(gpt, 'gpt.list_materials'), scope);
  assert.deepEqual((await search(gpt, '停车', [two, two])).scope, [scope[1]]);
  await rejects(search(gpt, '停车', []), 'invalid');
  await rejects(search(gpt, '  '), 'invalid');
  assert.deepEqual(problems(await rejects(search(gpt, '✔'), 'invalid')), [{at: 'query', reason: '只有人能标 ✔'}]);
});

test('读到第 9 页，但资料只有 8 页：拒绝，并说有 8 页；一次最多 10 页', async t => {
  const {f, paper, gpt} = await stage(t);
  for (const attempt of [read(gpt, paper, 8, 9), view(gpt, paper, 9)]) {
    const error = await rejects(attempt, 'invalid');
    assert.equal(error.message, '这份资料第 1 版只有 8 页。');
    assert.deepEqual(error.details, {name: '规划条件.pdf', version: 1, unit: '页', count: 8, other_versions: []});
  }
  await f.pages(paper, 3, {unit: '工作表'});
  assert.match((await rejects(view(gpt, paper, 4), 'invalid')).message, /只有 3 张工作表/);
  await f.pages(paper, 30);
  assert.match((await rejects(read(gpt, paper, 1, 11), 'invalid')).message, /最多读 10 页/);
  await rejects(read(gpt, paper, 3, 2), 'invalid');
  await rejects(read(gpt, paper, 0, 2), 'invalid');
  assert.deepEqual(log(f), []);
  await read(gpt, paper, 21, 30);
});

test('没读出内容的资料不能看，说明是什么状态', async t => {
  const {f, paper, gpt} = await stage(t);
  for (const state of ['未读', '读不了']) {
    await f.pages(paper, null, {state, unit: null});
    for (const attempt of [read(gpt, paper, 1, 1), view(gpt, paper, 1)]) {
      const error = await rejects(attempt, 'blocked');
      assert.ok(error.message.includes(`“${state}”`), error.message);
      assert.deepEqual(error.details, {name: '规划条件.pdf', version: 1, state, other_versions: []});
    }
  }
  const fresh = await f.material('新来的.pdf', 'b');
  await f.authorize('T1', {material_ids: [fresh]});
  await call(gpt, 'gpt.get_work_card');
  const error = await rejects(read(gpt, fresh, 1, 1), 'blocked');
  assert.match(error.message, /还没有读完/);
  assert.deepEqual(error.details, {name: '新来的.pdf', version: 1, state: null, other_versions: []});
  assert.deepEqual(log(f), []);
});

test('做到一半资料有了新版：先重新读工作卡，再读到新版；和 list_materials 对得上', async t => {
  const {f, paper, gpt} = await stage(t);
  const other = await f.material('说明.docx', 'b');
  await f.material('规划条件.pdf', 'c');
  await f.pages(paper, 5, {version: 2});
  const scope = [{material_id: paper, name: '规划条件.pdf', version: 2}];
  assert.deepEqual(await call(gpt, 'gpt.list_materials'), scope);
  const changes = [{kind: 'material', id: paper, name: '规划条件.pdf', version: 2, change: '有新版'}];
  for (const attempt of [read(gpt, paper, 1, 1), view(gpt, paper, 8), search(gpt, '停车'), search(gpt, '停车', [paper])]) {
    const error = await rejects(attempt, 'changed');
    assert.match(error.message, /重新读工作卡/);
    assert.deepEqual(error.details, {changes});
  }
  await call(gpt, 'gpt.get_work_card');
  assert.equal((await read(gpt, paper, 1, 5)).version, 2);
  assert.deepEqual((await search(gpt, '停车')).scope, scope);

  // 换了授权，新加的也要先读工作卡；没变的那份照常能读
  await f.authorize('T1', {material_ids: [paper, other]});
  assert.deepEqual((await rejects(search(gpt, '停车'), 'changed')).details,
    {changes: [{kind: 'material', id: other, name: '说明.docx', version: 1, change: '新增'}]});
  await read(gpt, paper, 1, 1);
  await call(gpt, 'gpt.get_work_card');
  assert.equal((await search(gpt, '停车')).scope.length, 2);
  // 又取消授权的，马上就不能读
  await f.authorize('T1', {material_ids: [other]});
  await rejects(read(gpt, paper, 1, 1), 'not_found');
  assert.deepEqual((await search(gpt, '停车')).scope.map((item: any) => item.material_id), [other]);
});

test('改回旧内容也是新的一版：读之前一样要重新读工作卡', async t => {
  const {f, paper, gpt} = await stage(t);
  await f.material('规划条件.pdf', 'b');
  await f.material('规划条件.pdf', 'a');
  await f.pages(paper, 8, {version: 3});
  await rejects(read(gpt, paper, 1, 1), 'changed');
  await call(gpt, 'gpt.get_work_card');
  assert.equal((await read(gpt, paper, 1, 1)).version, 3);
});

test('草稿引用第 9 页、资料只有 8 页：存不进去，指出是哪一条', async t => {
  const {f, paper, round} = await stage(t);
  const error = await rejects(round.draft(resultOf('T1', {facts: [cite(paper, 9)]})), 'invalid');
  assert.deepEqual(error.details, {problems: [{at: 'facts[0]', reason: '「规划条件.pdf」只有 8 页'}]});

  const result = resultOf('T1', {facts: [cite(paper, 8), cite(paper, null), cite(paper, 4)]});
  result.data.tables.清单.rows.push({cells: {名称: '椅子', 数量: 4}, source: {material_id: paper, page: 5, grade: 'B'}});
  const found = async (count: number, unit: string) => {
    await f.pages(paper, count, {unit});
    return problems(await rejects(round.draft(result), 'invalid'));
  };
  assert.deepEqual(await found(3, '工作表'), ['facts[0]', 'facts[2]', 'data.tables.清单.rows[1]']
    .map(at => ({at, reason: '「规划条件.pdf」只有 3 张工作表'})));
  assert.deepEqual(await found(4, '张'), ['facts[0]', 'data.tables.清单.rows[1]'].map(at => ({at, reason: '「规划条件.pdf」只有 4 张'})));
  assert.deepEqual(await found(7, '段'), [{at: 'facts[0]', reason: '「规划条件.pdf」只有 7 段'}]);
  assert.equal((await found(0, '段'))[0].reason, '「规划条件.pdf」里没有可以看的内容');
  await f.pages(paper, 8);
  await round.draft(result);
  // 存好以后才登记出真实页数，交回时照样拦
  await f.pages(paper, 7);
  assert.deepEqual(problems(await rejects(round.submit(), 'invalid')), [{at: 'facts[0]', reason: '「规划条件.pdf」只有 7 页'}]);
});

test('页数还没登记：能存草稿，不因此拒绝；读不了的不知道页数，也不拦', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  const round = await f.round('T1', {material_ids: [paper]});
  await round.draft(resultOf('T1', {facts: [cite(paper, 900)]}));
  await f.pages(paper, null, {state: '读不了', unit: null});
  await round.draft(resultOf('T1', {facts: [cite(paper, 900)]}));
});

test('草稿引用的资料换了新版：说内容变了，不拿新版的页数说旧版', async t => {
  const {f, paper, round} = await stage(t);
  await f.material('规划条件.pdf', 'b');
  await f.pages(paper, 2, {version: 2});
  await rejects(round.draft(resultOf('T1', {facts: [cite(paper, 8)]})), 'changed');
  await round.card();
  assert.equal(problems(await rejects(round.draft(resultOf('T1', {facts: [cite(paper, 8)]})), 'invalid'))[0].reason, '「规划条件.pdf」第 2 版只有 2 页');
});

test('用户自己交的也查页码；资料有新版时只改错字，不拿新版的页数拦', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.pages(paper, 8);
  const wrong = await rejects(f.deliver('T1', {facts: [cite(paper, 9)]}), 'invalid');
  assert.deepEqual(problems(wrong), [{at: 'facts[0]', reason: '「规划条件.pdf」只有 8 页'}]);
  await rejects(f.save(f.member, 'T1', resultOf('T1', {facts: [cite(paper, 9)]}), {origin: 'external'}), 'invalid');
  await f.deliver('T1', {facts: [cite(paper, 8)]});

  await f.material('规划条件.pdf', 'b');
  await f.pages(paper, 2, {version: 2});
  await f.deliver('T1', {facts: [cite(paper, 8)], narrative: '改了错字'}); // 记的依据还是第 1 版
  assert.equal(problems(await rejects(f.deliver('T1', {facts: [cite(paper, 9)]}), 'invalid'))[0].reason,
    '「规划条件.pdf」第 1 版只有 8 页，第 2 版只有 2 页');
  await f.pages(paper, 12, {version: 2}); // 也可能是照着新版改的
  await f.deliver('T1', {facts: [cite(paper, 12)]});
  await f.pages(paper, 2, {version: 2});
  await f.acknowledge('T1');
  // 看过以后再改错字，记的依据换成第 2 版；引用的还是第 1 版的页，改几次都存得进去
  for (const narrative of ['再改一次', '又改一次']) await f.deliver('T1', {facts: [cite(paper, 8)], narrative});
  const {basis} = await call(f.reader, 'readResult', {project_id: f.projectId, step_id: 'T1'});
  assert.deepEqual(basis.map((item: any) => item.version), [2]);
  await rejects(f.deliver('T1', {facts: [cite(paper, 9)]}), 'invalid');
});

test('照看过的那一版引用，以后又来了更短的新版：改错字照样存得进去', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.pages(paper, 8);
  await f.deliver('T1', {facts: [cite(paper, 8)]});
  await f.material('规划条件.pdf', 'b');
  await f.pages(paper, 12, {version: 2});
  await f.deliver('T1', {facts: [cite(paper, 12)]});
  await f.acknowledge('T1');
  await f.material('规划条件.pdf', 'c');
  await f.pages(paper, 2, {version: 3});
  await f.deliver('T1', {facts: [cite(paper, 12)], narrative: '改了错字'});
  assert.equal(problems(await rejects(f.deliver('T1', {facts: [cite(paper, 13)]}), 'invalid'))[0].reason,
    '「规划条件.pdf」第 1 版只有 8 页，第 2 版只有 12 页，第 3 版只有 2 页');
  // GPT 照现在的内容重做，就只看现在的
  const round = await f.round('T1', {material_ids: [paper]});
  assert.equal(problems(await rejects(round.draft(resultOf('T1', {facts: [cite(paper, 12)]})), 'invalid'))[0].reason,
    '「规划条件.pdf」第 3 版只有 2 页');
});

test('重做的草稿里引用的页，用户照着改也存得进去', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.pages(paper, 2);
  await f.deliver('T1', {facts: [cite(paper, 1)]});
  await f.material('规划条件.pdf', 'b');
  await f.pages(paper, 8, {version: 2});
  const round = await f.round('T1', {material_ids: [paper]});
  await round.draft(resultOf('T1', {facts: [cite(paper, 8)]}));
  await round.stop();
  await f.material('规划条件.pdf', 'c');
  await f.pages(paper, 3, {version: 3});
  for (const narrative of ['照草稿改', '又改错字']) await f.deliver('T1', {facts: [cite(paper, 8)], narrative});
});

test('复核这一轮能读被复核步骤获准的资料，别的不行；从成果里的来源能直接翻到原文', async t => {
  const f = await bench(t);
  const [cited, unused, outside, hidden] = [await f.material('甲.pdf', 'a'), await f.material('乙.pdf', 'b'),
    await f.material('丙.pdf', 'c'), await f.material('丁.pdf', 'd')];
  for (const id of [cited, unused, outside, hidden]) await f.pages(id, 8);
  await f.round('T1', {material_ids: [outside]}).then(round => round.stop()); // 别的步骤获准的不算
  await f.deliver('T1');
  const round = await f.round('T2', {material_ids: [cited, unused, hidden]});
  await round.draft(resultOf('T2', {facts: [cite(cited, 7)]}));
  await round.submit();
  later(f);
  await f.authorize('T2', {material_ids: [outside]}); // 交回以后才换的授权，不算做这一版时的
  await f.material('甲.pdf', 'e');
  await f.pages(cited, 2, {version: 2});
  await f.material('乙.pdf', 'f');
  await f.pages(unused, 9, {version: 2});
  await f.hide(hidden);

  const {gpt, save} = await f.review('P1');
  const [{result, basis}] = await call(gpt, 'gpt.read_results');
  const {material_id, page} = result.facts[0].source;
  assert.deepEqual(await view(gpt, material_id, page), {material_id: cited, name: '甲.pdf', version: 1, page: 7}, '成果依据的那一版');
  assert.deepEqual(basis.at(-1), {kind: 'material', id: cited, name: '甲.pdf', version: 1});
  assert.equal((await read(gpt, unused, 1, 9)).version, 2, '没引用的读最新版');
  assert.deepEqual((await search(gpt, '停车')).scope.map((item: any) => [item.material_id, item.version]), [[cited, 1], [unused, 2]]);
  const answers = [];
  for (const id of [outside, hidden, randomUUID()]) answers.push(await rejects(read(gpt, id, 1, 1), 'not_found'));
  assert.equal(new Set(answers.map(error => error.message + JSON.stringify(error.details))).size, 1);
  await save();
  await rejects(view(gpt, cited, 1), 'forbidden');
});

// T2 和 T3 放在同一个确认点里
const together = (t: TestContext) => moduleVariant(t, (step, definition) => {
  definition.confirm_points = [{id: 'P1', title: '一起确认', conclusions: ['甲.1', '甲.2'], mainline: {'甲.1': ['1'], '甲.2': ['2']}},
    definition.confirm_points[2]];
  step('T4').inputs = {};
  step('T5').inputs = {conclusions: [{id: '甲.2', state: '已交回'}]};
});

test('用户照新版改了页码，再点“看过，不用改”：复核翻到的是新版的那一页，旧版也能点名看', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.pages(paper, 8);
  await f.authorize('T2', {material_ids: [paper]});
  await f.deliver('T1');
  await f.deliver('T2', {facts: [cite(paper, 8)]});
  await f.material('规划条件.pdf', 'b');
  await f.pages(paper, 12, {version: 2});
  await f.deliver('T2', {facts: [cite(paper, 12)]});
  assert.equal((await f.step('T2')).state, '需要重看', '改了页码不等于看过变化');
  await f.acknowledge('T2');
  assert.equal((await f.step('T2')).state, '做完了');
  await f.material('规划条件.pdf', 'c'); // 复核前又来的一版，没有人看过

  const {gpt} = await f.review('P1');
  const [{basis}] = await call(gpt, 'gpt.read_results');
  assert.deepEqual(basis.filter((item: any) => item.kind === 'material'),
    [{kind: 'material', id: paper, name: '规划条件.pdf', version: 1, acknowledged_version: 2}]);
  assert.deepEqual(await view(gpt, paper, 12), {material_id: paper, name: '规划条件.pdf', version: 2, page: 12});
  assert.deepEqual(await call(gpt, 'gpt.read_pages', {material_id: paper, version: 1, from: 7, to: 8}),
    {material_id: paper, name: '规划条件.pdf', version: 1, from: 7, to: 8});
  assert.deepEqual((await search(gpt, '停车')).scope.map((item: any) => item.version), [2, 1], '两版都搜');
  const old = await rejects(view(gpt, paper, 12, 1), 'invalid');
  assert.equal(old.message, '这份资料第 1 版只有 8 页。第 2 版里有，要看请写明读第 2 版。');
  assert.deepEqual(old.details, {name: '规划条件.pdf', version: 1, unit: '页', count: 8, other_versions: [2]});
  for (const version of [3, 99]) {
    const other = await rejects(view(gpt, paper, 1, version), 'invalid');
    assert.equal(other.message, '这一轮只能读这份资料的第 2、1 版。');
    assert.deepEqual(other.details, {name: '规划条件.pdf', versions: [2, 1]});
  }
  await f.pages(paper, null, {version: 2, state: '读不了', unit: null});
  const unread = await rejects(view(gpt, paper, 8), 'blocked');
  assert.equal(unread.message, '这份资料第 2 版的状态是“读不了”，应用没有读出内容，不能看。第 1 版里有，要看请写明读第 1 版。');
});

test('看过说不用改，以后又改了错字：引用的还是旧版的页，复核照样翻得到', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.pages(paper, 8);
  await f.authorize('T2', {material_ids: [paper]});
  await f.deliver('T1');
  await f.deliver('T2', {facts: [cite(paper, 8)]});
  await f.material('规划条件.pdf', 'b');
  await f.pages(paper, 2, {version: 2});
  await f.acknowledge('T2');
  for (const narrative of ['改了错字', '又改一次']) await f.deliver('T2', {facts: [cite(paper, 8)], narrative});
  assert.equal((await f.step('T2')).state, '做完了');
  const {gpt, save} = await f.review('P1');
  const [{basis}] = await call(gpt, 'gpt.read_results');
  assert.deepEqual(basis.filter((item: any) => item.kind === 'material'),
    [{kind: 'material', id: paper, name: '规划条件.pdf', version: 2}]);
  assert.equal((await rejects(view(gpt, paper, 8), 'invalid')).message, '这份资料第 2 版只有 2 页。第 1 版里有，要看请写明读第 1 版。');
  assert.equal((await view(gpt, paper, 8, 1)).version, 1);
  assert.deepEqual((await search(gpt, '停车')).scope.map((item: any) => item.version), [2, 1]);
  await save();

  // GPT 照新版重做的，不是改出来的，旧版就不算了
  const round = await f.round('T2', {material_ids: [paper]});
  await round.draft(resultOf('T2', {facts: [cite(paper, 2)]}));
  await round.submit();
  const next = await f.review('P1');
  assert.deepEqual((await rejects(view(next.gpt, paper, 8, 1), 'invalid')).details, {name: '规划条件.pdf', versions: [2]});
});

test('做包时只能读工作卡里的那一版，点名别的版本就拒绝', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.material('规划条件.pdf', 'b');
  await f.pages(paper, 8);
  await f.pages(paper, 2, {version: 2});
  const {gpt} = await f.round('T1', {material_ids: [paper]});
  assert.equal((await view(gpt, paper, 1, 2)).version, 2);
  for (const version of [1, 3]) {
    assert.deepEqual((await rejects(view(gpt, paper, 1, version), 'invalid')).details, {name: '规划条件.pdf', versions: [2]});
  }
  // 别的版本有那一页，也不提：这一轮读不了
  assert.equal((await rejects(view(gpt, paper, 8), 'invalid')).message, '这份资料第 2 版只有 2 页。');
  await f.hide(paper);
  await rejects(view(gpt, paper, 1, 1), 'not_found');
});

test('两步依据的版本不一样：各自依据的都能翻，说明哪一步用的是哪一版', async t => {
  const f = await bench(t, {modules: together(t)});
  const paper = await f.material('规划条件.pdf', 'a');
  await f.pages(paper, 8);
  await f.authorize('T2', {material_ids: [paper]});
  await f.authorize('T3', {material_ids: [paper]});
  await f.deliver('T1');
  await f.deliver('T2', {facts: [cite(paper, 8)]});
  await f.material('规划条件.pdf', 'b');
  await f.pages(paper, 2, {version: 2});
  await f.acknowledge('T2');
  await f.deliver('T3', {facts: [cite(paper, 2)]});
  const {gpt} = await f.review('P1');
  const results = await call(gpt, 'gpt.read_results');
  const material = {kind: 'material', id: paper, name: '规划条件.pdf'};
  assert.deepEqual(results.map((item: any) => item.basis.at(-1)),
    [{...material, version: 1, acknowledged_version: 2}, {...material, version: 2}]);
  assert.equal((await view(gpt, paper, 8, 1)).version, 1);
  assert.equal((await view(gpt, paper, 1)).version, 2);
  assert.equal((await rejects(view(gpt, paper, 8), 'invalid')).message,
    '这份资料第 2 版只有 2 页。第 1 版里有，要看请写明读第 1 版。');
});

test('换了授权以后，用户只改了旧成果的错字：复核照样能读成果引用的资料', async t => {
  const f = await bench(t);
  const [cited, unused, fresh] = [await f.material('甲.pdf', 'a'), await f.material('乙.pdf', 'b'), await f.material('丙.pdf', 'c')];
  await f.deliver('T1');
  const round = await f.round('T2', {material_ids: [cited, unused]});
  await round.draft(resultOf('T2', {facts: [cite(cited, 1)]}));
  await round.submit();
  later(f);
  await f.authorize('T2', {material_ids: [fresh]});
  later(f);
  const names = async () => {
    const {gpt, save} = await f.review('P1');
    const [{result}] = await call(gpt, 'gpt.read_results');
    assert.equal(result.facts[0].source.material_id, cited);
    const {scope} = await search(gpt, '停车');
    await save();
    return scope.map((item: any) => item.name).sort();
  };
  for (const narrative of ['改了错字', '又改一次']) {
    await f.deliver('T2', {facts: [cite(cited, 1)], narrative});
    assert.deepEqual(await names(), ['丙.pdf', '甲.pdf'], '没引用的不算');
    later(f);
  }
  // 从没授权过的，用户引用了也不给看
  await f.deliver('T2', {facts: [cite(await f.material('丁.pdf', 'd'), 1), cite(cited, 1)]});
  const {gpt} = await f.review('P1');
  assert.deepEqual((await call(gpt, 'gpt.read_results'))[0].result.facts[0].source, {page: 1, grade: 'A'});
});

test('复核中途：标了“不给 GPT 看”马上不能读，取消了又能读；换授权不影响这一轮', async t => {
  const f = await bench(t);
  const [paper, other] = [await f.material('规划条件.pdf', 'a'), await f.material('说明.docx', 'b')];
  for (const id of [paper, other]) await f.pages(id, 8);
  await f.deliver('T1');
  const round = await f.round('T2', {material_ids: [paper]});
  await round.draft(resultOf('T2', {facts: [cite(paper, 1)]}));
  await round.submit();
  const {gpt} = await f.review('P1');
  await view(gpt, paper, 1);
  await f.hide(paper);
  for (const attempt of [view(gpt, paper, 1), view(gpt, paper, 1, 1), view(gpt, paper, 99), search(gpt, '停车', [paper])]) {
    await rejects(attempt, 'not_found');
  }
  assert.deepEqual((await search(gpt, '停车')).scope, []);
  await f.hide(paper, false);
  await view(gpt, paper, 1);
  later(f);
  await f.authorize('T2', {material_ids: [other]});
  await view(gpt, paper, 1);
  await rejects(view(gpt, other, 1), 'not_found');
});

test('复核没包括的步骤，经过里没有复核时读的资料', async t => {
  const f = await bench(t, {modules: moduleVariant(t, (step, definition) => {
    step('T4').inputs = {};
    step('T4').concludes = ['乙.0'];
    step('T5').inputs = {conclusions: [{id: '甲.2', state: '已交回'}]};
    definition.confirm_points[1].conclusions.push('乙.0');
  })});
  const paper = await f.material('规划条件.pdf', 'a');
  await f.pages(paper, 8);
  await f.authorize('T3', {material_ids: [paper]});
  for (const step of ['T1', 'T2', 'T3']) await f.deliver(step);
  const optional = {...resultOf('T4'), conclusions: {'乙.0': {summary: '补充'}}};
  await f.save(f.owner, 'T4', optional);
  const look = async (page: number, save: boolean) => {
    const review = await f.review('P2');
    await view(review.gpt, paper, page);
    if (save) await review.save();
    else await send(f.member, 'stopRun', {run_id: review.run_id, reason: '停'});
    later(f);
  };
  await look(1, true);
  await send(f.owner, 'dropStep', {project_id: f.projectId, step_id: 'T4', reason: '不用做'});
  later(f);
  await look(2, true);
  await look(3, false); // 没存意见的，看那时有没有这一步的成果
  await f.save(f.owner, 'T4', optional, {expected_version: 1});
  await look(4, false);
  const text = (page: number) => `复核时读了 规划条件.pdf 第 ${page} 页`;
  assert.deepEqual(await readings(f, 'T4'), [text(1), text(4)]);
  assert.deepEqual(await readings(f, 'T3'), [text(1), text(2), text(3), text(4)]);
});

test('一次复核好几步：哪一步能用的都能读，记了的几版都在；有一步记了的，不读最新版', async t => {
  const f = await bench(t, {modules: together(t)});
  const [both, second, first] = [await f.material('甲.pdf', 'a'), await f.material('乙.pdf', 'b'), await f.material('丙.pdf', 'c')];
  await f.authorize('T2', {material_ids: [both, first]});
  await f.authorize('T3', {material_ids: [both, second, first]});
  await f.deliver('T1');
  await f.deliver('T2', {facts: [cite(both, 1), cite(first, 1)]});
  await f.material('甲.pdf', 'd');
  await f.deliver('T3', {facts: [cite(both, 1)]});
  await f.material('甲.pdf', 'e');
  await f.material('丙.pdf', 'f');
  const {gpt} = await f.review('P1');
  const {scope} = await search(gpt, '停车');
  // 甲现在是第 3 版，丙是第 2 版
  assert.deepEqual(scope.map((item: any) => [item.material_id, item.version]), [[both, 2], [both, 1], [first, 1], [second, 1]]);
});

test('用户自己交的成果没有哪一轮：按当时的授权；当时没有的，按后来的', async t => {
  const f = await bench(t);
  const [one, two] = [await f.material('甲.pdf', 'a'), await f.material('乙.pdf', 'b')];
  const scope = async () => {
    const review = await f.review('P1');
    const names = (await search(review.gpt, '停车')).scope.map((item: any) => item.name);
    await review.save();
    return names;
  };
  await f.deliver('T1');
  await f.deliver('T2');
  assert.deepEqual(await scope(), []);
  later(f);
  await f.authorize('T2', {material_ids: [one]});
  assert.deepEqual(await scope(), ['甲.pdf']);
  await f.deliver('T2');
  later(f);
  await f.authorize('T2', {material_ids: [two]});
  assert.deepEqual(await scope(), ['甲.pdf']);
});

test('步骤没给的工具不能用；用户凭证也用不了', async t => {
  const {f, paper, gpt} = await stage(t);
  await rejects(view(f.owner, paper, 1), 'forbidden');
  f.changeDefinition(step => { step('T1').tools = step('T1').tools.filter((tool: string) => tool !== 'view_page'); });
  await rejects(view(gpt, paper, 1), 'forbidden');
  await read(gpt, paper, 1, 1);
});

test('谁在哪一轮读了哪份、哪一版、第几页，都有记录；搜的词也记', async t => {
  const {f, paper, round, gpt} = await stage(t);
  await search(gpt, '停车');
  later(f);
  await read(gpt, paper, 1, 3);
  await view(gpt, paper, 5);
  const common = {run_id: round.run_id, created_by: f.users.member};
  const page = {...common, material_id: paper, version: 1, query: null, scope: null, failure: null, created_at: f.at(1).toISOString()};
  assert.deepEqual(log(f).map(({id: _, ...row}) => row), [
    {...common, tool: 'search_materials', material_id: null, version: null, first_page: null, last_page: null, query: '停车',
      scope: JSON.stringify([{material_id: paper, version: 1}]), failure: null, created_at: f.at(0).toISOString()},
    {...page, tool: 'read_pages', first_page: 1, last_page: 3},
    {...page, tool: 'view_page', first_page: 5, last_page: 5},
  ]);
});

test('进度显示正在读的那一页；存了草稿、提了问或这一轮结束就没有', async t => {
  const {f, paper, round, gpt} = await stage(t);
  const reading = async () => (await f.step('T1')).reading;
  assert.equal(await reading(), null);
  await search(gpt, '停车');
  assert.equal(await reading(), null);
  await read(gpt, paper, 1, 3);
  assert.deepEqual(await reading(), {name: '规划条件.pdf', page: 3, at: f.at(0).toISOString()});
  assert.equal((await f.step('T2')).reading, null);
  later(f);
  await view(gpt, paper, 2);
  await search(gpt, '停车');
  assert.deepEqual(await reading(), {name: '规划条件.pdf', page: 2, at: f.at(1).toISOString()});
  later(f);
  await round.draft(resultOf('T1'));
  assert.equal(await reading(), null);
  later(f);
  await view(gpt, paper, 4);
  assert.equal((await reading()).page, 4);
  later(f);
  await send(gpt, 'gpt.ask_user', {question: '几层？', options: [], affects: '清单'});
  assert.equal(await reading(), null);
  later(f);
  await view(gpt, paper, 6);
  assert.equal((await reading()).page, 6);
  f.clock.now = f.at(40);
  assert.equal(await reading(), null, '过期了');
  const next = await f.round('T1', {material_ids: [paper]});
  assert.equal(await reading(), null, '上一轮读的不算');
  await view(next.gpt, paper, 7);
  await next.stop();
  assert.equal(await reading(), null);
});

test('读取会续占用时间，被拒的不续', async t => {
  const {f, paper, gpt} = await stage(t);
  for (const [index, attempt] of [() => read(gpt, paper, 1, 1), () => view(gpt, paper, 1), () => search(gpt, '停车')].entries()) {
    f.clock.now = f.at((index + 1) * 10);
    await attempt();
    assert.equal((await f.step('T1')).working.expires_at, f.at((index + 1) * 10 + 15).toISOString());
  }
  f.clock.now = f.at(40);
  await rejects(view(gpt, paper, 99), 'invalid');
  assert.equal((await f.step('T1')).working.expires_at, f.at(45).toISOString());
});

test('步骤经过里，连着读同一份的合成一条，搜的词也合在一起', async t => {
  const {f, paper, round, gpt} = await stage(t);
  const sheet = await f.material('面积表.xlsx', 'b');
  await f.pages(sheet, 5, {unit: '工作表'});
  await f.authorize('T1', {material_ids: [paper, sheet]});
  await call(gpt, 'gpt.get_work_card');
  const steps = [() => search(gpt, '停车'), () => read(gpt, paper, 1, 3), () => read(gpt, paper, 4, 6), () => search(gpt, '容积率'),
    () => search(gpt, '停车'), () => view(gpt, paper, 8), () => view(gpt, paper, 2), () => view(gpt, sheet, 3), () => view(gpt, paper, 1)];
  for (const step of steps) {
    later(f);
    await step();
  }
  later(f);
  await round.draft(resultOf('T1'));
  later(f);
  await view(gpt, paper, 7);
  const entries = await call(f.reader, 'getStepHistory', {project_id: f.projectId, step_id: 'T1'});
  assert.deepEqual(entries.map((item: any) => [item.at, item.by_name, item.kind, item.text, item.version]), [
    [f.at(0), '钱乙', '开工', '开始做这一步', null],
    [f.at(1), '钱乙', '读资料', '搜了“停车”、“容积率”', null],
    [f.at(2), '钱乙', '读资料', '读了 规划条件.pdf 第 1–6、8 页', null],
    [f.at(8), '钱乙', '读资料', '读了 面积表.xlsx 第 3 张工作表', null],
    [f.at(9), '钱乙', '读资料', '读了 规划条件.pdf 第 1 页', null],
    [f.at(10), '钱乙', '存草稿', 'GPT 存了第 1 版草稿', 1],
    [f.at(11), '钱乙', '读资料', '读了 规划条件.pdf 第 7 页', null],
  ].map(([at, ...rest]) => [(at as Date).toISOString(), ...rest]));
});

test('换了一轮或换了一版，另起一条；复核时读的也在，写明是复核', async t => {
  const f = await bench(t);
  const paper = await f.material('规划条件.pdf', 'a');
  await f.pages(paper, 8);
  await f.deliver('T1');
  const first = await f.round('T2', {material_ids: [paper]});
  await read(first.gpt, paper, 1, 8);
  await f.material('规划条件.pdf', 'b');
  await f.pages(paper, 9, {version: 2});
  await first.card();
  await read(first.gpt, paper, 9, 9);
  await first.draft(resultOf('T2', {facts: [cite(paper, 9)]}));
  await first.submit();
  later(f);
  const {gpt} = await f.review('P1');
  await search(gpt, '停车');
  await view(gpt, paper, 9);
  assert.deepEqual(await readings(f, 'T2'), ['读了 规划条件.pdf 第 1–8 页', '读了 规划条件.pdf（第 2 版）第 9 页',
    '复核时搜了“停车”', '复核时读了 规划条件.pdf（第 2 版）第 9 页']);
  assert.deepEqual([await readings(f, 'T1'), await readings(f, 'T3')], [[], []]);
});

test('准许以后不算读过，应用登记了才算；没读到的写“想读…，没读到”和原因，进度里不算在看', async t => {
  const {f, paper, gpt} = await stage(t);
  const reading = async () => (await f.step('T1')).reading;
  await call(gpt, 'gpt.read_pages', {material_id: paper, from: 1, to: 3});
  await call(gpt, 'gpt.search_materials', {query: '停车'});
  assert.deepEqual([log(f), await readings(f), await reading()], [[], [], null]);

  const pages = (from: number, to: number, failure: string | null) =>
    gpt.recordRead({tool: 'read_pages', material_id: paper, version: 1, from, to, failure});
  await pages(1, 3, null);
  later(f);
  for (const [from, to] of [[4, 5], [6, 6]] as const) await pages(from, to, '文件被改过');
  await gpt.recordRead({tool: 'view_page', material_id: paper, version: 1, page: 8, failure: '硬盘没有接好'});
  await gpt.recordRead({tool: 'search_materials', query: '停车', failure: null});
  await gpt.recordRead({tool: 'search_materials', query: '容积率', failure: '文字库打不开'});
  assert.deepEqual(await readings(f), ['读了 规划条件.pdf 第 1–3 页', '想读 规划条件.pdf 第 4–6 页，没读到：文件被改过',
    '想读 规划条件.pdf 第 8 页，没读到：硬盘没有接好', '搜了“停车”', '想搜“容积率”，没搜成：文字库打不开']);
  assert.deepEqual(await reading(), {name: '规划条件.pdf', page: 3, at: f.at(0).toISOString()});
});

test('登记时再查一次能不能读：隐藏了、这一轮结束了、超出页数的，都不登记', async t => {
  const {f, paper, round, gpt} = await stage(t);
  const record = (page: number, failure: string | null = null) => gpt.recordRead({tool: 'view_page', material_id: paper, version: 1, page, failure});
  await rejects(record(9), 'invalid');
  await rejects(record(1, ''), 'invalid');
  await rejects(call(gpt, 'gpt.record_read', {tool: 'view_page', material_id: paper, version: 1, page: 1, failure: null}), 'not_found'); // 不是工具，GPT 叫不到
  await rejects(gpt.recordRead({tool: 'get_work_card', failure: null} as any), 'invalid');
  await rejects(gpt.recordRead({tool: 'view_page', material_id: paper, page: 1, failure: null, project_id: f.projectId} as any), 'invalid');
  await rejects((f.owner as Connection).recordRead({tool: 'view_page', material_id: paper, page: 1, failure: null}), 'forbidden');
  await f.hide(paper);
  await rejects(record(1), 'not_found');
  await f.hide(paper, false);
  f.changeDefinition(step => { step('T1').tools = step('T1').tools.filter((tool: string) => tool !== 'view_page'); });
  await rejects(record(1), 'forbidden');
  await round.stop();
  await rejects(gpt.recordRead({tool: 'search_materials', query: '停车', failure: null}), 'forbidden');
  assert.deepEqual(log(f), []);
});

test('一次读的几页，有的读到、有的没读到：一起登记，有一样登记不上就都不登记', async t => {
  const {f, paper, gpt} = await stage(t);
  const pages = (from: number, to: number, failure: string | null): ReadOutcome =>
    ({tool: 'read_pages', material_id: paper, version: 1, from, to, failure});
  await rejects(gpt.recordRead(pages(1, 2, null), pages(8, 9, '没有文字')), 'invalid');
  await rejects(gpt.recordRead(), 'invalid');
  assert.deepEqual(log(f), []);
  await gpt.recordRead(pages(1, 1, null), pages(2, 2, '没有文字'), pages(3, 3, null));
  await gpt.recordRead(pages(4, 4, '没有文字'), pages(5, 5, null));
  assert.deepEqual(await readings(f), ['读了 规划条件.pdf 第 1、3、5 页', '想读 规划条件.pdf 第 2、4 页，没读到：没有文字']);
  assert.equal((await f.step('T1')).reading.page, 5);
});

test('一页很长时可以写从第几个字读起，原样交给应用', async t => {
  const {paper, gpt} = await stage(t);
  const from = {material_id: paper, from: 2, to: 3, start: 20_001};
  assert.deepEqual(await call(gpt, 'gpt.read_pages', from), {...from, name: '规划条件.pdf', version: 1});
  await rejects(call(gpt, 'gpt.read_pages', {...from, start: 0}), 'invalid');
  await rejects(call(gpt, 'gpt.view_page', {material_id: paper, page: 1, start: 5}), 'invalid');
});
