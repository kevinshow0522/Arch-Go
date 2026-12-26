import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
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
async function runTurn(t, steps, { subdir = '', timeoutMs = 30_000, input = '存一下 K7', fakeProfile = false, ...options } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'ki-engine-'));
  if (fakeProfile) await useFakeProfile(t, join(root, 'profile'));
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
  engine = await startEngine({ home, cwd, accessToken: 'test-token', tools, baseUrl: model.baseUrl, ...options });
  const threadId = await engine.newThread({ model: 'gpt-6.1-sol', instructions: INSTRUCTIONS });
  const result = await engine.run(threadId, input, { timeoutMs });
  return { model, tools, result, engine, threadId };
}

const PROFILE_SKILLS = ['zz-agents-skill', 'zz-codex-skill'];

// 造一个放了个人技能的用户目录，并让本进程的 HOME、USERPROFILE 指过去
async function useFakeProfile(t, profile) {
  for (const [dir, name] of [['.agents', PROFILE_SKILLS[0]], ['.codex', PROFILE_SKILLS[1]]]) {
    const folder = join(profile, dir, 'skills', name);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: 说明-${name}\n---\n正文-${name}\n`);
  }
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, { HOME: profile, USERPROFILE: profile });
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

test('请求里没有用户目录里的技能，也没有自带技能', async t => {
  const { model } = await runTurn(t, [say('完成')], { fakeProfile: true });
  const request = JSON.stringify(model.requests[0]);
  for (const name of [...PROFILE_SKILLS, 'imagegen', 'openai-docs', 'skill-creator', 'skill-installer']) {
    assert.ok(!request.includes(name), `请求里出现了技能 ${name}`);
  }
});

test('点名用户目录里的技能也读不到内容', async t => {
  const input = PROFILE_SKILLS.map(name => `$${name}`).join(' ');
  const { model } = await runTurn(t, [say('完成')], { fakeProfile: true, input });
  const request = JSON.stringify(model.requests[0]);
  for (const name of PROFILE_SKILLS) {
    assert.ok(!request.includes(`正文-${name}`), `技能正文进了请求 ${name}`);
  }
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
  assert.equal(result.errorMessage, null); // 引擎没报原因
});

test('超时后在同一会话再跑一轮，拿到的是新一轮的结果', async t => {
  const steps = [{ hang: true }, say('第二轮')];
  const { result, engine, threadId } = await runTurn(t, steps, { timeoutMs: 1000 });
  assert.equal(result.status, 'timeout');
  const next = await engine.run(threadId, '再来', { timeoutMs: 15_000 });
  assert.equal(next.status, 'completed');
  assert.equal(next.text, '第二轮');
});

test('工具不在请求里、要在脚本里调用时，也能调到', async t => {
  const callInScript = {
    type: 'custom_tool_call', call_id: 'c1', namespace: 'functions', name: 'exec',
    input: 'await tools.mcp__ki__save_draft({ code: "K7" })',
  };
  const run = await runTurn(t, [callInScript, say('完成')]);
  assertToolCalled(run);
  // 多数真实模型只看到有 mcp__ki 这组工具，看不到 save_draft 本身
  const request = JSON.stringify(run.model.requests[0]);
  assert.match(request, /mcp__ki/);
  assert.doesNotMatch(request, /save_draft/);
});

// 假代理：记下要连哪里，一律回 502
async function startProxy(t) {
  const seen = [];
  const proxy = createServer((request, response) => {
    seen.push(request.url);
    response.writeHead(502).end();
  });
  proxy.on('connect', (request, socket) => {
    seen.push(request.url);
    socket.on('error', () => {});
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  t.after(() => {
    proxy.closeAllConnections();
    proxy.close();
  });
  const url = `http://127.0.0.1:${proxy.address().port}`;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/_proxy$/i.test(key)));
  return { seen, env: { ...env, HTTPS_PROXY: url, HTTP_PROXY: url } };
}

test('设了代理时，本机的模型和工具服务不走代理', async t => {
  const { seen, env } = await startProxy(t);
  assertToolCalled(await runTurn(t, [callSaveDraft, say('完成')], { env }));
  assert.deepEqual(seen, []);
});

test('设了代理时，外面的模型走代理；连不上时超时结果带着原因', async t => {
  const { seen, env } = await startProxy(t);
  // .invalid 域名永远解析不到，代理设置失效时也不会连到任何真实服务器
  const { result } = await runTurn(t, [], { env, baseUrl: 'https://model.example.invalid/v1', timeoutMs: 10_000 });
  assert.deepEqual([...new Set(seen)], ['model.example.invalid:443']);
  assert.equal(result.status, 'timeout');
  assert.match(result.errorMessage, /Connection failed/);
});
