import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startEngine } from '../src/engine.mjs';
import { startToolServer } from '../src/tool-server.mjs';
import { startFakeModel } from './fake-model.mjs';

const callSaveDraft = {
  type: 'function_call', call_id: 'c1', name: 'save_draft', namespace: 'mcp__ki', arguments: '{"code":"K7"}',
};
const say = text => ({ type: 'message', role: 'assistant', id: 'msg_1', content: [{ type: 'output_text', text }] });
const INSTRUCTIONS = '你是建筑设计助手。';

// 起一套假模型、工具服务和引擎，跑一轮
async function runTurn(t, steps, { subdir = '', timeoutMs = 30_000 } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'ki-engine-'));
  let model, tools, engine;
  t.after(async () => {
    await engine?.stop();
    await tools?.close();
    await model?.close();
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const home = join(root, subdir, 'home');
  const cwd = join(root, subdir, 'work');
  await mkdir(cwd, { recursive: true });
  model = await startFakeModel(steps);
  tools = await startToolServer();
  engine = await startEngine({ home, cwd, accessToken: 'test-token', tools, baseUrl: model.baseUrl });
  const threadId = await engine.newThread({ model: 'gpt-6.1-sol', instructions: INSTRUCTIONS });
  const result = await engine.run(threadId, '存一下 K7', { timeoutMs });
  return { model, tools, result };
}

function assertToolCalled({ tools, result }) {
  assert.equal(result.status, 'completed');
  assert.equal(result.text, '完成');
  assert.equal(result.errorCode, null);
  assert.ok(result.usage);
  assert.deepEqual(tools.calls, [{ code: 'K7' }]);
}

test('模型能调到项目工具', async t => {
  assertToolCalled(await runTurn(t, [callSaveDraft, say('完成')]));
});

test('工具服务拒绝没有凭证的请求', async t => {
  const tools = await startToolServer();
  t.after(() => tools.close());
  assert.equal((await fetch(tools.url, { method: 'POST', body: '{}' })).status, 401);
  const wrong = { authorization: 'Bearer wrong' };
  assert.equal((await fetch(tools.url, { method: 'POST', body: '{}', headers: wrong })).status, 401);
});

test('目录含中文和空格时照常启动', async t => {
  const run = await runTurn(t, [callSaveDraft, say('完成')], { subdir: join('临时 目录', '张三') });
  assertToolCalled(run);
  assert.match(JSON.stringify(run.model.requests[0].input), /张三/);
});

test('用自己的基础提示，不带 Codex 默认提示', async t => {
  const { model } = await runTurn(t, [say('完成')]);
  // 基础提示在请求里是一条 developer 消息
  const texts = model.requests[0].input.flatMap(item => item.content ?? []).map(part => part.text);
  assert.ok(texts.includes(INSTRUCTIONS));
  assert.doesNotMatch(JSON.stringify(model.requests[0]), /You are Codex/);
});

test('额度用完时给出错误代码和原始说明', async t => {
  const limit = { httpStatus: 429, body: { error: { type: 'usage_limit_reached', message: 'limit' } } };
  const { result } = await runTurn(t, [limit]);
  assert.equal(result.status, 'failed');
  assert.equal(result.errorCode, 'usageLimitExceeded');
  assert.equal(typeof result.errorMessage, 'string');
});

test('模型一直不回时按时返回超时', async t => {
  const { result } = await runTurn(t, [{ hang: true }], { timeoutMs: 1000 });
  assert.equal(result.status, 'timeout');
});
