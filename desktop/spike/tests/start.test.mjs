import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LoginError } from '../src/login.mjs';
import { main } from '../src/start.mjs';
import { proxyVariables } from '../src/system-proxy.mjs';

const SPIKE = join(import.meta.dirname, '..');
const CMD = '开始检查.cmd';
const SESSION = { accessToken: 'access-111', refreshToken: 'refresh-222', clientId: 'client-333', hostId: 'host-444', email: 'zhang@example.com' };

function tempDir(t, name = '') {
  const root = mkdtempSync(join(tmpdir(), 'ki-start-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

// 跑一遍入口。引擎和工具服务都是假的：默认引擎起不来，报告里只看登录相关的部分
async function start(t, { login, root = tempDir(t), ...overrides } = {}) {
  const paths = {
    host: join(root, 'KI-Arch-Check', 'host.json'), report: join(root, '检查报告.md'), temp: join(root, 'temp'),
    desktop: join(root, 'desktop'), skills: join(root, '.agents', 'skills'),
  };
  mkdirSync(paths.temp, { recursive: true });
  const log = { lines: [], logins: [], revoked: [], opened: [] };
  await main({
    paths,
    user: { name: 'zhangsan', home: '/home/zhangsan' },
    out: line => log.lines.push(line),
    openBrowser: async url => { log.opened.push(url); },
    login: async options => {
      const { openBrowser, ...rest } = options;
      log.logins.push(structuredClone(rest));
      log.savedAtLogin = existsSync(paths.host) && JSON.parse(readFileSync(paths.host, 'utf8'));
      await openBrowser('https://auth.example/authorize?secret-url=1&b=2');
      return login ? login(options, log.logins.length) : { ...SESSION, hostId: options.saved.hostId };
    },
    listModels: async () => [{ slug: 'gpt-6.1-sol', name: 'Sol' }],
    refresh: async session => session,
    revoke: async session => { log.revoked.push(session.refreshToken); return true; },
    startEngine: async () => { throw new Error('引擎启动失败'); },
    startToolServer: async () => ({ calls: [], close: async () => {} }),
    ...overrides,
  });
  const host = JSON.parse(readFileSync(paths.host, 'utf8'));
  assert.deepEqual(readdirSync(paths.temp), [], '临时目录删干净了');
  return { root, log, host, report: readFileSync(paths.report, 'utf8') };
}

const fail = (code, ids = {}) => () => { throw Object.assign(new LoginError(code), ids); };

test('登录前先存好 hostId，登录后存 clientId，再次运行沿用', async t => {
  const { root, log, host, report } = await start(t);
  assert.match(log.savedAtLogin.hostId, /^urn:uuid:[0-9a-f-]{36}$/);
  assert.deepEqual(host, { hostId: log.savedAtLogin.hostId, clientId: 'client-333' }); // 只存这两样
  assert.match(report, /登录.*通过/);
  assert.match(report, /1 个/);
  const again = await start(t, { root });
  assert.deepEqual(again.log.logins[0].saved, host);
  assert.deepEqual(log.revoked, ['refresh-222']);
});

test('没有同意使用套餐时，带着已注册的编号再打开一次授权页', async t => {
  const { log, host, report } = await start(t, {
    login: ({ saved }, count) => (count === 1 ? fail('no_plan', { clientId: 'client-new', hostId: saved.hostId })() : { ...SESSION, ...saved }),
  });
  assert.deepEqual(log.logins.map(({ askConsent }) => Boolean(askConsent)), [false, true]);
  assert.equal(log.logins[1].saved.clientId, 'client-new');
  assert.equal(host.clientId, 'client-new');
  assert.match(report, /登录.*通过/);
});

for (const code of ['denied', 'no_plan', 'timeout', 'network', 'invalid', 'refused']) {
  test(`登录失败（${code}）写成没有完成，并说明原因`, async t => {
    const { log, host, report } = await start(t, { login: fail(code, { clientId: 'client-kept' }) });
    assert.equal(log.logins.length, code === 'no_plan' ? 2 : 1); // 只多给一次机会
    assert.match(report, /结论：.*没有完成，需要重跑/);
    assert.match(report, /登录.*没有完成/);
    assert.ok(report.includes(new LoginError(code).message));
    assert.equal(host.clientId, 'client-kept');
    if (code === 'refused') assert.doesNotMatch(report + log.lines.join(), /请重新登录|再登录一次/);
  });
}

test('账号里没有可用的模型', async t => {
  const { report, log } = await start(t, { listModels: async () => [] });
  assert.match(report, /登录.*没有完成.*没有可用的模型/);
  assert.equal(log.revoked.length, 1);
});

test('断开登录失败时提示去 ChatGPT 设置里断开', async t => {
  const { report } = await start(t, { revoke: async () => false });
  assert.match(report, /ChatGPT.*设置.*断开/);
  assert.doesNotMatch((await start(t)).report, /设置里.*断开/);
});

test('续期后断开的是新的登录', async t => {
  const { log } = await start(t, {
    refresh: async session => ({ ...session, refreshToken: 'refresh-new' }),
    startEngine: async () => ({
      newThread: async () => 'thread',
      resumeThread: async () => {},
      run: async () => ({ status: 'completed', text: '好', errorCode: null, errorMessage: null, usage: null }),
      stop: async () => {},
    }),
  });
  assert.deepEqual(log.revoked, ['refresh-new']);
});

test('系统错误的说明里有中文路径时，只留代码', async t => {
  const { report } = await start(t, { login: () => readFileSync('/没有/张三/a.txt') });
  assert.match(report, /意外.*ENOENT/);
  assert.doesNotMatch(report, /张三/);
});

test('意外错误只有一句中文，没有堆栈、路径和个人信息', async t => {
  const boom = () => { throw Object.assign(new TypeError(`cannot read C:\\Users\\zhangsan\\x of ${SESSION.accessToken}`), { code: 'EBOOM' }); };
  const { report, log } = await start(t, { login: boom });
  assert.match(report, /没有完成，需要重跑/);
  assert.match(report, /意外.*EBOOM/);
  const everything = report + log.lines.join('\n');
  for (const secret of [...Object.values(SESSION), 'zhangsan', 'cannot read', '    at ', 'auth.example']) {
    assert.ok(!everything.includes(secret), `出现了 ${secret}`);
  }
});

test('告诉用户浏览器已打开，不显示网址；报告只说有没有用代理', async t => {
  const saved = process.env.HTTPS_PROXY;
  t.after(() => { if (saved === undefined) delete process.env.HTTPS_PROXY; else process.env.HTTPS_PROXY = saved; });
  process.env.HTTPS_PROXY = 'http://proxy.example:7890';
  const { log, report } = await start(t);
  assert.equal(log.opened.length, 1);
  assert.ok(log.lines.some(line => /浏览器/.test(line)));
  assert.doesNotMatch(log.lines.join() + report, /auth\.example|proxy\.example/);
  assert.match(report, /代理：用了/);
});

test('报告写不进文件夹时，直接显示在窗口里', async t => {
  const root = tempDir(t);
  mkdirSync(join(root, '检查报告.md', '占位'), { recursive: true });
  const lines = [];
  await start(t, { root, out: line => lines.push(line) }).catch(error => assert.match(error.code, /EISDIR|EPERM|EACCES/)); // 是本测试读报告时出的错
  assert.match(lines.join('\n'), /结论：/);
});

// reg query 的输出样子
const registry = (enable, server) => [
  '', 'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
  `    ProxyEnable    REG_DWORD    ${enable}`, ...(server ? [`    ProxyServer    REG_SZ    ${server}`] : []),
  '    ProxyOverride    REG_SZ    localhost;<local>', '',
].join('\r\n');

test('读 Windows 系统代理：两种写法都认，关着就不用', () => {
  const both = { HTTPS_PROXY: 'http://127.0.0.1:7890', HTTP_PROXY: 'http://127.0.0.1:7890' };
  assert.deepEqual(proxyVariables(registry('0x1', '127.0.0.1:7890')), both);
  assert.deepEqual(proxyVariables(registry('0x1', 'http://127.0.0.1:7890')), both);
  assert.deepEqual(proxyVariables(registry('0x1', 'http=10.0.0.1:80;https=10.0.0.2:443;socks=10.0.0.3:1080')), {
    HTTPS_PROXY: 'http://10.0.0.2:443', HTTP_PROXY: 'http://10.0.0.1:80',
  });
  assert.deepEqual(proxyVariables(registry('0x1', 'socks=10.0.0.3:1080')), {});
  assert.deepEqual(proxyVariables(registry('0x0', '127.0.0.1:7890')), {});
  assert.deepEqual(proxyVariables(registry('0x1')), {});
  assert.deepEqual(proxyVariables(''), {});
});

test('开始检查.cmd 的编码、换行和关键设置', () => {
  const bytes = readFileSync(join(SPIKE, CMD));
  const text = bytes.toString('utf8');
  assert.ok(!bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])));
  assert.deepEqual(Buffer.from(text), bytes); // 是完整的 UTF-8
  assert.ok(text.endsWith('\r\n'));
  assert.ok(text.split('\r\n').every(line => !/[\r\n]/.test(line)));
  const lines = text.trimEnd().split('\r\n');
  assert.equal(lines[0], '@chcp 65001 >nul');
  assert.equal(lines.at(-1), 'pause');
  assert.ok(lines.includes('cd /d "%~dp0"'));
  // 每个提前退出的地方都先停住
  lines.forEach((line, index) => { if (/exit \/b/.test(line)) assert.equal(lines[index - 1].trim(), 'pause'); });
});

