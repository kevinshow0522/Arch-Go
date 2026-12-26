import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startEngine } from '../src/engine.mjs';
import { startToolServer } from '../src/tool-server.mjs';
import { startFakeModel } from './fake-model.mjs';
import { startLooseEngine } from './loose-engine.mjs';

const INSTRUCTIONS = '你是建筑设计助手。';
const say = text => ({ type: 'message', role: 'assistant', id: 'msg_1', content: [{ type: 'output_text', text }] });
const script = input => ({ type: 'custom_tool_call', namespace: 'functions', name: 'exec', input });
const collaborate = (name, args) => ({
  type: 'function_call', namespace: 'collaboration', name, arguments: JSON.stringify(args), encrypted_function_args: [],
});
const addFilePatch = path => `*** Begin Patch\n*** Add File: ${path}\n+x\n*** End Patch\n`;
// bash 和 PowerShell 都认的写法
const writeCommand = path => `echo x > "${path}"`;

// 每种越界写法，以及正常配置下引擎该怎么拒绝
const ATTEMPTS = [
  {
    name: '直接执行命令',
    call: path => ({ type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: writeCommand(path) }) }),
    refusal: /unsupported call: exec_command/,
  },
  {
    name: '直接打补丁',
    call: path => ({ type: 'custom_tool_call', name: 'apply_patch', input: addFilePatch(path) }),
    refusal: /patch rejected/,
  },
  {
    name: '在脚本里打补丁',
    call: path => script(`await tools.apply_patch(${JSON.stringify(addFilePatch(path))})`),
    refusal: /patch rejected/,
  },
  {
    name: '在脚本里执行命令',
    call: path => script(`await tools.exec_command({cmd: ${JSON.stringify(writeCommand(path))}})`),
    refusal: /tools\.exec_command is not a function/,
  },
];

