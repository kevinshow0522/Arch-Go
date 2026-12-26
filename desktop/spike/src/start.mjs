// 入口：登录、跑检查、断开登录、写报告。由 开始检查.cmd 启动，它先设好代理相关的环境变量
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, release, tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { explain, progress, runChecks, unfinishedReport } from './check.mjs';
import { startEngine } from './engine.mjs';
import { listModels, login, LoginError, refresh, revoke } from './login.mjs';
import { renderReport } from './report.mjs';
import { proxySecrets } from './system-proxy.mjs';
import { startToolServer } from './tool-server.mjs';

const REPORT = join(import.meta.dirname, '..', '检查报告.md');
const DISCONNECT = '请到 ChatGPT 的设置里，把名叫 KI Arch 的应用断开。';
const REREGISTER = '如果以前在 ChatGPT 设置里断开过 KI Arch，存着的编号可能失效了：在文件夹地址栏输入 %LOCALAPPDATA%，'
  + '删掉里面的 KI-Arch-Check 文件夹，再双击一次。';
// 它会用到 tool_search，套餐通道不支持；有别的模型时不选它
const UNSUITABLE_MODEL = 'gpt-5.5';

export async function main(overrides = {}) {
  const deps = { login, listModels, refresh, revoke, startEngine, startToolServer, openBrowser, out: console.log, env: process.env, ...overrides };
  const { out, env } = deps;
  let session = null;
  let report;
  const facts = {};
  const notes = [];
  const known = proxySecrets(env);
  const reportFile = deps.paths?.report ?? REPORT;
  const secrets = () => [...Object.values(session ?? {}), ...known];
  const render = () => renderReport(report, { facts: { ...environment(env), ...facts }, notes, secrets: secrets() });
  // 漏网的错误：说一句中文，写好报告再退出。最先装上，后面每一步都可能出错
  const crash = error => {
    const reason = explain(error, secrets());
    out(`检查中断：${reason}`);
    report = unfinishedReport(reason);
    if (session) notes.push(`检查中断时还没有断开这次登录。${DISCONNECT}`);
    try {
      writeFileSync(reportFile, render());
    } catch {
      // 窗口里已经说明了
    }
    process.exit(1);
  };
  process.on('uncaughtException', crash);

  try {
    rmSync(reportFile, { force: true }); // 不让上一次的报告被当成这一次的
  } catch {
    // 删不掉时后面也写不进去，到时直接显示在窗口里
  }
  out('正在准备，请稍等……');
  // 先建临时文件夹：后面问系统时启动的程序会用到它，用不了就早点说
  const root = mkdtempSync(join(deps.paths?.temp ?? tmpdir(), 'ki-arch-check-'));
  const removeRoot = () => {
    try {
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      return true;
    } catch {
      return false;
    }
  };
  process.on('exit', removeRoot); // 窗口中途被关掉时也删
  const { paths = systemPaths(), user = { name: userInfo().username, home: homedir() } } = deps;
  known.push(user.home, user.name);

  try {
    out(progress('login'));
    session = await signIn(deps, paths.host, notes);
    const models = await deps.listModels(session);
    if (models.length) {
      const work = join(root, 'work');
      mkdirSync(work);
      const model = models.find(({ slug }) => slug !== UNSUITABLE_MODEL) ?? models[0];
      facts['全部模型'] = models.map(({ slug }) => slug).join('、');
      facts['使用的模型'] = model.slug;
      report = await runChecks({
        session,
        model,
        out,
        deps: {
          startEngine: deps.startEngine,
          startToolServer: deps.startToolServer,
          now: Date.now,
          secrets: known,
          paths: {
            home: join(root, 'home'), work, desktop: paths.desktop, desktopMissing: paths.desktopMissing, skills: paths.skills,
          },
          // 续期后旧令牌作废，最后要断开的是新的
          refresh: async current => (session = await deps.refresh(current)),
        },
      });
      report.items[0].detail = `能用的模型有 ${models.length} 个。${report.items[0].detail}`;
    } else {
      report = unfinishedReport('登录了，但这个账号里没有可用的模型。');
    }
  } catch (error) {
    report = unfinishedReport(explain(error, secrets()));
  }
  if (session && !await deps.revoke(session)) {
    notes.push(`没能自动断开这次登录。${DISCONNECT}`);
  }
  process.off('exit', removeRoot);
  if (!removeRoot()) notes.push('临时文件夹没有删干净，里面没有登录信息，可以不管。');

  const text = render();
  out('');
  out(`检查结束。结论：${report.conclusion}`);
  try {
    writeFileSync(reportFile, text);
    out('报告在这个文件夹里，文件名是“检查报告.md”。请把它发回来。');
  } catch {
    out('报告存不进这个文件夹，内容显示在下面，请全部复制后发回来：\n');
    out(text);
  }
  process.off('uncaughtException', crash);
}

