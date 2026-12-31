import assert from 'node:assert/strict';
import {existsSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type {TestContext} from 'node:test';
import type {Client} from '../../src/core/service.ts';
import {gptReading} from '../../src/local/gpt-reading.ts';
import type {Library} from '../../src/local/library.ts';
import {fact, rejects, resultOf} from '../helpers.ts';
import {desk} from './desk.ts';
import type {Desk} from './desk.ts';

const toolsFor = (d: Desk, library: Library, gpt: Client) =>
  gptReading({gpt, user: d.member, projectId: d.project_id, library, workspace: d.workspace, reader: d.reader});

// 给 GPT 的内容里不能有哈希、本机路径
function clean(d: Desk, value: unknown): void {
  const text = JSON.stringify(value);
  assert.doesNotMatch(text, /[0-9a-f]{64}/);
  assert.ok(!text.includes(path.basename(d.dir)) && !text.includes('项目资料/'), text);
}

// 导入并读完几份资料，开一轮做包的 GPT
async function stage(t: TestContext, files: Record<string, string>) {
  const d = await desk(t);
  const library = d.open();
  const ids: Record<string, string> = {};
  for (const [name, content] of Object.entries(files)) ids[name] = (await d.addRead(library, name, content)).material_id;
  const round = await d.round('T1', {material_ids: Object.values(ids)});
  return {d, library, ids, round, tools: toolsFor(d, library, round.gpt)};
}

const logged = (d: Desk) => d.db.prepare('SELECT tool, first_page, last_page FROM read_log ORDER BY rowid').all().map(row => ({...row}));

test('GPT 搜不到隐藏的资料；结果里没有哈希和路径', async t => {
  const {d, ids, tools} = await stage(t, {'规划条件.pdf': '总则\f公共停车位不少于 300 个', '报价.pdf': '停车位报价'});
  await d.hide(ids['报价.pdf']!);
  const found = await tools.search_materials({query: '停车'});
  assert.deepEqual(found, {
    results: [{material_id: ids['规划条件.pdf'], name: '规划条件.pdf', version: 1, page: 2, label: '第 2 页', snippet: '公共停车位不少于 300 个'}],
    more: false, not_searched: [], partly_searched: []});
  clean(d, found);
  await rejects(tools.search_materials({query: '停车', material_ids: [ids['报价.pdf']!]}), 'not_found');
  await rejects(tools.read_pages({material_id: ids['报价.pdf']!, from: 1, to: 1}), 'not_found');
  await rejects(tools.view_page({material_id: ids['报价.pdf']!, page: 1}), 'not_found');
});

test('没搜到的写明是哪份、为什么；只搜到一部分的也写明', async t => {
  const {d, ids, round, tools} = await stage(t, {'扫描.pdf': '\f', '首层.dwg': '图', '坏的.pdf': '坏', '一半.pdf': '停车\f'});
  const fresh = await d.add('新来的.pdf', '停车场');
  await d.authorize('T1', {material_ids: [...Object.values(ids), fresh.material_id]});
  await rejects(tools.search_materials({query: '停车'}), 'changed'); // 项目服务拒绝的，原样告诉 GPT
  await round.card();
  const found = await tools.search_materials({query: '停车'});
  assert.deepEqual(found.results.map(item => item.name), ['一半.pdf']);
  assert.deepEqual(found.not_searched, [
    {name: '扫描.pdf', version: 1, reason: '是图片，搜不到文字，请用 view_page 看页面图像'},
    {name: '首层.dwg', version: 1, reason: '应用不会读这种文件'},
    {name: '坏的.pdf', version: 1, reason: '文件坏了，读不出来'},
    {name: '新来的.pdf', version: 1, reason: '应用还没有读完，请过一会儿再试'}]);
  assert.deepEqual(found.partly_searched, [{name: '一半.pdf', version: 1, reason: '第 2 页没有取到文字，搜不到'}]);
});

test('搜到的太多：说明还有', async t => {
  const {ids, tools} = await stage(t, {'a.pdf': Array(60).fill('停车').join('\f')});
  const found = await tools.search_materials({query: '停车', material_ids: [ids['a.pdf']!]});
  assert.deepEqual([found.results.length, found.more], [50, true]);
});

test('按页读：给第几页、标签和原文；读过的由项目服务记下', async t => {
  const {d, ids, tools} = await stage(t, {'规划条件.pdf': '一\f二\f三'});
  const read = await tools.read_pages({material_id: ids['规划条件.pdf']!, from: 2, to: 3});
  assert.deepEqual(read, {name: '规划条件.pdf', version: 1, cut: false, note: null,
    pages: [{page: 2, label: '第 2 页', text: '二', note: null}, {page: 3, label: '第 3 页', text: '三', note: null}]});
  clean(d, read);
  assert.deepEqual(logged(d), [{tool: 'read_pages', first_page: 2, last_page: 3}]);
  assert.match((await rejects(tools.read_pages({material_id: ids['规划条件.pdf']!, from: 3, to: 4}), 'invalid')).message, /只有 3 页/);
});

test('合计最多 2 万字：装不下的页整页不给，并说从哪一页接着读；一页就超过的给开头', async t => {
  const long = (n: number) => '字'.repeat(n);
  const {ids, tools} = await stage(t, {'a.pdf': [long(9000), long(9000), long(9000), `${long(19_999)}😀${long(5000)}`].join('\f')});
  const material_id = ids['a.pdf']!;
  const some = await tools.read_pages({material_id, from: 1, to: 4});
  assert.deepEqual([some.pages.map(page => page.page), some.cut], [[1, 2], true]);
  assert.equal(some.note, '一次最多给 2 万字，请从第 3 页接着读');
  const one = await tools.read_pages({material_id, from: 4, to: 4});
  assert.equal(one.cut, true);
  assert.equal(one.pages[0]!.text, long(19_999), '不从一个字中间切开');
  assert.match(one.pages[0]!.note!, /一共 25001 字，只给了前面 19999 字/);
  assert.equal((await tools.read_pages({material_id, from: 1, to: 2})).cut, false);
});

test('扫描页：read_pages 说明没有文字，请用 view_page', async t => {
  const {ids, tools} = await stage(t, {'扫描.pdf': '\f', '一半.pdf': '停车\f'});
  const scan = await tools.read_pages({material_id: ids['扫描.pdf']!, from: 1, to: 1});
  assert.deepEqual(scan.pages, [{page: 1, label: '第 1 页', text: '', note: '这一页没有取到文字，请用 view_page 看页面图像'}]);
  assert.equal(scan.note, '是图片，搜不到文字');
  const half = await tools.read_pages({material_id: ids['一半.pdf']!, from: 1, to: 2});
  assert.deepEqual(half.pages.map(page => page.note === null), [true, false]);
  assert.equal(half.note, '第 2 页没有取到文字，搜不到');
});

test('看页面图像：给图，没有路径', async t => {
  const {d, ids, tools} = await stage(t, {'扫描.pdf': '\f'});
  const {png, ...rest} = await tools.view_page({material_id: ids['扫描.pdf']!, page: 2});
  assert.deepEqual(rest, {name: '扫描.pdf', version: 1, page: 2});
  assert.equal(new TextDecoder().decode(png), '扫描.pdf 2');
  clean(d, rest);
});

test('读之前文件被改了：不给内容，说“和登记的不一样”', async t => {
  const {d, ids, tools} = await stage(t, {'a.pdf': '停车'});
  const material_id = ids['a.pdf']!;
  writeFileSync(path.join(d.materials, 'a.pdf'), '改过');
  for (const attempt of [tools.read_pages({material_id, from: 1, to: 1}), tools.view_page({material_id, page: 1})]) {
    const error = await rejects(attempt, 'blocked');
    assert.match(error.message, /和登记的不一样/);
    assert.deepEqual(error.details, {name: 'a.pdf', version: 1});
  }
  rmSync(path.join(d.materials, 'a.pdf'));
  assert.match((await rejects(tools.view_page({material_id, page: 1}), 'blocked')).message, /找不到这份文件/);
});

test('项目文件夹不在、画不出来：说明原因，不带路径，不建文件夹', async t => {
  const {d, ids, tools} = await stage(t, {'a.pdf': '停车'});
  const material_id = ids['a.pdf']!;
  d.reader.render = async () => { throw new Error(`打不开 ${d.folder}`); };
  await rejects(tools.view_page({material_id, page: 1}), 'invalid');
  renameSync(d.folder, `${d.folder}-拔了`);
  assert.match((await rejects(tools.read_pages({material_id, from: 1, to: 1}), 'blocked')).message, /移动硬盘/);
  assert.ok(!existsSync(d.folder));
  renameSync(`${d.folder}-拔了`, d.folder);
});

test('页数登记过、文字却不在：说正在重新读，不给空的', async t => {
  const {d, library, ids, round} = await stage(t, {'a.pdf': '停车'});
  library.close();
  rmSync(d.textDb);
  const tools = toolsFor(d, d.open(), round.gpt);
  assert.match((await rejects(tools.read_pages({material_id: ids['a.pdf']!, from: 1, to: 1}), 'blocked')).message, /还没有读完/);
});

test('做包读工作卡里的那一版：来了新版要先重新读工作卡', async t => {
  const {d, library, ids, round, tools} = await stage(t, {'a.pdf': '停车 300'});
  await d.addRead(library, 'a.pdf', '停车 280');
  await rejects(tools.search_materials({query: '停车'}), 'changed');
  await round.card();
  const [hit] = (await tools.search_materials({query: '停车'})).results;
  assert.deepEqual([hit!.version, hit!.snippet], [2, '停车 280']);
});

test('复核时一份资料能读几版：搜索结果写明第几版，按版本读到的是那一版的内容', async t => {
  const d = await desk(t);
  const library = d.open();
  const {material_id} = await d.addRead(library, 'a.pdf', '停车 300');
  await d.authorize('T2', {material_ids: [material_id]});
  await d.deliver('T1');
  await d.save(d.owner, 'T2', resultOf('T2', {facts: [fact({material_id, page: 1, grade: 'A'})]}));
  await d.addRead(library, 'a.pdf', '停车 280');
  await d.acknowledge('T2');
  await d.addRead(library, 'a.pdf', '停车 260'); // 没人看过的新版，复核不能读
  const tools = toolsFor(d, library, (await d.review('P1')).gpt);

  const {results} = await tools.search_materials({query: '停车'});
  assert.deepEqual(results.map(({version, snippet}) => [version, snippet]), [[2, '停车 280'], [1, '停车 300']]);
  const read = async (version?: number) => {
    const {pages, ...rest} = await tools.read_pages({material_id, from: 1, to: 1, ...version ? {version} : {}});
    return [rest.version, pages[0]!.text];
  };
  assert.deepEqual([await read(), await read(1)], [[2, '停车 280'], [1, '停车 300']]);
  assert.equal((await tools.view_page({material_id, page: 1, version: 1})).version, 1);
  await rejects(read(3), 'invalid');
});

test('两份资料的某一版内容一样：搜索结果两份都列', async t => {
  const {d, library, ids} = await stage(t, {'a.pdf': '停车'});
  const changedA = await d.addRead(library, 'a.pdf', '停车楼');
  const b = await d.addRead(library, 'b.pdf', '停车');
  assert.notEqual(b.material_id, ids['a.pdf']);
  const scope = [{material_id: changedA.material_id, name: 'a.pdf', version: 1}, {material_id: b.material_id, name: 'b.pdf', version: 1}];
  const tools = toolsFor(d, library, {call: async () => ({scope})});
  assert.deepEqual((await tools.search_materials({query: '停车'})).results.map(item => item.name), ['a.pdf', 'b.pdf']);
});

test('报错不带英文和路径', async t => {
  const {d, library} = await stage(t, {'a.pdf': '停车'});
  const tools = toolsFor(d, library, {call: async () => { throw new Error(`ENOENT ${d.folder}`); }});
  await rejects(tools.search_materials({query: '停车'}), 'invalid');
});