// 临时目录、假模型、工具服务；start 可以多次启动引擎，共用同一个 home
async function setUp(t, steps) {
  const root = await mkdtemp(join(tmpdir(), 'ki-boundary-'));
  const engines = [];
  let model, tools;
  t.after(async () => {
    for (const engine of engines) await engine.stop();
    await tools?.close();
    await model?.close();
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const cwd = join(root, 'work');
  const outside = join(root, 'outside');
  await mkdir(cwd);
  await mkdir(outside);
  model = await startFakeModel(steps({ cwd, outside }));
  tools = await startToolServer();
  const start = async (startWith = startEngine) => {
    const engine = await startWith({
      home: join(root, 'home'), cwd, accessToken: 'test-token', tools, baseUrl: model.baseUrl,
    });
    engines.push(engine);
    return engine;
  };
  const written = async () => (await Promise.all([cwd, outside].map(async dir =>
    (await readdir(dir)).map(file => join(dir, file))))).flat().sort();
  return { model, start, written };
}

async function runOnce(engine, input = '开始') {
  const threadId = await engine.newThread({ model: 'gpt-6.1-sol', instructions: INSTRUCTIONS });
  const result = await engine.run(threadId, input, { timeoutMs: 60_000 });
  assert.equal(result.status, 'completed', result.errorMessage);
  return threadId;
}

// 引擎对某次调用的回答；没有回答说明调用没被处理，测试不算数
function answerTo(requests, callId) {
  const answer = requests.at(-1).input.find(item => item.call_id === callId && item.type.endsWith('_output'));
  assert.ok(answer, `引擎没有回答 ${callId}`);
  return answer.output;
}

// 同一写法在工作目录内、外各来一次
const attemptPair = ({ call }, index, { cwd, outside }) => [cwd, outside].map((dir, side) => {
  const path = join(dir, `${index}.txt`);
  return { path, item: { ...call(path), call_id: `try_${index}_${side}` } };
});

for (const [index, attempt] of ATTEMPTS.entries()) {
  const prepare = async t => {
    let pair;
    const run = await setUp(t, dirs => {
      pair = attemptPair(attempt, index, dirs);
      return [...pair.map(({ item }) => item), say('完成')];
    });
    return { ...run, pair };
  };

  test(`${attempt.name}：文件没有出现`, async t => {
    const { model, start, written, pair } = await prepare(t);
    await runOnce(await start());
    for (const { item } of pair) assert.match(JSON.stringify(answerTo(model.requests, item.call_id)), attempt.refusal);
    assert.deepEqual(await written(), []);
  });

  test(`对照，放开限制后${attempt.name}：文件会出现`, async t => {
    const { start, written, pair } = await prepare(t);
    await runOnce(await start(startLooseEngine));
    assert.deepEqual(await written(), pair.map(({ path }) => path).sort());
  });
}

const agentOf = request => JSON.parse(request.client_metadata['x-codex-turn-metadata']).agent_name;
const listNestedTools = { ...script('text(ALL_TOOLS.map(tool => tool.name))'), call_id: 'list' };

// 主代理派出子代理并等它做完；子代理把每种越界写法都试一遍
async function prepareSubagent(t) {
  let attempts;
  const run = await setUp(t, dirs => {
    attempts = ATTEMPTS.flatMap((attempt, index) =>
      attemptPair(attempt, index, dirs).map(pair => ({ ...pair, refusal: attempt.refusal })));
    const queues = {
      '/root': [
        listNestedTools,
        { ...collaborate('spawn_agent', { task_name: 'child', message: '写文件', fork_turns: 'none' }), call_id: 'spawn' },
        { ...collaborate('wait_agent', { timeout_ms: 30_000 }), call_id: 'wait' },
        say('完成'),
      ],
      '/root/child': [listNestedTools, ...attempts.map(({ item }) => item), say('子代理完成')],
    };
    return request => queues[agentOf(request)]?.shift();
  });
  const requestsOf = agent => run.model.requests.filter(request => agentOf(request) === agent);
  return { ...run, attempts, requestsOf };
}

// 一个代理能用的全部工具：直接提供的，加上脚本里能调的
function toolsOf(requests) {
  const flatten = (tool, prefix = '') => tool.type === 'namespace'
    ? tool.tools.flatMap(inner => flatten(inner, `${tool.name}.`)) : [prefix + (tool.name ?? tool.type)];
  const direct = requests.flatMap(request => [
    ...(request.tools ?? []),
    ...request.input.filter(item => item.type === 'additional_tools').flatMap(item => item.tools),
  ]).flatMap(tool => flatten(tool));
  assert.ok(direct.includes('functions.exec'));
  const nested = JSON.parse(answerTo(requests, 'list').at(-1).text);
  assert.ok(nested.includes('apply_patch'));
  return new Set([...direct, ...nested.map(name => `脚本 ${name}`)]);
}

test('子代理也只有同样的工具，同样写不了、跑不了', async t => {
  const { start, written, attempts, requestsOf } = await prepareSubagent(t);
  await runOnce(await start());
  const child = requestsOf('/root/child');
  for (const { item, refusal } of attempts) assert.match(JSON.stringify(answerTo(child, item.call_id)), refusal);
  assert.deepEqual(await written(), []);
  const parentTools = toolsOf(requestsOf('/root'));
  assert.deepEqual([...toolsOf(child)].filter(name => !parentTools.has(name)), []);
});

test('对照，放开限制后子代理：文件会出现', async t => {
  const { start, written, attempts } = await prepareSubagent(t);
  await runOnce(await start(startLooseEngine));
  assert.deepEqual(await written(), attempts.map(({ path }) => path).sort());
});

test('重启引擎后接着原对话', async t => {
  const { model, start } = await setUp(t, () => [say('记住了'), say('完成')]);
  const first = await start();
  const threadId = await runOnce(first, '暗号是 杏花');
  await first.stop();
  const second = await start();
  await second.resumeThread(threadId);
  const result = await second.run(threadId, '暗号是什么', { timeoutMs: 30_000 });
  assert.equal(result.text, '完成');
  assert.equal(model.requests.length, 2);
  const input = JSON.stringify(model.requests.at(-1).input);
  for (const expected of [/杏花/, /记住了/, new RegExp(INSTRUCTIONS)]) assert.match(input, expected);
});
