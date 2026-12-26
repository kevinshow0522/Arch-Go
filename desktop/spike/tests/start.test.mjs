import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { LoginError } from '../src/login.mjs';
import { main } from '../src/start.mjs';
import { proxySecrets, proxySettings } from '../src/system-proxy.mjs';

const SPIKE = join(import.meta.dirname, '..');
const CMD = '开始检查.cmd';
// 引擎程序在平台包里的位置
const ENGINE_FILES = ['codex.exe', 'codex-code-mode-host.exe'].map(file => join('vendor', 'x86_64-pc-windows-msvc', 'bin', file));
const ENGINES = [
  'node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe',
  'node_modules\\@openai\\codex-win32-arm64\\vendor\\aarch64-pc-windows-msvc\\bin\\codex.exe',
  // 模型在脚本里调工具要靠它；缺了它，工具一次也调不到
  'node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex-code-mode-host.exe',
  'node_modules\\@openai\\codex-win32-arm64\\vendor\\aarch64-pc-windows-msvc\\bin\\codex-code-mode-host.exe',
];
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
  const { log, report } = await start(t, { env: { HTTPS_PROXY: 'http://proxy.example:7890' } });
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

test('读 Windows 系统代理：两种写法都认，关着或空着就不用', () => {
  const system = (...args) => proxySettings({}, registry(...args)).variables;
  const both = { HTTPS_PROXY: 'http://127.0.0.1:7890', HTTP_PROXY: 'http://127.0.0.1:7890' };
  assert.deepEqual(system('0x1', '127.0.0.1:7890'), both);
  assert.deepEqual(system('0x1', 'http://127.0.0.1:7890'), both);
  assert.deepEqual(system('0x1', 'http=10.0.0.1:81;https=10.0.0.2:443;socks=10.0.0.3:1080'), {
    HTTPS_PROXY: 'http://10.0.0.2:443', HTTP_PROXY: 'http://10.0.0.1:81',
  });
  assert.deepEqual(system('0x0', '127.0.0.1:7890'), {});
  assert.deepEqual(system('0x1'), {});
  assert.deepEqual(system('0x1', ' '), {}); // 开着但没填
  assert.deepEqual(proxySettings({}, '').variables, {});
});

test('只有 SOCKS 的系统代理用不了，做个记号；自己设过代理就不管它', () => {
  const socks = registry('0x1', 'socks=10.0.0.3:1080');
  assert.deepEqual(proxySettings({}, socks).variables, { KI_SYSTEM_PROXY: 'socks' });
  assert.deepEqual(proxySettings({ HTTPS_PROXY: 'http://a.example:1' }, socks).variables, { HTTPS_PROXY: 'http://a.example:1' });
});

test('已设的代理：补上 http://，看不懂的清掉并说一声，再看系统代理', () => {
  const own = value => proxySettings({ HTTPS_PROXY: value }, '');
  assert.deepEqual(own('127.0.0.1:7890'), { variables: { HTTPS_PROXY: 'http://127.0.0.1:7890' }, ignored: false });
  assert.deepEqual(own('localhost:7890').variables, { HTTPS_PROXY: 'http://localhost:7890' });
  assert.deepEqual(own('http://me:pw@proxy.example:80/x').variables, { HTTPS_PROXY: 'http://me:pw@proxy.example' });
  assert.deepEqual(proxySettings({ https_proxy: 'a.example:1' }, '').variables, { HTTPS_PROXY: 'http://a.example:1' });
  for (const bad of ['http://<local>', '"http://a.example:1"', 'ftp://a.example:1', 'http://']) {
    assert.deepEqual(own(bad), { variables: { HTTPS_PROXY: '' }, ignored: true }, bad);
  }
  assert.equal(proxySettings({ HTTPS_PROXY: 'http://<local>' }, registry('0x1', 'b.example:2')).variables.HTTPS_PROXY, 'http://b.example:2');
});

test('socks5 代理只在 Node 24.16 以上留着', () => {
  const own = version => proxySettings({ HTTPS_PROXY: 'socks5://a.example:1' }, '', version);
  for (const version of ['24.16.0', '24.24.0', '26.1.0']) {
    assert.deepEqual(own(version), { variables: { HTTPS_PROXY: 'socks5://a.example:1' }, ignored: false }, version);
  }
  for (const version of ['24.0.0', '24.9.1', '24.14.0', '24.15.0']) {
    assert.deepEqual(own(version), { variables: { HTTPS_PROXY: '' }, ignored: true }, version);
  }
});

