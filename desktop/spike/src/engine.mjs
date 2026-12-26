import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';

const CODEX_JS = createRequire(import.meta.url).resolve('@openai/codex/bin/codex.js');
const REQUEST_TIMEOUT_MS = 60_000;
const DISABLED_FEATURES = [
  'shell_tool', 'unified_exec', 'apps', 'plugins', 'remote_plugin',
  'multi_agent', 'image_generation', 'view_image', 'memories',
];
const INHERITED_ENV = [
  'PATH', 'SystemRoot', 'TEMP', 'TMP',
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy',
];
const THREAD_LIMITS = { approvalPolicy: 'never', sandbox: 'read-only' };
// 引擎来要审批时一律拒绝；没列出的请求回错误
const REFUSALS = {
  'item/commandExecution/requestApproval': { decision: 'decline' },
  'item/fileChange/requestApproval': { decision: 'decline' },
  'item/permissions/requestApproval': { permissions: {}, scope: 'turn' },
  'mcpServer/elicitation/request': { action: 'decline', content: null, _meta: null },
  applyPatchApproval: { decision: 'denied' },
  execCommandApproval: { decision: 'denied' },
};

export async function startEngine({
  home, cwd, accessToken, tools, baseUrl = 'https://api.openai.com/v1', env = process.env,
}) {
  await mkdir(home, { recursive: true });
  const childEnv = {};
  for (const key of INHERITED_ENV) if (env[key] !== undefined) childEnv[key] = env[key];
  Object.assign(childEnv, {
    // 引擎看不到用户自己的目录，里面的个人技能等不会进提示词
    CODEX_HOME: home,
    HOME: home,
    USERPROFILE: home,
    ACCESS_TOKEN: accessToken,
    KI_TOKEN: tools.token,
    NO_PROXY: '127.0.0.1,localhost',
  });
  const child = spawn(
    process.execPath,
    [CODEX_JS, 'app-server', '--listen', 'stdio://', ...configArgs(baseUrl, tools.url)],
    { cwd, env: childEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
  );
  const engine = new Engine(child, cwd);
  try {
    await engine.initialize();
  } catch (error) {
    await engine.stop();
    throw error;
  }
  return engine;
}

function configArgs(baseUrl, toolsUrl) {
  const text = JSON.stringify; // 字符串按 TOML 引号写法传
  const settings = {
    model_provider: text('ki'),
    'model_providers.ki.name': text('ChatGPT plan'),
    'model_providers.ki.base_url': text(baseUrl),
    'model_providers.ki.env_key': text('ACCESS_TOKEN'),
    'model_providers.ki.wire_api': text('responses'),
    'model_providers.ki.requires_openai_auth': 'false',
    'model_providers.ki.supports_websockets': 'false',
    'mcp_servers.ki.url': text(toolsUrl),
    'mcp_servers.ki.bearer_token_env_var': text('KI_TOKEN'),
    'mcp_servers.ki.default_tools_approval_mode': text('approve'),
    approval_policy: text('never'),
    sandbox_mode: text('read-only'),
    web_search: text('disabled'),
    'skills.bundled.enabled': 'false',
    // Windows 上引擎不按 USERPROFILE 找用户目录，所以技能清单整段关掉
    'skills.include_instructions': 'false',
    ...Object.fromEntries(DISABLED_FEATURES.map(name => [`features.${name}`, 'false'])),
  };
  return Object.entries(settings).flatMap(([key, value]) => ['-c', `${key}=${value}`]);
}

class Engine {
  #child;
  #cwd;
  #nextId = 0;
  #pending = new Map(); // 请求 id → 等回应
  #turns = new Map(); // 会话 id → 正在跑的一轮
  #failure = null;
  #stderr = '';

  constructor(child, cwd) {
    this.#child = child;
    this.#cwd = cwd;
    child.stderr.setEncoding('utf8').on('data', chunk => {
      this.#stderr = (this.#stderr + chunk).slice(-4000);
    });
    child.stdin.on('error', () => {}); // 引擎已退出时写入会报错，由 exit 处理
    child.on('error', error => this.#fail('引擎启动失败', error.message));
    child.on('exit', () => this.#fail('引擎已退出', this.#stderr));
    createInterface({ input: child.stdout }).on('line', line => this.#receive(line));
  }

  async initialize() {
    await this.#request('initialize', {
      clientInfo: { name: 'ki_arch_desktop', title: 'KI Arch Desktop', version: '0.0.0' },
    });
    this.#send({ method: 'initialized' });
  }

  async newThread({ model, instructions }) {
    const { thread } = await this.#request('thread/start', {
      model, cwd: this.#cwd, baseInstructions: instructions, ...THREAD_LIMITS,
    });
    return thread.id;
  }

  async resumeThread(threadId) {
    await this.#request('thread/resume', { threadId, cwd: this.#cwd, ...THREAD_LIMITS });
  }

  async run(threadId, input, { timeoutMs }) {
    const turn = { id: null, early: [], text: '', usage: null, lastError: null };
    const completed = new Promise((resolve, reject) => Object.assign(turn, { resolve, reject }));
    completed.catch(() => {}); // turn/start 先失败时没人等它
    this.#turns.set(threadId, turn);
    const started = this.#request('turn/start', { threadId, input: [{ type: 'text', text: input }] })
      .then(response => {
        turn.id = response.turn.id;
        for (const [method, params] of turn.early.splice(0)) this.#notify(method, params);
        return turn.id;
      });
    let timer;
    const timeout = new Promise(resolve => {
      timer = setTimeout(resolve, timeoutMs, null);
    });
    try {
      const done = await Promise.race([started.then(() => completed), timeout]);
      if (done) {
        const error = done.status === 'completed' ? null : done.error;
        return {
          status: done.status === 'completed' ? 'completed' : 'failed',
          text: turn.text,
          errorCode: errorCodeOf(error),
          errorMessage: error?.message ?? null,
          usage: turn.usage,
        };
      }
      // 超时：打断这一轮，不等它慢慢结束
      started
        .then(turnId => this.#request('turn/interrupt', { threadId, turnId }))
        .catch(() => {});
      return { status: 'timeout', text: turn.text, errorCode: null, errorMessage: turn.lastError, usage: turn.usage };
    } finally {
      clearTimeout(timer);
      this.#turns.delete(threadId);
    }
  }

  // 先关输入让引擎自己退出（Windows 上杀外层进程杀不到里面的引擎），不退再强杀
  async stop() {
    const child = this.#child;
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.stdin.end();
      const terminate = setTimeout(() => child.kill(), 5000);
      const kill = setTimeout(() => child.kill('SIGKILL'), 8000);
      await exited;
      clearTimeout(terminate);
      clearTimeout(kill);
    }
    child.stdout.destroy();
    child.stderr.destroy();
  }

  #send(message) {
    this.#child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  #request(method, params) {
    if (this.#failure) return Promise.reject(this.#failure);
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error('引擎长时间没有回应'));
      }, REQUEST_TIMEOUT_MS);
      this.#pending.set(id, {
        resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); },
      });
      this.#send({ id, method, params });
    });
  }

  #receive(line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const { id, method, params, result, error } = message;
    if (method === undefined) {
      const waiting = this.#pending.get(id);
      this.#pending.delete(id);
      if (error) waiting?.reject(Object.assign(new Error('引擎拒绝了请求'), { detail: error.message }));
      else waiting?.resolve(result);
    } else if (id !== undefined) {
      const refusal = REFUSALS[method];
      this.#send(refusal ? { id, result: refusal } : { id, error: { code: -32601, message: '不支持' } });
    } else {
      this.#notify(method, params);
    }
  }

  #notify(method, params) {
    const turn = this.#turns.get(params?.threadId);
    if (!turn) return;
    // 这一轮的编号到手前先存着；到手后只认自己的，上一轮超时后迟到的通知丢掉
    if (!turn.id) return void turn.early.push([method, params]);
    const turnId = params.turnId ?? params.turn?.id;
    if (turnId && turnId !== turn.id) return;
    if (method === 'item/completed' && params.item.type === 'agentMessage') turn.text = params.item.text;
    else if (method === 'thread/tokenUsage/updated') turn.usage = params.tokenUsage;
    // 引擎重试时报的原因，例如连不上网；超时后靠它说明为什么
    else if (method === 'error') turn.lastError = params.error.additionalDetails ?? params.error.message;
    else if (method === 'turn/completed') turn.resolve(params.turn);
  }

  #fail(message, detail) {
    if (this.#failure) return;
    this.#failure = Object.assign(new Error(message), { detail });
    for (const waiting of this.#pending.values()) waiting.reject(this.#failure);
    this.#pending.clear();
    for (const turn of this.#turns.values()) turn.reject(this.#failure);
  }
}

function errorCodeOf(error) {
  const info = error?.codexErrorInfo;
  if (!info) return null;
  return typeof info === 'string' ? info : Object.keys(info)[0];
}