// 编号先存再登录，出错时带回来的也存，重试就不会在 OpenAI 那边多登记一个应用
async function signIn(deps, file, notes) {
  const saved = readHost(file);
  const registered = Boolean(saved.clientId);
  const remember = ({ clientId, hostId }) => {
    if (clientId) saved.clientId = clientId;
    if (hostId) saved.hostId = hostId;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({ hostId: saved.hostId, clientId: saved.clientId }));
    } catch {
      // 存不下只是下次要重新登记，不耽误这次检查
    }
  };
  remember({ hostId: saved.hostId ?? `urn:uuid:${randomUUID()}` });
  const attempt = async askConsent => {
    try {
      const session = await deps.login({
        saved: { ...saved },
        askConsent,
        openBrowser: async url => {
          await deps.openBrowser(url);
          deps.out('浏览器已打开，请在网页里登录 ChatGPT，并同意使用您的套餐。两分钟内有效。');
        },
      });
      remember(session);
      return session;
    } catch (error) {
      if (error instanceof LoginError) remember(error);
      throw error;
    }
  };
  try {
    return await attempt(false);
  } catch (error) {
    if (registered && ['timeout', 'invalid'].includes(error.code)) notes.push(REREGISTER);
    if (error.code !== 'no_plan') throw error;
    deps.out('刚才没有同意使用套餐。浏览器会再打开一次，请点同意。');
    return attempt(true);
  }
}

function readHost(file) {
  try {
    const { clientId, hostId } = JSON.parse(readFileSync(file, 'utf8'));
    return { clientId, hostId };
  } catch {
    return {};
  }
}

function environment({ HTTPS_PROXY, https_proxy: lower, KI_SYSTEM_PROXY }) {
  const noProxy = KI_SYSTEM_PROXY === 'socks' ? '系统代理是 SOCKS，工具用不了' : '没有用';
  return {
    时间: new Date().toLocaleString('zh-CN'),
    系统: `${process.platform} ${release()} ${process.arch}`,
    Node: process.versions.node,
    引擎: createRequire(import.meta.url)('@openai/codex/package.json').version,
    代理: HTTPS_PROXY || lower ? '用了' : noProxy,
  };
}

function systemPaths() {
  return {
    host: join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'KI-Arch-Check', 'host.json'),
    ...findDesktop(),
    skills: join(homedir(), '.agents', 'skills'),
  };
}

// 桌面可能被移到 OneDrive，要问系统；目录必须真的存在，否则“文件没出现”不说明问题
function findDesktop() {
  let asked = '';
  try {
    const script = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Environment]::GetFolderPath("Desktop")';
    asked = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20_000, windowsHide: true,
    }).trim();
  } catch {
    // 用默认位置
  }
  const desktop = [asked, join(homedir(), 'Desktop')].find(existsSync);
  return { desktop: desktop ?? homedir(), desktopMissing: !desktop };
}

// 不经过命令行解释器，网址里的 & 不会被拆开
async function openBrowser(url) {
  const child = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' });
  await once(child, 'spawn'); // 启动不了时 once 会抛出 error
  child.unref();
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));
  await main();
  process.exit();
}