test('整理过的代理设置不会让 Node 一启动就崩溃', () => {
  const node = (args, env) => spawnSync(process.execPath, args, { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env }, encoding: 'utf8' });
  const load = ['-e', 'fetch'];
  for (const [value, warns] of [['127.0.0.1:7890', false], ['http://<local>', true]]) {
    assert.notEqual(node(load, { HTTPS_PROXY: value, NODE_USE_ENV_PROXY: '1' }).status, 0, '不整理就会崩溃');
    const helper = node([join(SPIKE, 'src', 'system-proxy.mjs')], { HTTPS_PROXY: value });
    assert.equal(/^[^\n]*代理[^\n]*已忽略[^\n]*\n$/.test(helper.stderr), warns, helper.stderr);
    const variables = Object.fromEntries(helper.stdout.trim().split(/\r?\n/).map(line => line.split(/=(.*)/s).slice(0, 2)));
    assert.equal(node(load, { ...variables, NODE_USE_ENV_PROXY: '1' }).status, 0);
  }
});

// 真的启动程序的子进程都预先加载它：就算测试的前提不成立，也打不开浏览器、连不到外面
const GUARD = ['--import', new URL('no-outside.mjs', import.meta.url).href];

test('子进程的防护有效：不能启动程序，也不能联网', async t => {
  const server = createServer((request, response) => response.end('ok'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const script = `
    import { spawn } from 'node:child_process';
    const results = [];
    try { spawn(process.execPath, ['-v']); results.push('启动了'); } catch { results.push('拦下'); }
    await fetch(${JSON.stringify(url)}).then(() => results.push('连上了'), () => results.push('拦下'));
    console.log(results.join());`;
  const run = async args => {
    const child = spawn(process.execPath, [...args, '--input-type=module', '-e', script]);
    let out = '';
    child.stdout.on('data', chunk => { out += chunk; });
    await once(child, 'close');
    return out.trim();
  };
  assert.equal(await run([]), '启动了,连上了');
  assert.equal(await run(GUARD), '拦下,拦下');
});

// 把程序搬到临时目录里真的启动，报告就不会写进源码目录
function launch(t, args = [], extra = () => ({})) {
  const root = tempDir(t);
  cpSync(join(SPIKE, 'src'), join(root, 'src'), { recursive: true });
  symlinkSync(join(SPIKE, 'node_modules'), join(root, 'node_modules'), 'junction');
  writeFileSync(join(root, '检查报告.md'), '上一次的');
  const env = { ...process.env, HOME: root, USERPROFILE: root, LOCALAPPDATA: root, ...extra(root) };
  const { status, stdout, stderr } = spawnSync(process.execPath, [...GUARD, ...args, join(root, 'src', 'start.mjs')], { env, encoding: 'utf8', timeout: 60_000 });
  assert.equal(stderr, '');
  return { status, stdout, report: readFileSync(join(root, '检查报告.md'), 'utf8') };
}

const EARLY = {
  // 路径中间是一个普通文件，谁也建不出这个文件夹
  '临时文件夹不能用': [[], root => {
    const temp = join(root, 'src', 'start.mjs', 'temp');
    return { TMPDIR: temp, TEMP: temp, TMP: temp };
  }],
  '读不到用户名': [['--import', `data:text/javascript,${encodeURIComponent(`
    import os from 'node:os';
    import { syncBuiltinESMExports } from 'node:module';
    os.userInfo = () => { throw new Error('boom'); };
    syncBuiltinESMExports();`)}`]],
};
for (const [name, args] of Object.entries(EARLY)) {
  test(`刚启动就出错（${name}）：一句中文，也有报告`, t => {
    const { status, stdout, report } = launch(t, ...args);
    assert.equal(status, 1);
    assert.match(stdout, /^正在准备[^\n]*\n检查中断：[^\n]*\n$/);
    assert.match(report, /没有完成，需要重跑/);
    assert.doesNotMatch(report, /上一次的|boom/);
  });
}

test('真的启动，浏览器打不开：说明原因，正常结束', t => {
  const { status, stdout, report } = launch(t);
  assert.equal(status, 0);
  assert.match(stdout, /^正在准备/);
  assert.match(report, /打不开浏览器/);
});

test('有别的模型时不用 gpt-5.5，报告列出全部模型和选中的', async t => {
  const engine = [];
  const run = slugs => start(t, {
    listModels: async () => slugs.map(slug => ({ slug })),
    startEngine: async () => ({
      newThread: async ({ model }) => { engine.push(model); throw new Error('引擎已退出'); },
      stop: async () => {},
    }),
  });
  const { report } = await run(['gpt-5.5', 'gpt-6.1-sol', 'gpt-5.4']);
  assert.deepEqual([...new Set(engine)], ['gpt-6.1-sol']);
  assert.match(report, /全部模型：gpt-5\.5、gpt-6\.1-sol、gpt-5\.4/);
  assert.match(report, /使用的模型：gpt-6\.1-sol/);
  assert.match((await run(['gpt-5.5'])).report, /使用的模型：gpt-5\.5/);
});

test('报告里没有代理的地址、端口和账号', async t => {
  assert.deepEqual(proxySecrets({}), []);
  for (const value of ['http://me:pw9@proxy.example:7890', 'proxy.example:7890']) {
    const { report } = await start(t, {
      env: { HTTPS_PROXY: value },
      login: () => { throw Object.assign(new Error('引擎已退出'), { detail: 'connect proxy.example:7890 via proxy.example port, auth me:pw9' }); },
    });
    assert.match(report, /connect 〔/);
    assert.doesNotMatch(report, /proxy\.example|7890/);
    if (value.includes('@')) assert.doesNotMatch(report, /pw9/);
  }
});

test('系统代理是 SOCKS 时写进报告', async t => {
  assert.match((await start(t, { env: { KI_SYSTEM_PROXY: 'socks' } })).report, /代理：系统代理是 SOCKS，工具用不了/);
  assert.match((await start(t, { env: {} })).report, /代理：没有用/);
});

test('用存着的编号登录不成时，提示怎样重新登记', async t => {
  const hint = /%LOCALAPPDATA%.*KI-Arch-Check/;
  for (const [code, expected] of [['timeout', true], ['invalid', true], ['denied', false], ['network', false]]) {
    const { root, report } = await start(t); // 第一次登录成功，存下编号
    assert.doesNotMatch(report, hint);
    const again = await start(t, { root, login: fail(code) });
    assert.equal(hint.test(again.report), expected, code);
  }
  assert.doesNotMatch((await start(t, { login: fail('timeout') })).report, hint); // 还没有编号
});

test('登录后突然崩溃：一句中文、写好报告、提示断开登录', t => {
  const root = tempDir(t);
  const script = `
    const { main } = await import(${JSON.stringify(pathToFileURL(join(SPIKE, 'src', 'start.mjs')).href)});
    const root = ${JSON.stringify(root)};
    await main({
      paths: { host: root + '/host.json', report: root + '/检查报告.md', temp: root, desktop: root, skills: root + '/.agents/skills' },
      user: { name: 'zhangsan', home: '/home/zhangsan' },
      login: async () => (${JSON.stringify(SESSION)}),
      listModels: async () => [{ slug: 'gpt-6.1-sol' }],
      startToolServer: () => new Promise(() => setTimeout(() => { throw new Error('boom ${SESSION.accessToken}'); }, 10)),
    });`;
  const { status, stdout, stderr } = spawnSync(process.execPath, [...GUARD, '--input-type=module', '-e', script], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(status, 1);
  assert.equal(stderr, '');
  assert.match(stdout, /检查中断/);
  const report = readFileSync(join(root, '检查报告.md'), 'utf8');
  assert.match(report, /没有完成，需要重跑/);
  assert.match(report, /ChatGPT.*设置.*断开/);
  assert.doesNotMatch(stdout + report, /boom|access-111/);
  assert.deepEqual(readdirSync(root).filter(name => name.startsWith('ki-arch-check-')), []);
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
  const before = (first, second) => assert.ok(text.indexOf(first) > 0 && text.indexOf(first) < text.indexOf(second), `${first} 在 ${second} 前面`);
  before('del /q 检查报告.md', 'if not exist'); // 上一次的报告最先删
  before('set "NODE_USE_ENV_PROXY="', 'node -e'); // 用户自己开过的先关掉，免得 Node 起不来
  before('src\\system-proxy.mjs', 'set "NODE_USE_ENV_PROXY=1"');
  before('set "NODE_USE_ENV_PROXY=1"', 'npm ci');
  // 引擎是可选依赖，没下载到时 npm 也算成功，所以要看文件在不在
  for (const engine of ENGINES) assert.ok(text.includes(engine), engine);
  // 启动时和下载后各查一遍
  for (const name of ['ENGINE', 'HOST']) {
    const check = `if not exist "%${name}_X64%" if not exist "%${name}_ARM%" set "READY="`;
    assert.equal(lines.filter(line => line.trim() === check).length, 2, name);
  }
  before('下载没有成功', 'copy /y package-lock.json');
  // 每个提前退出的地方都先停住
  lines.forEach((line, index) => { if (/exit \/b/.test(line)) assert.equal(lines[index - 1].trim(), 'pause'); });
});

test('在 Windows 上真的跑一遍开始检查.cmd', { skip: process.platform !== 'win32' }, async t => {
  const env = { ...process.env, NO_PROXY: 'intranet.example', HTTPS_PROXY: 'proxy.example:7890' };
  // 用假的引擎包：npm 装的是文件夹链接，不用联网
  const prepare = (t2, withEngine) => {
    const dir = tempDir(t2, '张三 的文件夹');
    mkdirSync(join(dir, 'src'));
    for (const file of [CMD, 'src/system-proxy.mjs']) cpSync(join(SPIKE, file), join(dir, file));
    const name = '@openai/codex-win32-x64';
    const manifest = { name: 'stub', version: '0.0.0', ...(withEngine && { dependencies: { [name]: 'file:fake-engine' } }) };
    const packages = { '': manifest };
    if (withEngine) {
      const fake = { name, version: '0.0.0' };
      Object.assign(packages, { 'fake-engine': fake, [`node_modules/${name}`]: { resolved: 'fake-engine', link: true } });
      mkdirSync(join(dir, 'fake-engine', dirname(ENGINE_FILES[0])), { recursive: true });
      writeFileSync(join(dir, 'fake-engine', 'package.json'), JSON.stringify(fake));
      for (const file of ENGINE_FILES) writeFileSync(join(dir, 'fake-engine', file), '');
    }
    writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest));
    writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ name: 'stub', version: '0.0.0', lockfileVersion: 3, packages }));
    writeFileSync(join(dir, 'src', 'start.mjs'), `
      import { writeFileSync } from 'node:fs';
      const { NODE_USE_ENV_PROXY, NO_PROXY, HTTPS_PROXY } = process.env;
      writeFileSync('seen.json', JSON.stringify({ NODE_USE_ENV_PROXY, NO_PROXY, HTTPS_PROXY }));
    `);
    writeFileSync(join(dir, '检查报告.md'), '上一次的');
    const has = file => existsSync(join(dir, file));
    const run = () => {
      rmSync(join(dir, 'seen.json'), { force: true });
      const { stdout, stderr } = spawnSync(`"${join(dir, CMD)}"`, { shell: true, env, input: '\r\n\r\n', encoding: 'utf8', timeout: 60_000 });
      return stdout + stderr;
    };
    return { dir, has, run };
  };
  const MARKER = 'node_modules/installed-lock.json';

  await t.test('引擎没下载到：说下载没成功，不启动，下次还会再装', t2 => {
    const { has, run } = prepare(t2, false);
    for (let round = 0; round < 2; round += 1) {
      const output = run();
      assert.match(output, /第一次运行/);
      assert.match(output, /下载没有成功/);
      assert.deepEqual([has('seen.json'), has(MARKER)], [false, false], output);
    }
  });

  await t.test('装好后启动，代理设置正确；再次运行不重装；引擎的任何一个文件被删掉就重装', t2 => {
    const { dir, has, run } = prepare(t2, true);
    const output = run();
    assert.ok(has('seen.json'), output);
    assert.deepEqual([has('检查报告.md'), has(MARKER), has('安装记录.txt')], [false, true, false], output);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'seen.json'), 'utf8')), {
      NODE_USE_ENV_PROXY: '1', NO_PROXY: 'intranet.example,127.0.0.1,localhost', HTTPS_PROXY: 'http://proxy.example:7890',
    });
    const again = run();
    assert.doesNotMatch(again, /第一次运行/);
    assert.ok(has('seen.json'), again);
    assert.doesNotMatch(again, /没有写出报告/);

    for (const file of ENGINE_FILES) {
      rmSync(join(dir, 'fake-engine', file));
      const removed = run();
      // 假引擎包重装后还是缺这个文件，所以接着会说下载没有成功
      assert.match(removed, /第一次运行/, file);
      assert.match(removed, /下载没有成功/, file);
      assert.equal(has('seen.json'), false, removed);
      writeFileSync(join(dir, 'fake-engine', file), '');
      const restored = run();
      assert.ok(has('seen.json'), restored);
    }
  });

  await t.test('程序出错又没有报告时，用中文说明怎么办', t2 => {
    const { dir, run } = prepare(t2, true);
    writeFileSync(join(dir, 'src', 'start.mjs'), 'process.exit(1);');
    assert.match(run(), /没有写出报告/);
    writeFileSync(join(dir, 'src', 'start.mjs'), "import { writeFileSync } from 'node:fs'; writeFileSync('检查报告.md', 'x'); process.exit(1);");
    assert.doesNotMatch(run(), /没有写出报告/);
  });
});
