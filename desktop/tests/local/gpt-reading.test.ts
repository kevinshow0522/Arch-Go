import assert from 'node:assert/strict';
import {existsSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {ApiError} from '../../src/core/errors.ts';
import type {Connection} from '../../src/core/service.ts';
import {gptReading} from '../../src/local/gpt-reading.ts';
import type {Library} from '../../src/local/library.ts';
import {call, fact, rejects, resultOf} from '../helpers.ts';
import {desk, until} from './desk.ts';
import type {Desk} from './desk.ts';

const toolsFor = (d: Desk, library: Library, gpt: Connection) =>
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

// 人看到的：步骤经过里读资料的几条
const readings = async (d: Desk): Promise<string[]> => (await call(d.viewer, 'getStepHistory', {project_id: d.project_id, step_id: 'T1'}))
  .filter((item: any) => item.kind === '读资料').map((item: any) => item.text);

const logged = (d: Desk) => d.db.prepare('SELECT tool, first_page, last_page FROM read_log ORDER BY rowid').all().map(row => ({...row}));

test('GPT 搜不到隐藏的资料；结果里没有哈希和路径', async t => {
  const {d, ids, tools} = await stage(t, {'规划条件.pdf': '总则\f公共停车位不少于 300 个', '报价.pdf': '停车位报价'});
  await d.hide(ids['报价.pdf']!);
  const found = await tools.search_materials({query: '停车'});
  assert.deepEqual(found, {
    results: [{material_id: ids['规划条件.pdf'], name: '规划条件.pdf', version: 1, page: 2, label: '第 2 页', snippet: '公共停车位不少于 300 个'}],
    more: false, more_in: [], not_searched: [], partly_searched: []});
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
  const of = (name: string) => ({material_id: ids[name] ?? fresh.material_id, name, version: 1});
  assert.deepEqual(found.not_searched, [
    {...of('扫描.pdf'), reason: '是图片，搜不到文字，请用 view_page 看页面图像'},
    {...of('首层.dwg'), reason: '应用不会读这种文件'},
    {...of('坏的.pdf'), reason: '文件坏了，读不出来'},
    {...of('新来的.pdf'), reason: '应用还没有读完，请过一会儿再试'}]);
  assert.deepEqual(found.partly_searched, [{...of('一半.pdf'), reason: '第 2 页没有取到文字，搜不到'}]);
});

test('一份厚的不挤掉别的：每份都列到，没列全的点名说出来', async t => {
  const {ids, tools} = await stage(t, {'a.pdf': Array(60).fill('停车').join('\f'), 'b.pdf': '停车位 300 个', 'c.pdf': '消防'});
  const found = await tools.search_materials({query: '停车'});
  assert.deepEqual([found.results.length, found.results.at(-1)!.snippet, found.more], [50, '停车位 300 个', true]);
  assert.deepEqual(found.more_in, [{material_id: ids['a.pdf'], name: 'a.pdf', version: 1}]);
  assert.deepEqual(found.not_searched, []);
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

test('合计最多 2 万字：装不下的页整页不给，并说从哪一页接着读；一页就超过的能一段段读完', async t => {
  const long = (n: number) => '字'.repeat(n);
  const last = `${long(19_999)}😀${long(24_000)}完`;
  const {d, ids, tools} = await stage(t, {'a.pdf': [long(9000), long(9000), long(9000), last, '第五页'].join('\f')});
  const material_id = ids['a.pdf']!;
  const some = await tools.read_pages({material_id, from: 1, to: 4});
  assert.deepEqual([some.pages.map(page => page.page), some.cut], [[1, 2], true]);
  assert.equal(some.note, '一次最多给 2 万字，接着读请把 from 写成 3');
  assert.deepEqual(logged(d), [{tool: 'read_pages', first_page: 1, last_page: 2}], '没给的页不记成读过');
  assert.equal((await tools.read_pages({material_id, from: 1, to: 2})).cut, false);

  const first = await tools.read_pages({material_id, from: 4, to: 5});
  assert.equal(first.cut, true);
  assert.equal(first.pages.length, 1);
  assert.equal(first.pages[0]!.text, long(19_999), '不从一个字中间切开');
  assert.equal(first.pages[0]!.note, '这一页一共 44002 字，这里是第 1–19999 字，接着读请把 from 写成 4、start 写成 20000');
  const second = await tools.read_pages({material_id, from: 4, to: 5, start: 20_000});
  assert.equal(second.pages[0]!.note, '这一页一共 44002 字，这里是第 20000–39999 字，接着读请把 from 写成 4、start 写成 40000');
  assert.deepEqual((await tools.read_pages({material_id, from: 4, to: 5, start: 20_001})).pages, second.pages, '从半个字开始的，往前退到整个字');
  const third = await tools.read_pages({material_id, from: 4, to: 5, start: 40_000});
  assert.deepEqual([third.cut, third.pages.map(page => page.page)], [false, [4, 5]]);
  assert.equal(third.pages[0]!.note, '这一页一共 44002 字，这里是第 40000–44002 字');
  assert.equal([first, second, third].map(part => part.pages[0]!.text).join(''), last, '一个字不多，一个字不少');

  const beyond = await rejects(tools.read_pages({material_id, from: 1, to: 1, start: 9001}), 'invalid');
  assert.equal(beyond.message, '这一页只有 9000 字，没有第 9001 字。');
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

test('没有取到文字的页，不记成读过：整份是扫描的、只有几页是扫描的', async t => {
  const {d, ids, tools} = await stage(t, {'扫描.pdf': '\f', '一半.pdf': '停车\f\f车库\f'});
  const reading = async () => (await d.step('T1')).reading?.page ?? null;
  const scan = '想读 扫描.pdf 第 1–2 页，没读到：这一页没有取到文字';
  await tools.read_pages({material_id: ids['扫描.pdf']!, from: 1, to: 2});
  assert.deepEqual([await readings(d), await reading()], [[scan], null]);

  const half = '想读 一半.pdf 第 2、4 页，没读到：这一页没有取到文字';
  await tools.read_pages({material_id: ids['一半.pdf']!, from: 1, to: 2});
  assert.equal(await reading(), 1);
  await tools.read_pages({material_id: ids['一半.pdf']!, from: 3, to: 4});
  assert.deepEqual([await readings(d), await reading()], [[scan, '读了 一半.pdf 第 1、3 页', half], 3]);

  // 看过图像的，算看过
  await tools.view_page({material_id: ids['一半.pdf']!, page: 4});
  assert.deepEqual([await readings(d), await reading()], [[scan, '读了 一半.pdf 第 1、3–4 页', half], 4]);
});

test('空的工作表也说明没有取到文字，不记成读过；图片上零星几个字的，也不算读到了', async t => {
  const d = await desk(t);
  const library = d.open();
  const read = (unit: '工作表' | '页', pages: {text: string; scanned: boolean}[]) => {
    d.reader.extracting = async () => ({state: '已读', unit, reason: null, pages: pages.map((page, i) => ({n: i + 1, label: `${i + 1}`, ...page}))});
  };
  read('工作表', [{text: '指标', scanned: false}, {text: '', scanned: false}]);
  const book = await d.addRead(library, '表.xlsx', '表');
  read('页', [{text: '总则', scanned: false}, {text: '— 2 —', scanned: true}]);
  const paper = await d.addRead(library, 'a.pdf', '纸');
  const tools = toolsFor(d, library, (await d.round('T1', {material_ids: [book.material_id, paper.material_id]})).gpt);
  const {pages} = await tools.read_pages({material_id: book.material_id, from: 1, to: 2});
  assert.deepEqual(pages.map(page => page.note), [null, '这一页没有取到文字']);
  await tools.read_pages({material_id: paper.material_id, from: 1, to: 2});
  assert.deepEqual(await readings(d), ['读了 表.xlsx 第 1 张工作表', '想读 表.xlsx 第 2 张工作表，没读到：这一页没有取到文字',
    '读了 a.pdf 第 1 页', '想读 a.pdf 第 2 页，没读到：这一页没有取到文字']);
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
  for (const attempt of [() => tools.read_pages({material_id, from: 1, to: 1}), () => tools.view_page({material_id, page: 1})]) {
    const error = await rejects(attempt(), 'blocked');
    assert.match(error.message, /和登记的不一样/);
    assert.deepEqual(error.details, {name: 'a.pdf', version: 1});
  }
  rmSync(path.join(d.materials, 'a.pdf'));
  assert.match((await rejects(tools.view_page({material_id, page: 1}), 'blocked')).message, /找不到这份文件/);
});

test('出图排队时文件被换掉：不把没登记的内容给 GPT', async t => {
  const {d, ids, tools} = await stage(t, {'a.pdf': '停车'});
  const material_id = ids['a.pdf']!;
  d.reader.render = async file => {
    writeFileSync(file, '没登记的内容');
    return {png: readFileSync(file), width: 1, height: 1};
  };
  assert.match((await rejects(tools.view_page({material_id, page: 1}), 'blocked')).message, /和登记的不一样/);
});

test('出图时文件被换掉，旁边有一份内容对的副本：也不给换过的那份', async t => {
  const {d, ids, tools} = await stage(t, {'a.pdf': '停车'});
  writeFileSync(path.join(d.materials, 'a (2).pdf'), '停车');
  d.reader.render = async file => {
    writeFileSync(path.join(d.materials, 'a.pdf'), '没登记的内容');
    return {png: readFileSync(file), width: 1, height: 1};
  };
  assert.match((await rejects(tools.view_page({material_id: ids['a.pdf']!, page: 1}), 'blocked')).message, /和登记的不一样/);
});

test('给成了才记“读了”；没给成的记“想读…，没读到”和原因，进度里不算在看', async t => {
  const {d, ids, round, tools} = await stage(t, {'a.pdf': '一\f二\f三'});
  const material_id = ids['a.pdf']!;
  const history = () => readings(d);
  const file = path.join(d.materials, 'a.pdf');
  writeFileSync(file, '改过');
  await rejects(tools.read_pages({material_id, from: 1, to: 2}), 'blocked');
  await rejects(tools.view_page({material_id, page: 3}), 'blocked');
  const failed = '想读 a.pdf 第 1–3 页，没读到：项目文件夹里的这份文件被改过，和登记的不一样';
  assert.deepEqual(await history(), [failed]);
  assert.equal((await d.step('T1')).reading, null);

  writeFileSync(file, '一\f二\f三');
  await tools.read_pages({material_id, from: 1, to: 2});
  assert.deepEqual(await history(), [failed, '读了 a.pdf 第 1–2 页']);
  assert.equal((await d.step('T1')).reading.page, 2);
  d.reader.render = async () => { throw new Error(`打不开 ${d.folder}`); };
  await rejects(tools.view_page({material_id, page: 3}), 'invalid');
  assert.equal((await history()).at(-1), '想读 a.pdf 第 3 页，没读到：这次没有读成');
  assert.equal((await d.step('T1')).reading.page, 2);

  // 搜的时候文字库出了问题
  const broken = gptReading({gpt: round.gpt, user: d.member, projectId: d.project_id, workspace: d.workspace, reader: d.reader,
    library: {...d.open(), search: () => { throw new Error('disk I/O error'); }}});
  await rejects(broken.search_materials({query: '停车'}), 'invalid');
  assert.equal((await history()).at(-1), '想搜“停车”，没搜成：这次没有读成');
});

test('取内容的时候资料被隐藏了、这一轮被停下了：不给，也不记成读过', async t => {
  const {d, ids, round, tools} = await stage(t, {'a.pdf': '停车', 'b.pdf': '车库'});
  const {render} = d.reader;
  d.reader.render = async (...input) => {
    await d.hide(ids['a.pdf']!);
    return render(...input);
  };
  await rejects(tools.view_page({material_id: ids['a.pdf']!, page: 1}), 'not_found');
  d.reader.render = async (...input) => {
    await round.stop();
    return render(...input);
  };
  await rejects(tools.view_page({material_id: ids['b.pdf']!, page: 1}), 'forbidden');
  assert.deepEqual(logged(d), []);
});

test('等也没有用的，不叫 GPT 等：文件找不到、读资料的程序停下了，都说真的原因', async t => {
  const d = await desk(t);
  const library = d.open();
  const [lost, waiting] = [await d.add('a.pdf', '停车'), await d.add('b.pdf', '车库')];
  const round = await d.round('T1', {material_ids: [lost.material_id, waiting.material_id]});
  const tools = toolsFor(d, library, round.gpt);
  const said = async ({material_id}: {material_id: string}) => [
    (await rejects(tools.read_pages({material_id, from: 1, to: 1}), 'blocked')).message,
    (await rejects(tools.view_page({material_id, page: 1}), 'blocked')).message,
    (await tools.search_materials({query: '停车', material_ids: [material_id]})).not_searched[0]!.reason];
  assert.deepEqual(await said(waiting), ['这份资料第 1 版应用还没有读完，请过一会儿再看。',
    '这份资料第 1 版应用还没有读完，请过一会儿再看。', '应用还没有读完，请过一会儿再试']);

  rmSync(path.join(d.materials, 'a.pdf'));
  d.reader.extracting = async () => { throw new ApiError('blocked', '读文件的程序没有启动。请重新打开应用。'); };
  for (const item of [lost, waiting]) library.enqueue(item);
  await until(() => library.status().stopped !== null);
  const missing = '项目文件夹里找不到这份文件，请重新导入';
  assert.deepEqual(await said(lost), [`这份资料第 1 版没有读出来：${missing}。请告诉用户。`, `这份资料第 1 版没有读出来：${missing}。请告诉用户。`, missing]);
  const stopped = '应用读资料的程序停下了：读文件的程序没有启动。请重新打开应用';
  assert.deepEqual(await said(waiting), [`这份资料第 1 版没有读出来：${stopped}。请告诉用户。`, `这份资料第 1 版没有读出来：${stopped}。请告诉用户。`, stopped]);
});

test('后缀写错过的，出图按读得出来的后缀；名字还是登记的', async t => {
  const {d, library, ids, tools} = await stage(t, {'扫描.dwg': '\f'});
  library.enqueue({project_id: d.project_id, material_id: ids['扫描.dwg']!, version: 1}, '扫描.pdf');
  await until(() => library.status().waiting === 0);
  const {name, png} = await tools.view_page({material_id: ids['扫描.dwg']!, page: 2});
  assert.deepEqual([name, new TextDecoder().decode(png)], ['扫描.dwg', '扫描.pdf 2']);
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

test('复核时最新的一版没读出来：说真的原因，也说哪一版能看', async t => {
  const d = await desk(t);
  const library = d.open();
  const {material_id} = await d.addRead(library, 'a.pdf', '停车 300');
  await d.authorize('T2', {material_ids: [material_id]});
  await d.deliver('T1');
  await d.save(d.owner, 'T2', resultOf('T2', {facts: [fact({material_id, page: 1, grade: 'A'})]}));
  const second = await d.add('a.pdf', '停车 280');
  await d.acknowledge('T2');
  rmSync(path.join(d.materials, 'a (2).pdf'));
  library.enqueue(second);
  await until(() => library.status().waiting === 0);
  const tools = toolsFor(d, library, (await d.review('P1')).gpt);
  assert.equal((await rejects(tools.read_pages({material_id, from: 1, to: 1}), 'blocked')).message,
    '这份资料第 2 版没有读出来：项目文件夹里找不到这份文件，请重新导入。请告诉用户。第 1 版能看，要看请写明读第几版。');
  assert.equal((await tools.read_pages({material_id, from: 1, to: 1, version: 1})).pages[0]!.text, '停车 300');
});

test('两份资料的某一版内容一样：搜索结果两份都列', async t => {
  const {d, library, ids} = await stage(t, {'a.pdf': '停车'});
  const changedA = await d.addRead(library, 'a.pdf', '停车楼');
  const b = await d.addRead(library, 'b.pdf', '停车');
  assert.notEqual(b.material_id, ids['a.pdf']);
  const scope = [{material_id: changedA.material_id, name: 'a.pdf', version: 1}, {material_id: b.material_id, name: 'b.pdf', version: 1}];
  const tools = toolsFor(d, library, {call: async () => ({scope}), recordRead: async () => {}});
  assert.deepEqual((await tools.search_materials({query: '停车'})).results.map(item => item.name), ['a.pdf', 'b.pdf']);
});

test('报错不带英文和路径', async t => {
  const {d, library} = await stage(t, {'a.pdf': '停车'});
  const tools = toolsFor(d, library, {call: async () => { throw new Error(`ENOENT ${d.folder}`); }, recordRead: async () => {}});
  await rejects(tools.search_materials({query: '停车'}), 'invalid');
});