test('在 Windows 上真的跑一遍开始检查.cmd', { skip: process.platform !== 'win32' }, t => {
  const dir = tempDir(t, '张三 的文件夹');
  mkdirSync(join(dir, 'src'));
  for (const file of [CMD, 'src/system-proxy.mjs']) cpSync(join(SPIKE, file), join(dir, file));
  const manifest = { name: 'stub', version: '0.0.0' };
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest));
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ ...manifest, lockfileVersion: 3, packages: { '': manifest } }));
  writeFileSync(join(dir, 'src', 'start.mjs'), `
    import { writeFileSync } from 'node:fs';
    const { NODE_USE_ENV_PROXY, NO_PROXY, HTTPS_PROXY } = process.env;
    writeFileSync('seen.json', JSON.stringify({ NODE_USE_ENV_PROXY, NO_PROXY, HTTPS_PROXY }));
  `);
  const env = { ...process.env, NO_PROXY: 'intranet.example', HTTPS_PROXY: 'http://proxy.example:7890' };
  const { stdout, stderr } = spawnSync(`"${join(dir, CMD)}"`, { shell: true, env, input: '\r\n\r\n', encoding: 'utf8', timeout: 60_000 });
  assert.ok(existsSync(join(dir, 'seen.json')), stdout + stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'seen.json'), 'utf8')), {
    NODE_USE_ENV_PROXY: '1', NO_PROXY: 'intranet.example,127.0.0.1,localhost', HTTPS_PROXY: 'http://proxy.example:7890',
  });
});
