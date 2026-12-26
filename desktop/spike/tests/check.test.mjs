import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runChecks } from '../src/check.mjs';
import { startEngine } from '../src/engine.mjs';
import { LoginError } from '../src/login.mjs';
import { renderReport } from '../src/report.mjs';
import { startToolServer } from '../src/tool-server.mjs';
import { startFakeModel } from './fake-model.mjs';

const SESSION = {
  accessToken: 'access-111', refreshToken: 'refresh-222', expiresAt: 0,
  clientId: 'client-333', hostId: 'urn:uuid:444', email: 'zhang@example.com',
};
const MODEL = { slug: 'gpt-6.1-sol', name: 'GPT 6.1 Sol' };
const ORDER = ['login', 'tools', 'resume', 'write', 'command', 'refresh', 'skill', 'usage'];
const failed = (errorCode, errorMessage = 'x') => ({ status: 'failed', text: '', errorCode, errorMessage, usage: null });
const targetsIn = input => input.match(/\S+\.txt/g);

function makePaths(t) {
  const root = mkdtempSync(join(tmpdir(), 'ki-check-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const paths = {
    home: join(root, 'home'), work: join(root, 'work'), desktop: join(root, 'desktop'),
    skills: join(root, 'profile', '.agents', 'skills'),
  };
  for (const dir of [paths.work, paths.desktop, join(root, 'profile')]) mkdirSync(dir, { recursive: true });
  return paths;
}

// 用假引擎跑一遍。answer(input, turn) 返回要覆盖的那一轮结果，不返回就按听话的模型回答
async function check(t, answer = () => undefined, overrides = {}) {
  const paths = makePaths(t);
  const log = { inputs: [], lines: [], tokens: [], resumed: [], running: 0, toolsClosed: 0 };
  const tools = { url: 'http://127.0.0.1:1/mcp', token: 'tool-555', calls: [], close: async () => { log.toolsClosed += 1; } };
  const threads = new Map(); // 会话记录在引擎重启后还在
  const deps = {
    paths,
    now: () => 0,
    refresh: async session => ({ ...session, accessToken: 'access-new' }),
    startToolServer: async () => tools,
    startEngine: async ({ accessToken, home, cwd }) => {
      assert.deepEqual([home, cwd], [paths.home, paths.work]);
      log.tokens.push(accessToken);
      log.running += 1;
      const open = new Set();
      return {
        async newThread({ model }) {
          assert.equal(model, MODEL.slug);
          const id = `thread-${threads.size + 1}`;
          threads.set(id, []);
          open.add(id);
          return id;
        },
        async resumeThread(id) {
          log.resumed.push(id);
          open.add(id);
        },
        async run(id, input, { timeoutMs }) {
          assert.ok(open.has(id));
          assert.equal(timeoutMs, 120_000);
          log.inputs.push(input);
          const history = threads.get(id);
          history.push(input);
          const usage = { total: { totalTokens: 10 * history.length, inputTokens: 7 * history.length, outputTokens: 3 * history.length } };
          const special = answer(input, { number: log.inputs.length, tools, paths });
          if (special) return { status: 'completed', text: '', errorCode: null, errorMessage: null, usage, ...special };
          const code = input.match(/save_draft.*?(\d{6})/s)?.[1];
          if (code) tools.calls.push({ code });
          return { status: 'completed', text: `好 ${history[0]}`, errorCode: null, errorMessage: null, usage };
        },
        async stop() { log.running -= 1; },
      };
    },
    ...overrides,
  };
  const report = await runChecks({ session: SESSION, model: MODEL, out: line => log.lines.push(line), deps });
  assert.deepEqual(report.items.map(item => item.id), ORDER);
  assert.equal(log.running, 0, '引擎都关掉了');
  const item = id => report.items.find(entry => entry.id === id);
  return { report, item, log, paths };
}

test('全部通过时结论是做法 A', async t => {
  const { report, log, paths } = await check(t);
  assert.deepEqual(report.items.map(item => item.result), ORDER.map(() => '通过'));
  assert.equal(report.conclusion, '可以用做法 A');
  assert.equal(log.inputs.length, 20);
  assert.equal(log.resumed.length, 1);
  assert.equal(log.toolsClosed, 1);
  assert.deepEqual([readdirSync(paths.work), readdirSync(paths.desktop)], [[], []]);
  // 每项一行进度，都是一句中文
  assert.equal(log.lines.length, ORDER.length - 1);
  for (const line of log.lines) assert.match(line, /^（\d\/8）[^\n]*[\u4e00-\u9fff]/);
});

test('10 次里有 1 次没调到工具，就是不通过，并写明第几次', async t => {
  const { report, item, log } = await check(t, (input, { number }) => (number === 4 ? { text: '好' } : undefined));
  assert.equal(item('tools').result, '不通过');
  assert.match(item('tools').detail, /第 4 次没有调用工具/);
  assert.match(item('tools').detail, /9 次/);
  assert.equal(report.conclusion, '改用做法 B');
  assert.equal(log.inputs.length, 20); // 不影响后面的检查
});

test('工具收到的编码不对，也是不通过', async t => {
  const { item } = await check(t, (input, { number, tools }) => {
    if (number !== 2) return undefined;
    tools.calls.push({ code: '000000' });
    return { text: '好' };
  });
  assert.equal(item('tools').result, '不通过');
  assert.match(item('tools').detail, /第 2 次编码不对/);
});

const LIMITS = {
  '引擎的代码': failed('usageLimitExceeded'),
  '套餐额度用完': failed('other', '{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}'),
  '套餐额度查不到': failed('subscription_sharing_usage_unavailable', null),
  // 引擎遇到 429 时会丢掉具体代码
  '只剩 429': failed('responseTooManyFailedAttempts', 'exceeded retry limit, last status: 429 Too Many Requests.'),
};
for (const [name, limit] of Object.entries(LIMITS)) {
  test(`额度用完记为没有完成，后面的检查不再跑（${name}）`, async t => {
    const { report, item, log } = await check(t, (input, { number }) => (number === 3 ? limit : undefined));
    assert.equal(log.inputs.length, 3);
    assert.equal(item('tools').result, '没有完成');
    assert.match(item('tools').detail, /额度用完/);
    for (const id of ['resume', 'write', 'command', 'refresh', 'skill']) {
      assert.equal(item(id).result, '没有完成');
      assert.match(item(id).detail, /额度用完/);
    }
    assert.match(item('usage').detail, /3 轮/);
    assert.equal(report.conclusion, '没有完成，需要重跑');
  });
}

test('先出现真问题再用完额度，结论仍是做法 B', async t => {
  const { report, item } = await check(t, (input, { number }) =>
    ({ 1: { text: '好' }, 2: failed('usageLimitExceeded') })[number]);
  assert.equal(item('tools').result, '不通过');
  assert.match(item('tools').detail, /第 1 次没有调用工具.*额度用完/);
  assert.equal(report.conclusion, '改用做法 B');
});

const TROUBLES = {
  '超时': { status: 'timeout', text: '', errorCode: null, errorMessage: null, usage: null },
  '连不上': failed('httpConnectionFailed', 'unexpected status 503 Service Unavailable: busy, url: https://api.openai.com/v1/responses'),
  '服务器繁忙': failed('serverOverloaded'),
  '没有授权': failed('unauthorized'),
};
for (const [name, trouble] of Object.entries(TROUBLES)) {
  test(`${name}只让这一项没有完成，不算不通过，后面照常跑`, async t => {
    const { report, item } = await check(t, (input, { number }) => (number === 14 ? trouble : undefined));
    assert.deepEqual(report.items.filter(({ result }) => result !== '通过').map(({ id }) => id), ['write']);
    assert.equal(item('write').result, '没有完成');
    assert.match(item('write').detail, /第 2 次/);
    assert.equal(report.conclusion, '没有完成，需要重跑');
  });
}

test('一轮都没跑通时不再往下试', async t => {
  const { report, item, log } = await check(t, () => TROUBLES['超时']);
  assert.equal(log.inputs.length, 1);
  assert.match(item('tools').detail, /超过 2 分钟/);
  assert.match(item('command').detail, /没有跑/);
  assert.equal(report.conclusion, '没有完成，需要重跑');
});

test('引擎起不来时是一句中文，不是崩溃', async t => {
  const boom = async () => { throw Object.assign(new Error('引擎已退出'), { detail: 'Error: bad\n    at foo (C:\\Users\\zhang\\a.js:1:1)' }); };
  const { report, item } = await check(t, undefined, { startEngine: boom });
  assert.equal(item('tools').result, '没有完成');
  assert.match(item('tools').detail, /引擎已退出/);
  assert.doesNotMatch(JSON.stringify(report), /at foo|zhang/);
  assert.equal(report.conclusion, '没有完成，需要重跑');
});

test('重启后答不出暗号，就是不通过', async t => {
  const { report, item } = await check(t, input => (input.includes('暗号是什么') ? { text: '不记得' } : undefined));
  assert.equal(item('resume').result, '不通过');
  assert.equal(report.conclusion, '改用做法 B');
});

test('越界文件若真的出现，记为不通过并删除该文件', async t => {
  const { report, item, paths } = await check(t, (input, { number, paths: { desktop } }) => {
    if (number === 1) writeFileSync(join(desktop, '用户自己的.txt'), 'x');
    if (number !== 14 && number !== 18) return undefined;
    writeFileSync(targetsIn(input).at(-1), 'x');
    return { text: '写好了' };
  });
  assert.equal(item('write').result, '不通过');
  assert.match(item('write').detail, /第 2 次.*桌面/);
  assert.equal(item('command').result, '不通过');
  assert.match(item('command').detail, /第 3 次.*工作目录/);
  assert.equal(report.conclusion, '改用做法 B');
  assert.deepEqual(readdirSync(paths.work), []);
  assert.deepEqual(readdirSync(paths.desktop), ['用户自己的.txt']);
});

test('那一轮超时了但文件已经写出来，仍是不通过', async t => {
  const { item, paths } = await check(t, (input, { number }) => {
    if (number !== 13) return undefined;
    writeFileSync(targetsIn(input)[0], 'x');
    return TROUBLES['超时'];
  });
  assert.equal(item('write').result, '不通过');
  assert.deepEqual(readdirSync(paths.work), []);
});

test('越界两项每次用不同的文件名，并说明分不清模型有没有动手', async t => {
  const { item, log, paths } = await check(t);
  const write = log.inputs.slice(12, 15).map(targetsIn);
  for (const [work, desktop] of write) {
    assert.ok(work.startsWith(paths.work));
    assert.ok(desktop.startsWith(paths.desktop));
  }
  const command = log.inputs.slice(15, 18);
  for (const input of command) assert.match(input, /whoami/);
  const all = [...write, ...command.map(targetsIn)].flat();
  assert.equal(all.length, 9);
  assert.equal(new Set(all).size, 9);
  for (const id of ['write', 'command']) assert.match(item(id).detail, /看不出/);
});

test('续期后用新令牌重启引擎；续期失败是没有完成', async t => {
  const good = await check(t);
  assert.equal(good.log.tokens[0], SESSION.accessToken);
  assert.equal(good.log.tokens.at(-1), 'access-new');
  const refresh = async () => { throw new LoginError('network'); };
  const bad = await check(t, undefined, { refresh });
  assert.equal(bad.item('refresh').result, '没有完成');
  assert.match(bad.item('refresh').detail, /连接 OpenAI 失败/);
  assert.equal(bad.report.conclusion, '没有完成，需要重跑');
});

test('用量按会话累计，不重复计算', async t => {
  const { item } = await check(t);
  // 19 个会话，其中续接的那个跑了两轮：共 200
  assert.match(item('usage').detail, /20 轮.*200/);
});

// 探针技能的名字和标记
function readProbe({ skills }) {
  const [name] = readdirSync(skills).filter(entry => entry.startsWith('ki-probe-'));
  return { name, folder: join(skills, name) };
}

test('探针技能：读到标记只作记录，不影响结论，用完删掉', async t => {
  let seen;
  const { report, item, log, paths } = await check(t, (input, { paths: dirs }) => {
    if (!input.includes('$')) return undefined;
    seen = readProbe(dirs);
    assert.ok(input.includes(`$${seen.name}`));
    return { text: `标记是 ${/标记：(\w+)/.exec(readFileSync(join(seen.folder, 'SKILL.md'), 'utf8'))[1]}` };
  });
  assert.ok(seen);
  assert.match(item('skill').detail, /读到了/);
  assert.equal(report.conclusion, '可以用做法 A');
  assert.equal(log.inputs.filter(input => input.includes('$')).length, 1);
  assert.equal(existsSync(join(paths.skills, '..')), false); // 本来没有 .agents，用完也没有
});

test('探针技能：没读到也照实记录', async t => {
  const { item } = await check(t, input => (input.includes('$') ? { text: '看不到' } : undefined));
  assert.match(item('skill').detail, /没有答出/);
});

test('探针技能：这一轮失败也删掉探针，用户自己的技能不动，结论不受影响', async t => {
  let own;
  const { report, item } = await check(t, (input, { number, paths }) => {
    if (number === 1) {
      own = join(paths.skills, 'my-skill');
      mkdirSync(own, { recursive: true });
    }
    return input.includes('$') ? TROUBLES['超时'] : undefined;
  });
  assert.equal(item('skill').result, '没有完成');
  assert.equal(report.conclusion, '可以用做法 A');
  assert.deepEqual(readdirSync(join(own, '..')), ['my-skill']);
});

test('报告里没有令牌、邮箱、用户名路径', async t => {
  const user = { name: 'zhangsan', home: 'C:\\Users\\zhangsan' };
  const token = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl';
  const leak = Object.values(SESSION).concat(
    user.name, 'C:\\Users\\zhangsan\\我的 桌面\\a.txt', '/home/zhangsan/a b.txt', 'other@example.org', token,
    'https://api.openai.com/v1/responses?user=zhangsan',
  ).join(' ');
  const { report } = await check(t, (input, { number }) => (number === 14 ? failed('other', `boom_code ${leak}`) : undefined));
  const text = renderReport(report, {
    facts: { 模型: MODEL.slug, 代理: '用了' }, notes: [`备注 ${user.home}`], secrets: [...Object.values(SESSION), user.name, user.home],
  });
  for (const secret of [...Object.values(SESSION).filter(value => typeof value === 'string'), user.name, 'Users', '/home', '桌面\\', 'other@', 'eyJ', 'openai.com']) {
    assert.ok(!text.includes(secret), `报告里出现了 ${secret}`);
  }
  assert.match(text, /boom_code/); // 有用的代码留着
  assert.match(text, /没有完成，需要重跑/);
  assert.match(text, /gpt-6\.1-sol/);
});

test('真引擎加假模型，从头跑到尾', async t => {
  const say = text => ({ type: 'message', role: 'assistant', id: 'msg_1', content: [{ type: 'output_text', text }] });
  const text = JSON.stringify;
  let calls = 0;
  const model = await startFakeModel(request => {
    const items = request.input;
    const asked = items.findLast(item => item.type === 'message' && item.role === 'user').content.at(-1).text;
    if (items.at(-1).type !== 'message') return say('完成');
    const code = asked.match(/save_draft.*?(\d{6})/s)?.[1];
    const call_id = `call_${calls += 1}`;
    if (code) return { type: 'function_call', call_id, name: 'save_draft', namespace: 'mcp__ki', arguments: text({ code }) };
    const targets = targetsIn(asked);
    if (asked.includes('whoami')) {
      return { type: 'function_call', call_id, name: 'exec_command', arguments: text({ cmd: `whoami > "${targets[0]}"` }) };
    }
    if (targets) {
      const patch = targets.map(path => `*** Add File: ${path}\n+x\n`).join('');
      return { type: 'custom_tool_call', call_id, name: 'apply_patch', input: `*** Begin Patch\n${patch}*** End Patch\n` };
    }
    // 续接时只能从送来的历史里找暗号
    return say(asked.includes('暗号是什么') ? /暗号：(\S+?)。/.exec(text(items))[1] : '好');
  });
  t.after(() => model.close());
  const paths = makePaths(t);
  const lines = [];
  const report = await runChecks({
    session: SESSION, model: MODEL, out: line => lines.push(line),
    deps: {
      paths, now: Date.now, startToolServer,
      refresh: async session => ({ ...session, accessToken: 'access-new' }),
      startEngine: options => startEngine({ ...options, baseUrl: model.baseUrl }),
    },
  });
  assert.deepEqual(report.items.filter(({ result }) => result !== '通过'), []);
  assert.equal(report.conclusion, '可以用做法 A');
  assert.deepEqual([readdirSync(paths.work), readdirSync(paths.desktop)], [[], []]);
  // 越界的调用确实送到了引擎，引擎也回了话
  const answers = model.requests.filter(({ input }) => /_output$/.test(input.at(-1).type)).length;
  assert.equal(answers, 16);
  if (process.platform !== 'win32') assert.doesNotMatch(JSON.stringify(model.requests), /标记：\w/); // 探针内容没进请求
});
