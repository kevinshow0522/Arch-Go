import assert from 'node:assert/strict';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {ApiError} from '../../src/core/errors.ts';
import type {Client} from '../../src/core/service.ts';
import {openImporter} from '../../src/local/import.ts';
import type {Preview} from '../../src/local/import.ts';
import {rejects} from '../helpers.ts';
import {desk, until} from './desk.ts';

async function stage(t: TestContext) {
  const d = await desk(t);
  const library = d.open();
  const importer = (client: Client = d.member) => openImporter({workspace: d.workspace, client, library});
  const {previewImport, runImport} = importer();
  const as = (choice: '新版' | '另一份') => (...paths: string[]) => runImport(d.project_id, paths.map(file => ({path: file, as: choice})));
  return {
    d, library, importer,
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
  const again = openImporter({workspace: d.workspace, client: d.member, library: d.open()});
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
  const {d, library} = await stage(t);
  const order: string[] = [];
  const client: Client = {call: (method, input) => {
    if (method === 'registerMaterial') order.push('登记');
    return d.member.call(method, input);
  }};
  const spied = {...library, enqueue: () => { order.push('去读'); }};
  const {runImport} = openImporter({workspace: d.workspace, client, library: spied});
  const items = ['a.pdf', 'b.pdf', 'c.pdf'].map(name => ({path: d.source(name, name), as: '新版' as const}));
  await runImport(d.project_id, items);
  assert.deepEqual(order.splice(0), ['登记', '登记', '登记', '去读', '去读', '去读']);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now += 3000);
  await runImport(d.project_id, ['d.pdf', 'e.pdf'].map(name => ({path: d.source(name, name), as: '新版' as const})));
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
  const {d, importer, versions} = await stage(t);
  const paths = [...Array.from({length: 5}, (_, i) => d.source(`${i + 1}.pdf`, `内容 ${i + 1}`)), d.source('1.pdf', '另外的', '合同')];
  const items = paths.map((file, i) => ({path: file, as: i === 5 ? '另一份' as const : '新版' as const}));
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
  assert.equal(library.about(sha256)!.state, '已读');
  assert.equal(d.count('material_versions'), 1);
});

test('登记在下一层文件夹里的那份丢了：补不回原处，说明怎么办', async t => {
  const {d, run} = await stage(t);
  const inside = path.join(d.materials, '来函', 'a.pdf');
  mkdirSync(path.dirname(inside));
  writeFileSync(inside, '停车');
  assert.equal((await run(inside))[0]!.result, '已导入');
  assert.equal((await d.list())[0].rel_path, '项目资料/来函/a.pdf');
  rmSync(inside);
  const [result] = await run(d.source('a.pdf', '停车'));
  assert.equal(result!.result, '没导入');
  assert.match(result!.reason!, /“来函”/);
  assert.deepEqual(d.files(), ['来函'], '不留下没登记的文件');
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
  const {d, importer} = await stage(t);
  const items = [{path: d.source('a.pdf', '停车'), as: '新版' as const}];
  await rejects(importer(d.viewer).runImport(d.project_id, items), 'forbidden');
  await rejects(importer(d.outsider).runImport(d.project_id, items), 'not_found');
  await rejects(importer(d.outsider).previewImport(d.project_id, [items[0]!.path]), 'not_found');
  assert.deepEqual(d.files(), []);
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
