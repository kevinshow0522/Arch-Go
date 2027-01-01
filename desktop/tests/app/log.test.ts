// 日志：去掉位置、令牌和资料内容，只留 7 天
import assert from 'node:assert/strict';
import {mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {clean, openLog} from '../../src/app/log.ts';
import {ApiError} from '../../src/core/errors.ts';
import {tempDir} from '../helpers.ts';

test('写之前去掉路径、令牌和资料内容', t => {
  const folder = path.join(tempDir(t).dir, 'logs');
  const log = openLog(folder);
  const token = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.c2lnbmF0dXJlLWhlcmU';
  const at = path.join(folder, '项目 甲', '规划条件.pdf');
  const error = Object.assign(new TypeError(`停车不少于 300 个 ${at} ${token}`), {code: 'ENOENT', path: at});
  log.error('pageImage 出了意外的错', error);
  log.note(`开在 ${at}`);
  log.note(`令牌 ${token}`);
  log.error('怪的', '停车不少于 300 个');
  log.error('空的', null);
  const [name] = readdirSync(folder);
  const text = readFileSync(path.join(folder, name!), 'utf8');
  for (const bad of ['停车', '300', '规划条件', folder, token, 'eyJ']) assert.ok(!text.includes(bad), `写进了 ${bad}：${text}`);
  const lines = text.trimEnd().split('\n');
  assert.equal(lines.length, 5);
  assert.match(lines[0]!, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} pageImage 出了意外的错：TypeError ENOENT log\.test\.ts:\d+/);
});

test('自己写的说明照写，位置还是去掉', t => {
  const folder = path.join(tempDir(t).dir, 'logs');
  const log = openLog(folder);
  log.error('没有打开成功', new ApiError('invalid', '项目库是更新的应用建的。'));
  log.error('没有打开成功', new ApiError('invalid', `打不开 ${folder}`));
  const text = readFileSync(path.join(folder, readdirSync(folder)[0]!), 'utf8');
  assert.match(text, /没有打开成功：invalid 项目库是更新的应用建的。\n/);
  assert.match(text, /没有打开成功：invalid 打不开 \[位置\]\n/);
});

test('Windows、网络盘和网址写法的位置也去掉', () => {
  for (const place of ['C:\\Users\\周宁\\项目 甲\\规划条件.pdf', 'd:/资料/a.pdf', '\\\\服务器\\共享\\a.pdf', 'file:///C:/a%20b.pdf', '/home/某人/a.pdf']) {
    assert.equal(clean(`打不开 ${place}`), '打不开 [位置]');
    assert.equal(clean(`打不开“${place}”，再试`), '打不开“[位置]”，再试');
  }
  assert.equal(clean('runImport 没有做成：blocked，3/4'), 'runImport 没有做成：blocked，3/4');
});

test('一天一个文件，留 7 天，别的文件不动', t => {
  const folder = path.join(tempDir(t).dir, 'logs');
  mkdirSync(folder);
  for (const name of ['2026-12-20.log', '2026-12-25.log', '2026-12-26.log', '2026-12-31.log', '别的.txt']) writeFileSync(path.join(folder, name), '');
  let now = new Date(2027, 0, 1, 23, 59);
  const log = openLog(folder, () => now);
  log.note('打开');
  assert.deepEqual(readdirSync(folder).sort(), ['2026-12-26.log', '2026-12-31.log', '2027-01-01.log', '别的.txt'].sort());
  now = new Date(2027, 0, 2, 0, 1);
  log.note('过了一天还开着');
  assert.deepEqual(readdirSync(folder).sort(), ['2026-12-31.log', '2027-01-01.log', '2027-01-02.log', '别的.txt'].sort());
});

test('写不了日志也不报错', t => {
  const file = path.join(tempDir(t).dir, 'logs');
  writeFileSync(file, '占着这个名字');
  openLog(file).note('打开');
});
