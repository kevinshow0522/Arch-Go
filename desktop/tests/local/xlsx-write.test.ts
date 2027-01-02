import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {strFromU8, unzipSync} from 'fflate';
import type {ApiError} from '../../src/core/errors.ts';
import {extractFile} from '../../src/local/extract/index.ts';
import {writeXlsx} from '../../src/local/xlsx-write.ts';
import type {Cell, Sheet} from '../../src/local/xlsx-write.ts';
import {tempDir} from '../helpers.ts';

const sheet = (rows: Cell[][], change: Partial<Sheet> = {}): Sheet => ({name: '房间', rows, ...change,
  columns: change.columns ?? [{title: '房间', width: 20, kind: '文字'}, {title: '面积', width: 12, kind: '数字'}, {title: '日期', width: 14, kind: '日期'}]});

async function write(t: TestContext, sheets: Sheet[]) {
  const file = path.join(tempDir(t).dir, '导出.xlsx');
  await writeXlsx(file, sheets);
  const {pages} = await extractFile(file, '导出.xlsx');
  const parts = Object.fromEntries(Object.entries(unzipSync(readFileSync(file))).map(([name, data]) => [name, strFromU8(data)]));
  return {file, pages, lines: pages[0]!.text.split('\n'), xml: parts['xl/worksheets/sheet1.xml']!, parts};
}

test('导出的表再读回来一样：数字两位小数，日期是日期，空格子是空的', async t => {
  const {pages, lines, xml} = await write(t, [
    sheet([['门厅', 36.5, '2026-03-01'], ['会议室', 128, null], [null, -0.126, '1900-03-01']]),
    sheet([['第二张', 1, null]], {name: '说明'}),
  ]);
  assert.deepEqual(pages.map(page => page.label), ['工作表 房间', '工作表 说明']);
  assert.deepEqual(lines, ['第1行\t房间\t面积\t日期', '第2行\t门厅\t36.50\t2026-03-01', '第3行\t会议室\t128.00', '第4行\t\t-0.13\t1900-03-01']);
  assert.match(xml, /<c r="B2"[^>]*><v>36.5<\/v>/, '存的是原来的数，不是四舍五入以后的');
  assert.match(xml, /<c r="C2"[^>]*><v>46082<\/v>/);
  assert.match(xml, /<c r="C4"[^>]*><v>61<\/v>/);
});

test('公式和算好的值都存着', async t => {
  const {lines, xml} = await write(t, [sheet([['甲', 1.5, null], ['乙', 2, null], ['合计', {formula: '=SUM(B2:B3)', value: 3.5}, null]])]);
  assert.match(xml, /<c r="B4"[^>]*><f>SUM\(B2:B3\)<\/f><v>3.5<\/v><\/c>/);
  assert.equal(lines[3], '第4行\t合计\t3.50');
});

test('以 = + - @ 开头的文字还是文字，写在数字列、日期列里也是', async t => {
  const texts = ['=1+1', '+1', '-1', '@甲', '=HYPERLINK("http://例子","点我")'];
  const {lines, xml} = await write(t, [sheet(texts.map(text => [text, text, text]))]);
  assert.deepEqual(lines.slice(1), texts.map((text, index) => `第${index + 2}行\t${text}\t${text}\t${text}`));
  assert.ok(!xml.includes('<f>'));
  assert.equal(xml.match(/ t="inlineStr"/g)!.length, 3 + 15);
});

test('文字列里的数不加小数，比如第几页、几间', async t => {
  const {lines} = await write(t, [sheet([[12, 12, null]])]);
  assert.equal(lines[1], '第2行\t12\t12.00');
});

test('不是日期的写成文字；算不出来的数写成错误，不写成 0', async t => {
  const {lines} = await write(t, [sheet([['甲', NaN, '2026-02-30'], ['乙', Infinity, '去年'], ['丙', null, '1899-01-01'],
    ['丁', {formula: 'B2/0', value: NaN}, null]])]);
  assert.deepEqual(lines.slice(1), ['第2行\t甲\t#NUM!\t2026-02-30', '第3行\t乙\t#NUM!\t去年', '第4行\t丙\t\t1899-01-01', '第5行\t丁\t#NUM!']);
});

