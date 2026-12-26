// 用 ChatGPT 登录（OAuth + PKCE，本机回调）。令牌只在内存里，不写盘、不打印、不进错误信息。
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createLocalJWKSet, jwtVerify } from 'jose';

const ISSUER = 'https://auth.openai.com';
const RESOURCE = 'https://api.openai.com/v1';
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const REGISTER_CLIENT_ID = 'dynamic_agent_client';
const CALLBACK_PATH = '/auth/callback';
const PREFERRED_PORT = 1455;
const REQUEST_TIMEOUT_MS = 30_000;
const CLOCK_TOLERANCE_S = 60;
const CALLBACK_PAGE = '<!doctype html><meta charset="utf-8"><title>KI Arch</title>'
  + '<p>已收到登录结果，请回到 KI Arch 查看。这个页面可以关掉了。</p>';

const MESSAGES = {
  denied: '您在浏览器里拒绝了授权，请重新登录并点同意。',
  no_plan: '登录时没有同意使用 ChatGPT 套餐，请重新登录并同意使用套餐。',
  timeout: '一直没有等到登录完成，请重新登录并在浏览器里完成操作。',
  network: '连接 OpenAI 失败，请检查网络或代理设置后再试。',
  invalid: '登录结果没有通过安全校验，请重新登录。',
  refused: 'OpenAI 拒绝了这次请求，可能是所在地区、代理或账号权限的限制；重新登录不能解决。',
};
const BUSY_MESSAGE = 'OpenAI 现在繁忙或限制了请求次数，请稍后再试。';

export class LoginError extends Error {
  // status 是 HTTP 状态码；clientId、hostId 供调用方保存后重试，免得重新注册
  constructor(code, message = MESSAGES[code], status = null) {
    super(message);
    this.name = 'LoginError';
    this.code = code;
    this.status = status;
    this.clientId = null;
    this.hostId = null;
  }
}

export async function login({ saved = {}, openBrowser, timeoutMs = 120_000, issuer = ISSUER, askConsent = false }) {
  const known = {
    clientId: saved.clientId === REGISTER_CLIENT_ID ? undefined : saved.clientId,
    hostId: saved.hostId ?? `urn:uuid:${randomUUID()}`,
  };
  return withIds(known, () => authorize(known, { openBrowser, timeoutMs, issuer, askConsent }));
}

// known.clientId 在首次注册拿到新值时补上，之后出错也能带出去
async function authorize(known, { openBrowser, timeoutMs, issuer, askConsent }) {
  const { clientId: savedClientId, hostId } = known;
  const [state, nonce, verifier] = [randomText(), randomText(), randomText()];

  const server = createServer();
  let redirectUri;
  let params;
  try {
    redirectUri = `http://127.0.0.1:${await listen(server)}${CALLBACK_PATH}`;
    const url = new URL(`${issuer}/api/accounts/authorize`);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: savedClientId ?? REGISTER_CLIENT_ID,
      ...(!savedClientId && { agent_name_hint: 'KI Arch' }),
      ext_agent_host_id: hostId,
      redirect_uri: redirectUri,
      scope: SCOPE,
      resource: RESOURCE,
      state,
      nonce,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      ...(askConsent && { prompt: 'consent' }),
    }).toString();
    params = await waitForCallback(server, () => openBrowser(url.href), timeoutMs);
  } finally {
    await close(server);
  }

  if (params.get('state') !== state) throw new LoginError('invalid');
  const returned = params.get('client_id');
  if (returned !== REGISTER_CLIENT_ID) known.clientId ??= returned || undefined;
  if (params.get('error') === 'access_denied') throw new LoginError('denied');
  const code = params.get('code');
  // 首次注册必须发下新的 client_id；再次登录可以不带，带了就得和保存的一致
  const clientId = savedClientId ?? returned;
  if (params.has('error') || !code || !clientId || clientId === REGISTER_CLIENT_ID
    || (returned && returned !== clientId)) {
    throw new LoginError('invalid');
  }

  const tokens = await requestTokens(issuer, {
    grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: redirectUri,
  }, 'OpenAI 没有接受这次登录，请重新登录。');
  const session = { ...tokenFields(tokens), clientId, hostId };
  try {
    if (!String(tokens.scope).split(' ').includes(PLAN_SCOPE)) throw new LoginError('no_plan');
    const claims = await verifyIdToken(tokens.id_token, { issuer, clientId, nonce });
    return { ...session, email: claims.email ?? '' };
  } catch (error) {
    await revoke(session, { issuer }); // 发下来的令牌用不上了；断不开也只报原来的原因
    throw error;
  }
}

export async function refresh(session, { issuer = ISSUER } = {}) {
  return withIds(session, () => renew(session, issuer));
}

async function renew(session, issuer) {
  const tokens = await requestTokens(issuer, {
    grant_type: 'refresh_token', client_id: session.clientId, refresh_token: session.refreshToken,
  }, '登录已失效，请重新登录。');
  return { ...session, ...tokenFields(tokens) };
}

