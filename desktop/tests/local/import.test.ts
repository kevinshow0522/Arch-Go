import assert from 'node:assert/strict';
import {appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {ApiError} from '../../src/core/errors.ts';
import type {Client} from '../../src/core/service.ts';
import {EXTRACT_VERSION} from '../../src/local/extract/index.ts';
import {decide, openImporter} from '../../src/local/import.ts';
import type {ImportItem, Preview} from '../../src/local/import.ts';
import type {Library} from '../../src/local/library.ts';
import {openUnfinished} from '../../src/local/unfinished.ts';
import type {Workspace} from '../../src/local/workspace.ts';
import {rejects} from '../helpers.ts';
import {desk, hash, until} from './desk.ts';

async function stage(t: TestContext) {
  const d = await desk(t);
  const library = d.open();
  const importer = (client: Client = d.member) => openImporter({workspace: d.workspace, client, library, unfinished: openUnfinished(d.data)});
  const {previewImport, runImport} = importer();
  // 像用户那样：先核对，再定下每一份怎么导
  const check = async (paths: string[], choice?: '新版' | '另一份'): Promise<ImportItem[]> =>
    (await previewImport(d.project_id, paths)).files.map(file => decide(file, file.kind === '新的' ? undefined : choice));
  const as = (choice: '新版' | '另一份') => async (...paths: string[]) => runImport(d.project_id, await check(paths, choice));
  return {
    d, library, importer, check, runItems: (items: ImportItem[]) => runImport(d.project_id, items),
    preview: (...paths: string[]) => previewImport(d.project_id, paths),
    run: as('新版'), runApart: as('另一份'),
    versions: async () => Object.fromEntries((await d.list()).map(item => [item.name, item.version])),
    settled: () => until(() => library.status().waiting === 0),
  };
}

const brief = (files: Preview[]) => files.map(({name, from, kind, existing}) => [name, from, kind, existing]);

test('选一个文件夹：往下找，跳过 ~$ 开头的临时文件、隐藏文件和快捷方式，并列出来', async t => {
  const {d, preview} = await stage(t);
  const top = path.dirname(d.source('规划条件.pdf', '甲', '来件'));
  d.source('说明.docx', '乙', '来件/合同');
  d.source('~$说明.docx', '', '来件/合同');
  for (const name of ['.DS_Store', 'Thumbs.db', 'desktop.ini', '规划.lnk', '网站.URL']) d.source(name, name);
  d.source('config', '不看里面', '来件/.git');
  symlinkSync(d.folder, path.join(top, '项目'), 'junction');
  const {files, skipped} = await preview(top, path.join(top, '规划条件.pdf'), path.join(top, '没有.pdf'));
  assert.deepEqual(brief(files), [['说明.docx', '合同', '新的', null], ['规划条件.pdf', '来件', '新的', null]]);
  assert.deepEqual(files.map(({path: file, size}) => [file, size]),
    [[path.join(top, '合同', '说明.docx'), 3], [path.join(top, '规划条件.pdf'), 3]]);
  const reasons = Object.fromEntries(skipped.map(item => [item.name, item.reason]));
  assert.deepEqual(reasons, {'~$说明.docx': 'Office 打开文件时留下的临时文件', '.DS_Store': '隐藏文件', 'Thumbs.db': '隐藏文件',
    'desktop.ini': '隐藏文件', '.git': '隐藏的文件夹', '规划.lnk': '快捷方式', '网站.URL': '快捷方式', '项目': '快捷方式', '没有.pdf': '找不到这个文件'});
  assert.equal(skipped.length, 9);
  assert.deepEqual([d.files(), await d.list()], [[], []], '核对时什么都不导入');
});

test('AutoCAD 打开图纸时留下的锁文件也跳过', async t => {
  const {d, preview} = await stage(t);
  d.source('首层.dwg', '图');
  const top = path.dirname(d.source('首层.dwl', '锁'));
  d.source('首层.DWL2', '锁');
  const {files, skipped} = await preview(top);
  assert.deepEqual(files.map(file => file.name), ['首层.dwg']);
  assert.deepEqual(skipped.map(item => item.reason), Array(2).fill('AutoCAD 打开图纸时留下的临时文件'));
});

test('选的文件夹里有项目文件夹：工作文件、成果输出和没导完的临时文件跳过；自己放进“项目资料”的照样能选', async t => {
  const {d, preview, run} = await stage(t);
  await run(d.source('a.pdf', '停车'));
  writeFileSync(path.join(d.folder, '工作文件', '草稿.docx'), '草稿');
  writeFileSync(path.join(d.folder, '成果输出', '任务书.docx'), '成果');
  writeFileSync(path.join(d.materials, '自己放的.pdf'), '车库');
  const temp = `导入中-${Date.now()}-00000000-0000-0000-0000-000000000000.tmp`;
  writeFileSync(path.join(d.materials, temp), '半');
  for (const chosen of [d.folder, path.dirname(d.folder)]) {
    const {files, skipped} = await preview(chosen);
    const ours = files.filter(file => file.path.startsWith(d.folder));
    assert.deepEqual(brief(ours), [['a.pdf', '项目资料', '已有', 'a.pdf'], ['自己放的.pdf', '项目资料', '新的', null]]);
    const reasons = new Map(skipped.map(item => [item.name, item.reason]));
    for (const name of ['工作文件', '成果输出']) assert.equal(reasons.get(name), '项目自己的文件夹，不是资料');
    assert.equal(reasons.get(temp), '上次没有导完留下的临时文件');
  }
  // 别的地方叫“工作文件”的文件夹不跳过
  assert.equal((await preview(path.dirname(d.source('b.pdf', 'b', '来件/工作文件')))).files.length, 1);
});

test('超过 2000 个文件先停下问；确定了才接着', async t => {
  const {d, preview, importer} = await stage(t);
  const folder = path.join(d.outside, '很多');
  mkdirSync(folder);
  for (let i = 0; i < 2000; i++) writeFileSync(path.join(folder, `${i}.txt`), String(i));
  assert.equal((await preview(folder)).files.length, 2000);
  writeFileSync(path.join(folder, '多.txt'), '多');
  const error = await rejects(preview(folder), 'blocked');
  assert.match(error.message, /超过 2000 个/);
  assert.equal((await importer().previewImport(d.project_id, [folder], {many: true})).files.length, 2001);
});

test('和项目里的比：新的、已有、同一个文件夹来的是新版、别处来的是同名', async t => {
  const {d, preview, run} = await stage(t);
  const [plan, notes] = [d.source('规划条件.pdf', '第一稿', '规划局'), d.source('纪要.docx', '会议内容', '会议')];
  await run(plan, notes);
  writeFileSync(plan, '第二稿');
  const elsewhere = d.source('规划条件.PDF', '另外的', '甲方');
  const copy = d.source('纪要副本.docx', '会议内容', '甲方');
  const {files} = await preview(plan, notes, elsewhere, copy, d.source('新的.pdf', '新', '甲方'));
  assert.deepEqual(brief(files), [['规划条件.pdf', '规划局', '新版', '规划条件.pdf'], ['纪要.docx', '会议', '已有', '纪要.docx'],
    ['规划条件.PDF', '甲方', '同名', '规划条件.pdf'], ['纪要副本.docx', '甲方', '已有', '纪要.docx'], ['新的.pdf', '甲方', '新的', null]]);
  assert.deepEqual(files.map(file => file.existing_from), ['规划局', '会议', '规划局', '会议', null]);
  assert.equal(files[2]!.other_name, '规划条件（甲方）.PDF');
});

test('不知道原来从哪个文件夹来的（文字库重建过）：算同名，问用户', async t => {
  const {d, library, preview, run} = await stage(t);
  const plan = d.source('规划条件.pdf', '第一稿');
  await run(plan);
  library.close();
  rmSync(d.textDb);
  writeFileSync(plan, '第二稿');
  const again = openImporter({workspace: d.workspace, client: d.member, library: d.open(), unfinished: openUnfinished(d.data)});
  const [file] = (await again.previewImport(d.project_id, [plan])).files;
  assert.deepEqual([file!.kind, file!.existing_from], ['同名', null]);
});

test('两个文件夹里各有一份不同的“说明.docx”：标“同名”；选“另一份”后名字是“说明（合同）.docx”', async t => {
  const {d, preview, run, runApart, versions} = await stage(t);
  const [bid, contract] = [d.source('说明.docx', '招标说明', '招标'), d.source('说明.docx', '合同说明', '合同')];
  assert.deepEqual(brief((await preview(bid, contract)).files), [['说明.docx', '招标', '新的', null], ['说明.docx', '合同', '同名', '说明.docx']]);
  assert.deepEqual(await run(bid), [{name: '说明.docx', result: '已导入', reason: null}]);
  assert.deepEqual(await runApart(contract), [{name: '说明（合同）.docx', result: '已导入', reason: null}]);
  assert.deepEqual(d.files(), ['说明.docx', '说明（合同）.docx'].sort());
  assert.deepEqual(await versions(), {'说明.docx': 1, '说明（合同）.docx': 1});

  // 另存的那份在原来的文件夹里改了：是它自己的新版，不再问，也不会变成别人的新版
  writeFileSync(contract, '合同说明改过');
  assert.deepEqual(brief((await preview(contract)).files), [['说明.docx', '合同', '新版', '说明（合同）.docx']]);
  await run(contract);
  assert.deepEqual(await versions(), {'说明.docx': 1, '说明（合同）.docx': 2});

  // 又一个也叫“合同”的文件夹
  const third = d.source('说明.docx', '第三份', '乙方/合同');
  assert.equal((await preview(third)).files[0]!.other_name, '说明（合同 2）.docx');
  assert.equal((await runApart(third))[0]!.name, '说明（合同 2）.docx');
});

test('同名的选“新版”：存成第 2 版，第 1 版的文件还在；以后从新的文件夹来就是新版', async t => {
  const {d, preview, run, versions} = await stage(t);
  await run(d.source('说明.docx', '一', '甲'));
  const other = d.source('说明.docx', '二', '乙');
  await run(other);
  assert.deepEqual(await versions(), {'说明.docx': 2});
  assert.deepEqual(d.files(), ['说明 (2).docx', '说明.docx']);
  writeFileSync(other, '三');
  assert.equal((await preview(other)).files[0]!.kind, '新版');
});

test('核对以后，项目里又有了同名的：不自己当成新版，说明要再选一次', async t => {
  const {d, preview, check, runItems, versions} = await stage(t);
  const [ours, theirs] = [d.source('说明.docx', '甲方的说明', '甲方'), d.source('说明.docx', '乙方的说明', '乙方')];
  const [first, second] = [await check([ours]), await check([theirs])];
  assert.deepEqual([first[0]!.as, second[0]!.as], ['新的', '新的']);
  await runItems(first);
  assert.deepEqual(await runItems(second), [{name: '说明.docx', result: '没导入',
    reason: '核对以后，项目里又有了同名的“说明.docx”。请重新选这份文件，再定它是新版还是另一份。'}]);
  assert.deepEqual([d.files(), await versions()], [['说明.docx'], {'说明.docx': 1}]);
  assert.deepEqual(brief((await preview(theirs)).files), [['说明.docx', '乙方', '同名', '说明.docx']]);

  // 定的是“说明.docx”的新版，不会变成后来另存的那份的新版
  const chosen = await check([theirs], '新版');
  await runItems(await check([d.source('说明.docx', '乙方的另一稿', '乙方')], '另一份'));
  writeFileSync(theirs, '乙方的说明');
  const [{modified}] = (await preview(theirs)).files as [Preview];
  const [result] = await runItems([{...chosen[0]!, modified}]);
  assert.match(result!.reason!, /又有了同名的“说明（乙方）\.docx”/);
  assert.deepEqual(await versions(), {'说明.docx': 1, '说明（乙方）.docx': 1});
});

test('核对以后文件又改过：不导入，说明要再选一次', async t => {
  const {d, check, run, runItems} = await stage(t);
  const file = d.source('说明.docx', '第一稿');
  const items = await check([file]);
  writeFileSync(file, '第二稿，长一些');
  const changed = {name: '说明.docx', result: '没导入', reason: '核对以后这份文件又改过。请重新选一次。'};
  assert.deepEqual(await runItems(items), [changed]);
  const again = await check([file]);
  utimesSync(file, new Date(), new Date(Date.now() + 5000)); // 大小没变，也看得出来
  assert.deepEqual(await runItems(again), [changed]);
  assert.deepEqual([d.files(), (await run(file))[0]!.result], [[], '已导入']);
});

test('新版也可以改成“另一份”；没有重名的选“另一份”不改名', async t => {
  const {d, runApart, versions} = await stage(t);
  const file = d.source('说明.docx', '一', '合同');
  await runApart(file);
  writeFileSync(file, '二');
  await runApart(file);
  assert.deepEqual(await versions(), {'说明.docx': 1, '说明（合同）.docx': 1});
});

test('一次选了几份内容一样的：只导入一份', async t => {
  const {d, preview, run} = await stage(t);
  const same = [d.source('a.pdf', '停车', '甲'), d.source('a.pdf', '停车', '乙'), d.source('b.pdf', '停车', '甲')];
  assert.deepEqual((await preview(...same)).files.map(file => file.kind), ['新的', '已有', '已有']);
  assert.deepEqual(await run(...same), [{name: 'a.pdf', result: '已导入', reason: null}, {name: 'a.pdf', result: '已有', reason: null},
    {name: 'b.pdf', result: '已有', reason: '内容和“a.pdf”一样'}]);
  assert.deepEqual([d.files(), d.count('material_versions')], [['a.pdf'], 1]);
});

test('导入后接着读，读完搜得到；原文件没有动过', async t => {
  const {d, library, run, settled} = await stage(t);
  const file = d.source('规划条件.pdf', '停车位 300 个');
  await run(file);
  await settled();
  const [{versions: [{sha256, pages}]}] = await d.list() as any;
  assert.deepEqual(pages, {state: '已读', unit: '页', count: 1});
  assert.equal(library.search('停车', [sha256]).hits.length, 1);
  assert.equal(readFileSync(file, 'utf8'), '停车位 300 个');
});

test('导入很多份时，隔一会儿交一批去读，不等全部导完', async t => {
  const {d, library, check} = await stage(t);
  const order: string[] = [];
  const client: Client = {call: (method, input) => {
    if (method === 'registerMaterial') order.push('登记');
    return d.member.call(method, input);
  }};
  const spied = {...library, enqueue: () => { order.push('去读'); }};
  const {runImport} = openImporter({workspace: d.workspace, client, library: spied, unfinished: openUnfinished(d.data)});
  const some = (...names: string[]) => check(names.map(name => d.source(name, name)));
  await runImport(d.project_id, await some('a.pdf', 'b.pdf', 'c.pdf'));
  assert.deepEqual(order.splice(0), ['登记', '登记', '登记', '去读', '去读', '去读']);
  const more = await some('d.pdf', 'e.pdf');
  let now = Date.now();
  t.mock.method(Date, 'now', () => now += 3000);
  await runImport(d.project_id, more);
  assert.deepEqual(order, ['登记', '去读', '登记', '去读']);
});

test('导入 20 个，第 7 个被别的程序占用：其余照常，列出这一个的原因', async t => {
  const {d, run} = await stage(t);
  const files = Array.from({length: 20}, (_, i) => d.source(`${i + 1}.pdf`, `内容 ${i + 1}`));
  const open = fs.open;
  t.mock.method(fs, 'open', async (file: string, ...rest: []) => {
    if (file === files[6]) throw Object.assign(new Error(`EBUSY: resource busy, open '${file}'`), {code: 'EBUSY'});
    return open(file, ...rest);
  });
  const results = await run(...files);
  assert.deepEqual(results.filter(item => item.result !== '已导入'), [{name: '7.pdf', result: '没导入',
    reason: '文件没有处理成。请关掉正在使用它的程序，检查能不能读写，再试一次。'}]);
  assert.equal((await d.list()).length, 19);
  assert.equal(d.files()!.length, 19);
});

test('导入中途崩溃再来一次：不重复登记，不多出文件', async t => {
  const {d, importer, check, versions} = await stage(t);
  const paths = [...Array.from({length: 5}, (_, i) => d.source(`${i + 1}.pdf`, `内容 ${i + 1}`)), d.source('1.pdf', '另外的', '合同')];
  const items = await check(paths, '另一份');
  assert.deepEqual(items.map(item => item.as), [...Array(5).fill('新的'), '另一份']);
  // 第三份和最后一份：文件复制好了，还没登记就断了
  for (const at of [3, 4]) {
    let left = at;
    const broken: Client = {call: async (method, input) => {
      if (method === 'registerMaterial' && --left <= 0) throw new ApiError('invalid', '操作没有完成，请再试一次。');
      return d.member.call(method, input);
    }};
    const results = await importer(broken).runImport(d.project_id, items);
    assert.ok(results.some(item => item.result === '没导入'));
  }
  const results = await importer().runImport(d.project_id, items);
  assert.ok(results.every(item => item.reason === null));
  const names = ['1.pdf', '1（合同）.pdf', '2.pdf', '3.pdf', '4.pdf', '5.pdf'];
  assert.deepEqual(d.files(), [...names].sort());
  assert.deepEqual(await versions(), Object.fromEntries(names.map(name => [name, 1])));
  assert.deepEqual((await importer().runImport(d.project_id, items)).map(item => item.result), Array(6).fill('已有'));
  assert.deepEqual([d.files()!.length, d.count('material_versions')], [6, 6]);
});

test('项目里的那份坏了或丢了，再导入一次原文件：补回来，接着读', async t => {
  const {d, library, run, settled} = await stage(t);
  const file = d.source('a.pdf', '停车');
  const [{versions: [{sha256}]}] = (await run(file), await d.list()) as any;
  await settled();
  for (const damage of [() => writeFileSync(path.join(d.materials, 'a.pdf'), '改过'), () => rmSync(path.join(d.materials, 'a.pdf'))]) {
    for (const name of d.files()!) rmSync(path.join(d.materials, name));
    writeFileSync(path.join(d.materials, 'a.pdf'), '停车');
    damage();
    assert.equal((await run(file))[0]!.result, '已有');
    assert.equal((await d.workspace.locate(d.project_id, '项目资料/a.pdf', sha256)).state, '正常');
  }
  assert.equal(library.about(d.project_id, sha256)!.state, '已读');
  assert.equal(d.count('material_versions'), 1);
});

for (const [how, move] of [
  ['挪进下一层', (materials: string) => {
    mkdirSync(path.join(materials, '来函'));
    return path.join(materials, '来函', 'a.pdf');
  }],
  ['改了名字', (materials: string) => path.join(materials, '规划条件.pdf')],
] as const) {
  test(`用户在“项目资料”里把文件${how}，再导入它：放回登记的位置，挪走的那份不动`, async t => {
    const {d, library, run, settled} = await stage(t);
    await run(d.source('a.pdf', '停车'));
    await settled();
    const moved = move(d.materials);
    renameSync(path.join(d.materials, 'a.pdf'), moved);
    assert.equal((await run(moved))[0]!.result, '已有');
    const [{rel_path, sha256}] = await d.list();
    assert.equal((await d.workspace.locate(d.project_id, rel_path, sha256)).state, '正常');
    assert.deepEqual([readFileSync(moved, 'utf8'), readFileSync(path.join(d.materials, 'a.pdf'), 'utf8')], ['停车', '停车']);
    assert.equal(d.count('material_versions'), 1);
    assert.equal(library.status().stopped, null);
  });
}

test('登记在下一层文件夹里的那份丢了：放回那个文件夹；那里有别的内容，就放在旁边，不盖掉', async t => {
  const {d, run} = await stage(t);
  const folder = path.join(d.materials, '来函');
  mkdirSync(folder);
  writeFileSync(path.join(folder, 'a.pdf'), '停车');
  await run(path.join(folder, 'a.pdf'));
  const [{rel_path, sha256}] = await d.list();
  assert.equal(rel_path, '项目资料/来函/a.pdf');
  const original = d.source('a.pdf', '停车');
  const found = async () => (await d.workspace.locate(d.project_id, rel_path, sha256)).state;

  rmSync(folder, {recursive: true});
  assert.deepEqual([(await run(original))[0]!.result, await found()], ['已有', '正常']);
  writeFileSync(path.join(folder, 'a.pdf'), '改过');
  assert.deepEqual([(await run(original))[0]!.result, await found()], ['已有', '正常']);
  assert.deepEqual(readdirSync(folder).sort(), ['a (2).pdf', 'a.pdf']);
  assert.equal(readFileSync(path.join(folder, 'a.pdf'), 'utf8'), '改过');
  assert.deepEqual(d.files(), ['来函'], '别处不多出文件');
});

test('放不回登记的位置：算没导入，说明要放到哪里', async t => {
  const {d, run} = await stage(t);
  const folder = path.join(d.materials, '来函');
  mkdirSync(folder);
  writeFileSync(path.join(folder, 'a.pdf'), '停车');
  await run(path.join(folder, 'a.pdf'));
  rmSync(folder, {recursive: true});
  writeFileSync(folder, '现在是一个文件');
  const [result] = await run(d.source('a.pdf', '停车'));
  assert.deepEqual(result, {name: 'a.pdf', result: '没导入',
    reason: '这份资料登记过，项目里的那份不见了或被改过，又放不回去。请自己把它放回项目文件夹的“项目资料/来函”里，名字用“a.pdf”。'});
  assert.deepEqual([d.files(), readFileSync(folder, 'utf8')], [['来函'], '现在是一个文件']);
});

test('已有的也说明再导入一次有没有用：丢了的补回来，没读完的再读；没有要做的是空的', async t => {
  const {d, preview, run, settled} = await stage(t);
  const {extracting} = d.reader;
  const [fine, lost, slow] = ['好的.pdf', '丢的.pdf', '慢的.pdf'].map(name => d.source(name, name));
  d.reader.extracting = async (file, name) => name === '慢的.pdf'
    ? {state: '读不了', unit: null, pages: [], reason: '读得太久，已经停下', retry: true} : extracting(file, name);
  await run(fine!, lost!, slow!);
  await settled();
  rmSync(path.join(d.materials, '丢的.pdf'));
  const repairs = async () => (await preview(fine!, lost!, slow!, d.source('新的.pdf', '新的'))).files.map(file => file.repair);
  assert.deepEqual(await repairs(), [null, '项目里的那份不见了或被改过，会补回来', '上次没有读完，会重新读', null]);
  d.reader.extracting = extracting;
  await run(fine!, lost!, slow!);
  await settled();
  assert.deepEqual(await repairs(), [null, null, null, null]);
});

test('一批里有新版，又有一份内容和它一样的：后一份是“已有”，不说项目里的那份不见了', async t => {
  const {d, preview, run} = await stage(t);
  const file = d.source('a.pdf', '停车');
  await run(file);
  writeFileSync(file, '停车 改过');
  const {files} = await preview(file, d.source('b.pdf', '停车 改过'));
  assert.deepEqual(files.map(item => [item.name, item.kind, item.existing, item.repair]),
    [['a.pdf', '新版', 'a.pdf', null], ['b.pdf', '已有', 'a.pdf', null]]);
});

test('项目文件夹不在：一份都不导入，说明原因，不另建空文件夹', async t => {
  const {d, run} = await stage(t);
  const file = d.source('a.pdf', '停车');
  renameSync(d.folder, `${d.folder}-拔了`);
  const [result] = await run(file);
  assert.equal(result!.result, '没导入');
  assert.match(result!.reason!, /移动硬盘/);
  assert.deepEqual([existsSync(d.folder), await d.list()], [false, []]);
});

test('只读的人不能导入，项目文件夹里不留文件；不是成员的看不到项目', async t => {
  const {d, importer, check} = await stage(t);
  const items = await check([d.source('a.pdf', '停车')]);
  await rejects(importer(d.viewer).runImport(d.project_id, items), 'forbidden');
  await rejects(importer(d.outsider).runImport(d.project_id, items), 'not_found');
  await rejects(importer(d.outsider).previewImport(d.project_id, [items[0]!.path]), 'not_found');
  assert.deepEqual(d.files(), []);
});

test('名字和文件夹名字都很长：“另一份”的名字缩短到能用', async t => {
  const {d, preview, run, runApart, versions} = await stage(t);
  const long = `${'长'.repeat(75)}.docx`;
  await run(d.source(long, '一', '甲'));
  const other = d.source(long, '二', '乙'.repeat(60));
  const [{other_name}] = (await preview(other)).files as [Preview];
  assert.match(other_name, /^长+…长{12}（乙{8}）\.docx$/);
  assert.ok(Buffer.byteLength(other_name) <= 240);
  assert.deepEqual(await runApart(other), [{name: other_name, result: '已导入', reason: null}]);
  assert.deepEqual(await versions(), {[long]: 1, [other_name]: 1});
  // 名字里省掉了字，认不准是不是同一份，再来就问用户
  writeFileSync(other, '二改过');
  assert.deepEqual((await preview(other)).files.map(file => [file.kind, file.existing]), [['同名', long]]);
});

test('两个长名字只有中间不一样，缩短后一样：不当成同一份，另存的名字也不一样', async t => {
  const {d, preview, run, runApart, versions} = await stage(t);
  const names = ['甲', '乙'].map(middle => `${'长'.repeat(61)}${middle}${'长'.repeat(13)}.docx`);
  await run(...names.map((name, i) => d.source(name, `原来 ${i}`, '来件')));
  const others = names.map((name, i) => d.source(name, `另外 ${i}`, '丙'.repeat(60)));
  const {files} = await preview(...others);
  assert.deepEqual(files.map(file => [file.kind, file.existing]), names.map(name => ['同名', name]));
  const apart = files.map(file => file.other_name);
  assert.equal(new Set(apart).size, 2);
  assert.deepEqual((await runApart(...others)).map(({name, result}) => [name, result]), apart.map(name => [name, '已导入']));
  assert.deepEqual(await versions(), Object.fromEntries([...names, ...apart].map(name => [name, 1])));
  // 一份一份导也一样：后来的那份不是前一份的新版
  writeFileSync(others[1]!, '另外 1 改过');
  assert.equal((await preview(others[1]!)).files[0]!.kind, '同名');
});

test('只缩短了文件夹的名字：还认得是同一份，是新版', async t => {
  const {d, preview, run, runApart} = await stage(t);
  const name = `${'长'.repeat(60)}.docx`;
  await run(d.source(name, '一'));
  const other = d.source(name, '二', '丙'.repeat(60));
  const kept = (await runApart(other))[0]!.name;
  assert.match(kept, /^长{60}（丙{8,29}）\.docx$/);
  writeFileSync(other, '二改过');
  assert.deepEqual((await preview(other)).files.map(file => [file.kind, file.existing]), [['新版', kept]]);
});

test('后缀写错、没读出来的：改对后缀再导入就按新的后缀读；资料的名字、编号和版本不变', async t => {
  const {d, library, preview, run, settled} = await stage(t);
  await run(d.source('规划条件.dwg', '停车位 300 个'));
  await settled();
  const [before] = await d.list();
  assert.equal(before.versions[0].pages.state, '未读');
  const right = d.source('规划条件.pdf', '停车位 300 个');
  const [file] = (await preview(right)).files;
  assert.deepEqual([file!.kind, file!.repair], ['已有', '原来的后缀读不出来，会按“.pdf”再读一次']);
  assert.deepEqual(await run(right), [{name: '规划条件.pdf', result: '已有', reason: '内容和“规划条件.dwg”一样'}]);
  await settled();
  const [after] = await d.list();
  assert.deepEqual([after.material_id, after.name, after.version, after.versions.length], [before.material_id, '规划条件.dwg', 1, 1]);
  assert.deepEqual(after.versions[0].pages, {state: '已读', unit: '页', count: 1});
  assert.equal(library.search('停车', [after.sha256]).hits.length, 1);
  assert.equal(library.nameFor(after.sha256, '规划条件.dwg'), '规划条件.pdf');
  assert.equal((await preview(right)).files[0]!.repair, null);

  // 重开不重读；取字的规则升级后，还记得按哪个后缀读
  library.close();
  d.reader.read.length = 0;
  const db = new DatabaseSync(d.textDb);
  db.prepare('UPDATE files SET rule_version = ?').run(EXTRACT_VERSION - 1);
  db.close();
  const again = d.open();
  again.resume();
  await until(() => again.search('停车', [after.sha256]).hits.length === 1 && again.status().waiting === 0);
  assert.deepEqual(d.reader.read, ['规划条件.pdf']);
});

test('还没轮到读就用对的后缀又导入一次：先按原来的读，读不出来再按新的', async t => {
  const {d, library, run, settled} = await stage(t);
  await run(d.source('规划条件.dwg', '停车'), d.source('规划条件.pdf', '停车'));
  await settled();
  assert.deepEqual(d.reader.read, ['规划条件.dwg', '规划条件.pdf']);
  const [{sha256}] = await d.list();
  assert.equal(library.search('停车', [sha256]).hits.length, 1);
});

test('同时导入两批：排队做，另一份的名字不会撞上', async t => {
  const {d, runApart, run, versions} = await stage(t);
  await run(d.source('说明.docx', '一', '甲'));
  await Promise.all([runApart(d.source('说明.docx', '二', '乙/合同')), runApart(d.source('说明.docx', '三', '丙/合同'))]);
  assert.deepEqual(await versions(), {'说明.docx': 1, '说明（合同）.docx': 1, '说明（合同 2）.docx': 1});
});

test('核对时打不开的文件照样列出来，导入时再说原因', async t => {
  const {d, preview, run} = await stage(t);
  await run(d.source('a.pdf', '停车', '甲'));
  const locked = d.source('b.pdf', '车库', '甲');
  const open = fs.open;
  t.mock.method(fs, 'open', async (file: string, ...rest: []) => {
    if (file === locked) throw Object.assign(new Error('EBUSY'), {code: 'EBUSY'});
    return open(file, ...rest);
  });
  assert.deepEqual(brief((await preview(locked)).files), [['b.pdf', '甲', '新的', null]]);
});

// ── 没导完的 ─────────────────────────────────────────

const never = new Promise<never>(() => {});
const rest = '应用正在关闭，这份还没有导入。';

test('关应用时做完手上这份就停；重开后不自己接着导，说接着才导；一份都不重复登记', async t => {
  const {d, importer, check, versions} = await stage(t);
  const items = await check(Array.from({length: 6}, (_, i) => d.source(`${i + 1}.pdf`, `内容 ${i + 1}`)));
  let registered = 0;
  const closing = importer({call: async (method, input) => {
    const value = await d.member.call(method, input);
    if (method === 'registerMaterial' && ++registered === 2) closing.stop();
    return value;
  }});
  const queued = [closing.runImport(d.project_id, items), closing.runImport(d.project_id, await check([d.source('后一批.pdf', '后一批')]))];
  const [first, second] = await Promise.all(queued);
  assert.deepEqual(first!.map(item => item.reason), [null, null, rest, rest, rest, rest]);
  assert.deepEqual(second, [{name: '后一批.pdf', result: '没导入', reason: rest}]);
  assert.deepEqual([d.files(), closing.left()], [['1.pdf', '2.pdf'], 5]);

  const again = importer();
  await again.tidyUp();
  assert.deepEqual(again.unfinishedImports(), [{project_id: d.project_id, files: 5, names: ['3.pdf', '4.pdf', '5.pdf']}]);
  assert.deepEqual(d.files(), ['1.pdf', '2.pdf'], '没说接着，就不动');
  // 连点两下，也只导一遍
  const [results, none] = await Promise.all([again.resumeImport(d.project_id, true), again.resumeImport(d.project_id, true)]);
  assert.deepEqual([results.length, results.every(item => item.result === '已导入'), none], [5, true, []]);
  assert.deepEqual(await versions(), Object.fromEntries([...items.map((_, i) => `${i + 1}.pdf`), '后一批.pdf'].map(name => [name, 1])));
  assert.deepEqual([again.unfinishedImports(), again.left(), importer().left()], [[], 0, 0]);
});

test('应用在中途没了：放进去还没登记的那份清掉；登记了还没记下的那份留着，接着导时算“已有”', async t => {
  for (const [dies, files, resumed] of [
    ['登记以前', ['1.pdf'], ['已导入', '已导入']],
    ['登记以后', ['1.pdf', '2.pdf'], ['已有', '已导入']],
  ] as const) {
    const {d, importer, check, versions} = await stage(t);
    const items = await check(['1', '2', '3'].map(name => d.source(`${name}.pdf`, `内容 ${name}`)));
    let calls = 0;
    const stuck = Promise.withResolvers<void>();
    // 第二份登记时，进程没了：后面的都不会再发生
    const dying = importer({call: async (method, input) => {
      if (method !== 'registerMaterial' || ++calls < 2) return d.member.call(method, input);
      if (dies === '登记以后') await d.member.call(method, input);
      stuck.resolve();
      return never;
    }});
    void dying.runImport(d.project_id, items);
    await stuck.promise;
    assert.deepEqual(d.files(), ['1.pdf', '2.pdf']);

    const again = importer();
    await again.tidyUp();
    assert.deepEqual(d.files(), files, dies);
    assert.deepEqual(again.unfinishedImports(), [{project_id: d.project_id, files: 2, names: ['2.pdf', '3.pdf']}]);
    assert.deepEqual((await again.resumeImport(d.project_id, true)).map(item => item.result), resumed);
    assert.deepEqual([d.files(), await versions()], [['1.pdf', '2.pdf', '3.pdf'], {'1.pdf': 1, '2.pdf': 1, '3.pdf': 1}]);
  }
});

test('补回丢了的那份时，复制到一半应用没了：半份也清掉', async t => {
  const {d, importer, run, check} = await stage(t);
  const file = d.source('a.pdf', '停车');
  await run(file);
  rmSync(path.join(d.materials, 'a.pdf'));
  const items = await check([file]);
  const noted = new Set<string>();
  const workspace: Workspace = {...d.workspace, restore: (project, source, rel_path, sha256, copying) =>
    d.workspace.restore(project, source, rel_path, sha256, copy => {
      noted.add(copy.rel_path);
      copying!(copy);
    })};
  const stuck = Promise.withResolvers<void>();
  const library: Library = {...d.open(), enqueue: () => {}, setOrigin: () => {}};
  // 补回去以后卡住，当作应用没了；半份由测试放回去
  const dying = openImporter({workspace: {...workspace, async locate(...input) {
    const found = await workspace.locate(...input);
    if (found.state !== '正常') return found;
    stuck.resolve();
    return never;
  }}, client: d.member, library, unfinished: openUnfinished(d.data)});
  void dying.runImport(d.project_id, items);
  await stuck.promise;
  const half = [...noted].find(name => name.endsWith('.tmp'))!;
  writeFileSync(path.join(d.folder, ...half.split('/')), '停');
  await importer().tidyUp();
  assert.deepEqual(d.files(), ['a.pdf'], '补好的那份登记过，留着');
});

test('应用在复制到一半时没了：半份清掉；清过以后，用户自己放进去的同一份不动；内容变了的也不动', async t => {
  const {d, importer, check} = await stage(t);
  const items = await check([d.source('a.pdf', '停车'), d.source('b.pdf', '车库')]);
  const half = '导入中-1-00000000-0000-0000-0000-000000000000.tmp';
  const crash = () => {
    const batch = openUnfinished(d.data).start(d.project_id, items);
    for (const [i, name] of [[0, half], [0, 'a.pdf'], [1, 'b.pdf']] as const) {
      batch.copying(i, {rel_path: `项目资料/${name}`, sha256: hash(i ? '车库' : '停车')});
    }
  };
  const put = (name: string, content: string) => writeFileSync(path.join(d.materials, name), content);
  crash();
  put(half, '停');
  put('a.pdf', '停车');
  put('b.pdf', '车库，用户后来改过');
  const again = importer();
  await again.tidyUp();
  assert.deepEqual(d.files(), ['b.pdf']);
  put('a.pdf', '停车');
  await importer().tidyUp();
  assert.deepEqual(d.files(), ['a.pdf', 'b.pdf']);
});

test('不接着导：清单扔掉；接着导时原来的文件不见了、改过了：说明是哪一份、为什么', async t => {
  const {d, importer, check} = await stage(t);
  const files = ['1', '2', '3'].map(name => d.source(`${name}.pdf`, `内容 ${name}`));
  const leave = async () => {
    const closing = importer();
    closing.stop();
    await closing.runImport(d.project_id, await check(files));
  };
  await leave();
  const thrown = importer();
  assert.deepEqual(await thrown.resumeImport(d.project_id, false), []);
  assert.deepEqual([thrown.unfinishedImports(), importer().unfinishedImports(), d.files()], [[], [], []]);

  await leave();
  rmSync(files[0]!);
  writeFileSync(files[1]!, '改过了');
  const again = importer();
  assert.deepEqual(await again.resumeImport('别的项目', true), []);
  assert.deepEqual(await again.resumeImport(d.project_id, true), [
    {name: '1.pdf', result: '没导入', reason: '没有导入：找不到这个文件。'},
    {name: '2.pdf', result: '没导入', reason: '核对以后这份文件又改过。请重新选一次。'},
    {name: '3.pdf', result: '已导入', reason: null}]);
  assert.deepEqual([again.unfinishedImports(), d.files()], [[], ['3.pdf']], '说过原因了，不再问');
});

test('清单存不进去：这一批不开始；清单坏了：不影响别的', async t => {
  const {d, importer, check} = await stage(t);
  const items = await check([d.source('a.pdf', '停车')]);
  const folder = path.join(d.data, 'importing');
  rmSync(folder, {recursive: true, force: true});
  writeFileSync(folder, '占着这个名字');
  assert.match((await rejects(importer().runImport(d.project_id, items), 'invalid')).message, /磁盘/);
  assert.deepEqual(d.files(), []);
  rmSync(folder);
  const kept = openUnfinished(d.data).start(d.project_id, items);
  kept.done(0);
  for (const [name, text] of [['坏的.jsonl', '{"project_id"'], ['空的.jsonl', ''], ['别的.txt', '']]) writeFileSync(path.join(folder, name!), text!);
  openUnfinished(d.data).start(d.project_id, items);
  const [cut] = readdirSync(folder).filter(name => name.length > 20 && !readFileSync(path.join(folder, name), 'utf8').includes('done'));
  appendFileSync(path.join(folder, cut!), '\n{"done":'); // 这一行写到一半
  assert.deepEqual(importer().unfinishedImports(), [{project_id: d.project_id, files: 1, names: ['a.pdf']}]);
});