test('特别的字：尖括号、引号、表情照样；不能写进去的字符去掉；太长的截断', async t => {
  const long = '长'.repeat(40_000);
  const {lines, xml, parts} = await write(t, [sheet([['<a> & "b"', null, null], ['甲\0\x07\x0b\uffff乙\ud800', null, null], ['😀', null, null],
    ['_x000D_', null, null], ['第一行\r\n第二行', null, null], ['  两头有空格  ', null, null], [long, null, null]], {name: '甲&<乙>'})]);
  assert.deepEqual(lines.slice(1, 6), ['第2行\t<a> & "b"', '第3行\t甲乙\ufffd', '第4行\t😀', '第5行\t_x000D_', '第6行\t第一行 第二行']);
  assert.match(xml, /第一行\n第二行/);
  assert.match(xml, /<t xml:space="preserve">  两头有空格  <\/t>/);
  assert.equal(lines[7]!.length, '第8行\t'.length + 32_767);
  assert.match(parts['xl/workbook.xml']!, /name="甲&amp;&lt;乙&gt;"/);
});

test('标题一行加粗，往下翻时不动；列宽照写的；字体是每台 Windows 都有的', async t => {
  const {xml, parts} = await write(t, [sheet([['甲', 1, null]])]);
  assert.match(xml, /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/);
  assert.match(xml, /<col min="1" max="1" width="20" customWidth="1"\/><col min="2" max="2" width="12"/);
  const styles = parts['xl/styles.xml']!;
  const fonts = [...styles.matchAll(/<font>.*?<\/font>/g)].map(match => match[0]);
  assert.ok(fonts.every(font => font.includes('微软雅黑')));
  const header = Number(/<c r="A1" s="(\d+)"/.exec(xml)![1]);
  const xf = [...styles.slice(styles.indexOf('<cellXfs')).matchAll(/<xf [^>]*fontId="(\d+)"/g)][header]!;
  assert.match(fonts[Number(xf[1])]!, /<b\/>/);
});

test('附注写在表的下面，隔一行', async t => {
  const {lines} = await write(t, [sheet([['甲', 1, null]], {note: '单位：平方米\n=不是公式'})]);
  assert.deepEqual(lines.slice(1), ['第2行\t甲\t1.00', '第4行\t单位：平方米', '第5行\t=不是公式']);
});

test('工作表的名字：不让用的字符换掉，太长的截短，重名的加上编号', async t => {
  const names = ['甲/乙:[丙]?*\\', '房间', '房间', 'ABC', 'abc', '长'.repeat(40), '长'.repeat(50), '', "'引号'"];
  const {pages} = await write(t, names.map(name => sheet([['甲', 1, null]], {name})));
  const found = pages.map(page => page.label.replace('工作表 ', ''));
  assert.deepEqual(found, ['甲_乙__丙____', '房间', '房间 (2)', 'ABC', 'abc (2)', '长'.repeat(31), `${'长'.repeat(27)} (2)`, '表', '引号']);
});

const busy = (code: string) => Object.assign(new Error(`${code}: 某个路径`), {code});

test('目标文件正被 Excel 打开：说明原因，原来那份没动，也不留半个文件', async t => {
  const {dir} = tempDir(t);
  const file = path.join(dir, '导出.xlsx');
  writeFileSync(file, '原来的');
  for (const code of ['EBUSY', 'EPERM', 'EACCES']) {
    const rename = t.mock.method(fs, 'rename', async () => { throw busy(code); });
    await assert.rejects(writeXlsx(file, [sheet([])]), (error: ApiError) => {
      assert.equal(error.code, 'blocked');
      assert.match(error.message, /可能正在 Excel 里打开着/);
      assert.ok(!error.message.includes(dir) && !error.message.includes(code));
      return true;
    });
    rename.mock.restore();
    assert.equal(readFileSync(file, 'utf8'), '原来的');
    assert.deepEqual(readdirSync(dir), ['导出.xlsx']);
  }
});

test('一时被占着，过一会儿就好了的，照样导出', async t => {
  const file = path.join(tempDir(t).dir, '导出.xlsx');
  const real = fs.rename;
  let tries = 0;
  t.mock.method(fs, 'rename', (...args: Parameters<typeof real>) => ++tries === 1 ? Promise.reject(busy('EBUSY')) : real(...args));
  await writeXlsx(file, [sheet([])]);
  assert.ok(existsSync(file));
});