export async function revoke(session, { issuer = ISSUER } = {}) {
  try {
    const { revocation_endpoint: endpoint } = await discover(issuer);
    const { ok } = await request(endpoint, postForm({
      token: session.refreshToken, token_type_hint: 'refresh_token', client_id: session.clientId,
    }));
    return ok;
  } catch {
    return false;
  }
}

export async function listModels(session, { apiBase = RESOURCE } = {}) {
  return withIds(session, () => fetchModels(session, apiBase));
}

async function fetchModels(session, apiBase) {
  const response = await request(`${apiBase}/models`, {
    headers: { authorization: `Bearer ${session.accessToken}` },
  });
  if (response.status === 401) throw new LoginError('invalid', '登录已失效，请重新登录。', 401);
  const failed = '读取模型列表失败，请稍后再试。';
  const { models } = readJson(response, failed);
  if (!Array.isArray(models)) throw new LoginError('invalid', failed);
  return models.filter(model => model.visibility === 'list')
    .map(model => ({ slug: model.slug, name: model.display_name }));
}

// known 里的值在出错时才读：首次注册的 clientId 是中途补上的
async function withIds(known, run) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof LoginError) {
      error.clientId = known.clientId === REGISTER_CLIENT_ID ? null : known.clientId ?? null;
      error.hostId = known.hostId ?? null;
    }
    throw error;
  }
}

const randomText = () => randomBytes(32).toString('base64url');

// 只监听本机；1455 用不了（被占用或被系统保留）就让系统分配
async function listen(server) {
  for (const port of [PREFERRED_PORT, 0]) {
    server.listen(port, '127.0.0.1');
    try {
      await once(server, 'listening');
      return server.address().port;
    } catch {
      // 换下一个端口
    }
  }
  throw new LoginError('network', '本机无法开启登录回调端口，请关闭占用网络的程序后再试。');
}

function waitForCallback(server, openBrowser, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new LoginError('timeout')), timeoutMs);
    const settle = (finish, value) => {
      clearTimeout(timer);
      finish(value);
    };
    let received = false;
    server.on('request', (request, response) => {
      // 不用 new URL：本机乱发来的路径（如 //）会让它抛错
      const [path, ...query] = request.url.split('?');
      if (received || path !== CALLBACK_PATH) {
        response.writeHead(404, { connection: 'close' }).end();
        return;
      }
      received = true;
      // 页面发完再往下走，免得关端口时把它截断
      response.on('close', () => settle(resolve, new URLSearchParams(query.join('?'))));
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' });
      response.end(CALLBACK_PAGE);
    });
    Promise.resolve().then(openBrowser).catch(() => {
      settle(reject, new LoginError('invalid', '打不开浏览器，请先设置默认浏览器后再试。'));
    });
  });
}

function close(server) {
  return new Promise(resolve => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

// 走全局 fetch，所以 NODE_USE_ENV_PROXY=1 时经过代理。原始异常不带出去
async function request(url, init) {
  let response;
  let text;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    text = await response.text();
  } catch {
    throw new LoginError('network');
  }
  if (response.status === 429 || response.status >= 500) {
    throw new LoginError('network', BUSY_MESSAGE, response.status);
  }
  return { ok: response.ok, status: response.status, text };
}

function readJson({ ok, status, text }, message) {
  // 403 是地区、代理或账号权限的限制，重新登录没有用
  if (status === 403) throw new LoginError('refused', undefined, status);
  if (ok) {
    try {
      const value = JSON.parse(text);
      if (value && typeof value === 'object') return value;
    } catch {
      // 解析错误会引用原文，不能带出去
    }
  }
  throw new LoginError('invalid', message, ok ? null : status);
}

const postForm = form => ({ method: 'POST', body: new URLSearchParams(form) });

async function requestTokens(issuer, form, failed) {
  const response = await request(`${issuer}/api/accounts/oauth/token`, postForm({ ...form, resource: RESOURCE }));
  const tokens = readJson(response, failed);
  if (!tokens.access_token || !tokens.refresh_token || !(tokens.expires_in > 0)) {
    throw new LoginError('invalid', failed);
  }
  return tokens;
}

function tokenFields(tokens) {
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + tokens.expires_in * 1000,
  };
}

async function discover(issuer) {
  return readJson(await request(`${issuer}/.well-known/openid-configuration`), MESSAGES.invalid);
}

async function verifyIdToken(idToken, { issuer, clientId, nonce }) {
  const { jwks_uri: jwksUri } = await discover(issuer);
  // 公钥自己取，和其他请求走同一条路（代理、超时、错误分类）
  const keys = readJson(await request(jwksUri), MESSAGES.invalid);
  let payload;
  try {
    ({ payload } = await jwtVerify(idToken, createLocalJWKSet(keys), {
      issuer, audience: clientId, requiredClaims: ['exp', 'nonce'], clockTolerance: CLOCK_TOLERANCE_S,
    }));
  } catch {
    throw new LoginError('invalid');
  }
  if (payload.nonce !== nonce) throw new LoginError('invalid');
  return payload;
}
