import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type {TestContext} from 'node:test';
import type {ApiError} from '../../src/core/errors.ts';
import {startCalculator} from '../../src/local/calculator.ts';
import type {CalculatorOptions} from '../../src/local/calculator.ts';
import {startChild} from '../../src/local/reader-process.ts';
import type {Files} from '../../src/things/thing.ts';
import {double} from '../fixtures/things/double.ts';
import {closersOf, fixtures, tempDir} from '../helpers.ts';

const script = path.join(fixtures, 'things', 'child.ts');

function open(t: TestContext, options: CalculatorOptions = {}) {
  const calculator = startCalculator({script, ...options});
  closersOf(t).push(calculator);
  return calculator;
}

function numbers(t: TestContext, content: string): Files {
  const file = path.join(tempDir(t).dir, '数.txt');
  writeFileSync(file, content);
  return {数: [{material_id: '甲', version: 1, name: '数.txt', path: file}], 备注: []};
}

// 报的错给人看：说中文，没有本机位置
async function fails(work: Promise<unknown>, message: RegExp, code = 'blocked'): Promise<ApiError> {
  const error = await work.then(() => assert.fail('应该报错'), (error: ApiError) => error);
  assert.equal(error.name, 'ApiError', error.stack);
  assert.equal(error.code, code);
  assert.match(error.message, message);
  assert.match(error.message, /^[^A-Za-z\\/]*。$/);
  return error;
}

test('在单独的进程里先认一遍、再算，和直接算一样', async t => {
  const files = numbers(t, '3\n约4\n');
  const calculator = open(t);
  assert.deepEqual(await calculator.look('k-double', files, {}), await double.look(files, {}));
  const run = await calculator.run('k-double', files, {约数: '算'});
  assert.deepEqual(run, await double.run(files, {约数: '算'}));
  assert.equal(run.headline, '2 个数，翻倍后一共 14');
});

test('算的那件事自己说的原因照样给人看；意料外的错只说没算成，原因写进日志', async t => {
  const troubles: unknown[] = [];
  const calculator = open(t, {onTrouble: trouble => { troubles.push(trouble); }});
  await fails(calculator.look('k-double', numbers(t, '看不懂'), {}), /^第 1 行看不懂，请改好再放进来。$/, 'invalid');
  assert.deepEqual(troubles, []);
  await fails(calculator.run('k-double', numbers(t, '报错'), {}), /没有算成/);
  const [trouble] = troubles as any[];
  assert.deepEqual([trouble.name, trouble.code], ['Error', 'EIO']);
  assert.match(trouble.stack, /double\.ts:\d+/);
  assert.equal((await calculator.look('k-double', numbers(t, '1'), {})).found.count, 1, '后面的照常');
});

test('结果、报错里带着本机位置的不收', async t => {
  const calculator = open(t);
  await fails(calculator.run('k-double', numbers(t, '带位置'), {}), /没有算成/);
  await fails(calculator.run('k-double', numbers(t, '报错带位置'), {}), /没有算成/);
});

test('算到一半进程没了：说没算成，后面的照常', async t => {
  const calculator = open(t);
  const [first, second] = [calculator.run('k-double', numbers(t, '没了'), {}), calculator.run('k-double', numbers(t, '5'), {})];
  await fails(first, /没有算成/);
  assert.equal((await second).headline, '1 个数，翻倍后一共 10');
});

test('算得太久：停下，说明原因；卡死的也停得下来', async t => {
  const calculator = open(t, {timeoutMs: 300});
  const [first, second] = [calculator.run('k-double', numbers(t, '卡住'), {}), calculator.look('k-double', numbers(t, '5'), {})];
  await fails(first, /太久/);
  assert.equal((await second).found.count, 1);
});

test('中途不要了：正在算的马上停，排着队的不再算，别的照常', async t => {
  const calculator = open(t);
  const [now, later, done] = [new AbortController(), new AbortController(), new AbortController()];
  const running = calculator.run('k-double', numbers(t, '卡住'), {}, now.signal);
  const waiting = calculator.run('k-double', numbers(t, '1'), {}, later.signal);
  const next = calculator.run('k-double', numbers(t, '2'), {}, done.signal);
  later.abort();
  assert.deepEqual((await fails(waiting, /已经停下/)).details, {stopped: true});
  setTimeout(() => now.abort(), 100);
  assert.deepEqual((await fails(running, /已经停下/)).details, {stopped: true});
  assert.equal((await next).headline, '1 个数，翻倍后一共 4');
  done.abort(); // 算完了再停，没有影响
  await fails(calculator.run('k-double', numbers(t, '1'), {}, now.signal), /已经停下/);
  assert.equal((await calculator.run('k-double', numbers(t, '3'), {})).headline, '1 个数，翻倍后一共 6');
});

test('进程开不起来：说明要怎么办', async t => {
  await fails(open(t, {script: path.join(fixtures, '没有这个.ts')}).look('k-double', numbers(t, '1'), {}), /没有启动/);
  await fails(open(t, {start: () => { throw new Error('refused'); }}).look('k-double', numbers(t, '1'), {}), /没有启动/);
});

test('闲久了自己关掉，再用时重新开', async t => {
  let started = 0;
  const calculator = open(t, {idleMs: 1, start: script => {
    started++;
    return startChild(script);
  }});
  for (let round = 0; round < 2; round++) {
    await calculator.look('k-double', numbers(t, '1'), {});
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.equal(started, 2);
});

test('关掉时，没算完的说明已经关了；关了以后不再算', async t => {
  const calculator = open(t);
  const pending = ['卡住', '1'].map(content => fails(calculator.run('k-double', numbers(t, content), {}), /已经关了/));
  await calculator.close();
  await Promise.all(pending);
  await fails(calculator.look('k-double', numbers(t, '1'), {}), /已经关了/);
});

test('应用自己的计算进程开得起来', async t => {
  const calculator = startCalculator();
  closersOf(t).push(calculator);
  // 名单里还没有这一件，所以算不成；开不起来的话，说的是“没有启动”
  await fails(calculator.look('没有这件事', numbers(t, '1'), {}), /没有算成/);
});