test('没有原来那份、或者不是被占着的，不说 Excel 的事，说真的原因', async t => {
  const {dir} = tempDir(t);
  const [fresh, old] = [path.join(dir, '新的.xlsx'), path.join(dir, '原来的.xlsx')];
  writeFileSync(old, '原来的');
  for (const [file, code, message] of [[fresh, 'EPERM', /没有导出/], [old, 'EIO', /没有导出/], [old, 'ENOSPC', /硬盘满了/], [old, 'ENOENT', /没有导出/]] as const) {
    const rename = t.mock.method(fs, 'rename', async () => { throw busy(code); });
    await assert.rejects(writeXlsx(file, [sheet([])]), (error: ApiError) => {
      assert.equal(error.code, 'blocked');
      assert.match(error.message, message);
      assert.doesNotMatch(error.message, /Excel|[a-z\\/]{3,}/i);
      return true;
    });
    rename.mock.restore();
  }
  assert.deepEqual([readdirSync(dir), readFileSync(old, 'utf8')], [['原来的.xlsx'], '原来的']);
});

test('改名以前，内容先真的写进硬盘：刚换掉就断电，也不会两份都没了', async t => {
  const steps: unknown[] = [];
  const {writeFile, rename} = fs;
  t.mock.method(fs, 'writeFile', (...args: Parameters<typeof writeFile>) => {
    steps.push(args[2]);
    return writeFile(...args);
  });
  t.mock.method(fs, 'rename', (...args: Parameters<typeof rename>) => {
    steps.push('改名');
    return rename(...args);
  });
  await writeXlsx(path.join(tempDir(t).dir, '导出.xlsx'), [sheet([])]);
  assert.deepEqual(steps, [{flag: 'wx', flush: true}, '改名']);
});

test('文件夹不在了、不让写、硬盘满了：说明原因，不带路径', async t => {
  const {dir} = tempDir(t);
  for (const [code, message] of [['ENOENT', /文件夹/], ['EACCES', /文件夹/], ['ENOSPC', /满了/]] as const) {
    const writeFile = t.mock.method(fs, 'writeFile', async () => { throw busy(code); });
    await assert.rejects(writeXlsx(path.join(dir, '导出.xlsx'), [sheet([])]), (error: ApiError) => {
      assert.equal(error.code, 'blocked');
      assert.match(error.message, message);
      assert.ok(!/[a-z\\/]{3,}/i.test(error.message));
      return true;
    });
    writeFile.mock.restore();
  }
  assert.deepEqual(readdirSync(dir), []);
  const folder = path.join(dir, '占着名字的文件夹.xlsx');
  mkdirSync(path.join(folder, '里面'), {recursive: true});
  await assert.rejects(writeXlsx(folder, [sheet([])]), {name: 'ApiError', code: 'blocked', message: /^没有导出/}); // 在 Windows 上报的是 EPERM，也不是 Excel 占着
  assert.deepEqual(readdirSync(dir), ['占着名字的文件夹.xlsx']);
});

test('盖掉原来的一份', async t => {
  const {file} = await write(t, [sheet([['旧的', 1, null]])]);
  await writeXlsx(file, [sheet([['新的', 2, null]])]);
  assert.match((await extractFile(file, '导出.xlsx')).pages[0]!.text, /新的\t2\.00/);
});

// Excel 打开文件时只让别人读。在真的 Windows 上占住它试一次
test('Windows 上文件真的被占着：说明原因，原来那份没动', {skip: process.platform !== 'win32'}, async t => {
  const {dir, closers} = tempDir(t);
  const file = path.join(dir, '导出.xlsx');
  writeFileSync(file, '原来的');
  const holder = spawn('powershell', ['-NoProfile', '-Command',
    "$f = [IO.File]::Open($env:HELD, 'Open', 'ReadWrite', 'Read'); Write-Output held; [Console]::In.ReadLine() | Out-Null; $f.Close()"],
  {env: {...process.env, HELD: file}, stdio: ['pipe', 'pipe', 'ignore']});
  const exit = once(holder, 'exit');
  closers.push({close: async () => {
    holder.stdin.end('\n');
    await exit;
  }});
  await once(holder.stdout, 'data');
  await assert.rejects(writeXlsx(file, [sheet([])]), {name: 'ApiError', code: 'blocked', message: /可能正在 Excel 里打开着/});
  assert.equal(readFileSync(file, 'utf8'), '原来的');
  assert.deepEqual(readdirSync(dir), ['导出.xlsx']);
});
