// 用 ChatGPT 登录（OAuth + PKCE，本机回调）时和 OpenAI 的往来。不写盘、不写日志；
// 令牌、授权码、编号和邮箱都不进错误信息
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import type {Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import {createLocalJWKSet, jwtVerify} from 'jose';
import type {JSONWebKeySet} from 'jose';

const ISSUER = 'https://auth.openai.com';
const RESOURCE = 'https://api.openai.com/v1';
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const REGISTER_CLIENT_ID = 'dynamic_agent_client';
const CALLBACK_PATH = '/auth/callback';
const PREFERRED_PORT = 1455;
const LOGIN_MS = 120_000;
const REQUEST_MS = 30_000;
const CLOCK_TOLERANCE_S = 60;
// 它会用到 tool_search，套餐通道不支持
const UNSUITABLE_MODEL = 'gpt-5.5';
const CALLBACK_PAGE = '<!doctype html><meta charset="utf-8"><title>KI Arch</title>'
  + '<p>已收到登录结果，请回到 KI Arch 查看。这个页面可以关掉了。</p>';
const STRAY_PAGE = '<!doctype html><meta charset="utf-8"><title>KI Arch</title>'
  + '<p>这不是这次登录的结果。请在 KI Arch 最后打开的那个网页里登录。</p>';

const MESSAGES = {
  denied: '您在浏览器里拒绝了授权，请重新登录并点同意。',
  no_plan: '登录时没有同意使用 ChatGPT 套餐，请重新登录并同意使用套餐。',
  timeout: '一直没有等到登录完成，请重新登录并在浏览器里完成操作。',
  cancelled: '已取消登录。',
  network: '连接 OpenAI 失败，请检查网络或代理设置后再试。',
  invalid: '登录结果没有通过安全校验，请重新登录。',
  refused: 'OpenAI 拒绝了这次请求，可能是所在地区、代理或账号权限的限制；重新登录不能解决。',
  no_browser: '打不开浏览器，请先设置默认浏览器后再试。',
  signed_out: '还没有登录 ChatGPT，请先登录。',
};
const BUSY = 'OpenAI 现在繁忙或限制了请求次数，请稍后再试。';
const ODD = 'OpenAI 这次没有正常回答，请稍后再试。';
const PORTAL = '收到的不是 OpenAI 的回答。如果用的是酒店、机场这类要先登录的 Wi-Fi，请先在浏览器里登录它；否则请检查代理设置。';
const EXPIRED = '登录已失效，请重新登录。';

export type LoginErrorCode = keyof typeof MESSAGES;

// 和 ApiError 一样有 code、message、details，界面可以同样处理
export class LoginError extends Error {
  code: LoginErrorCode;
  details = null;
  status: number | null; // OpenAI 回的状态码

  constructor(code: LoginErrorCode, message = MESSAGES[code], status: number | null = null) {
    super(message);
    this.name = 'LoginError';
    this.code = code;
    this.status = status;
  }
}

// Electron 的 net.fetch 和 Node 的 fetch 都合用
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
// 这台电脑在 OpenAI 那边的登记。沿用它，就不会每次登录都多登记一个应用
export type Registration = {clientId?: string; hostId: string};
export type Session = {accessToken: string; refreshToken: string; expiresAt: number; clientId: string; hostId: string};
export type Model = {slug: string; name: string};

export type SignInOptions = {
  saved: Registration;
  openBrowser: (url: string) => unknown;
  fetch: Fetch;
  issuer?: string;
  timeoutMs?: number;
  askConsent?: boolean; // 让 OpenAI 重新问一次同不同意
  signal?: AbortSignal; // 取消登录
  onRegistered?: (clientId: string) => void; // 登录后来失败了，编号也要留着
};
type AuthOptions = {fetch: Fetch; issuer?: string};
type Exchange = AuthOptions & {issuer: string; clientId: string; hostId: string; code: string; verifier: string; redirectUri: string; nonce: string};
type Answer = {ok: boolean; status: number; text: string};

export const newHostId = () => `urn:uuid:${randomUUID()}`;
const randomText = () => randomBytes(32).toString('base64url');

export async function signIn(options: SignInOptions): Promise<Session> {
  const {saved, openBrowser, fetch, issuer = ISSUER, timeoutMs = LOGIN_MS, signal = new AbortController().signal} = options;
  const [state, nonce, verifier] = [randomText(), randomText(), randomText()];

  const server = createServer();
  let redirectUri: string;
  let params: URLSearchParams;
  try {
    redirectUri = `http://127.0.0.1:${await listen(server)}${CALLBACK_PATH}`;
    const url = new URL(`${issuer}/api/accounts/authorize`);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: saved.clientId ?? REGISTER_CLIENT_ID,
      ...(!saved.clientId && {agent_name_hint: 'KI Arch'}),
      ext_agent_host_id: saved.hostId,
      redirect_uri: redirectUri,
      scope: SCOPE,
      resource: RESOURCE,
      state,
      nonce,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      ...(options.askConsent && {prompt: 'consent'}),
    }).toString();
    params = await waitForCallback(server, state, () => openBrowser(url.href), timeoutMs, signal);
  } finally {
    await close(server);
  }

  const returned = params.get('client_id');
  if (!saved.clientId && returned && returned !== REGISTER_CLIENT_ID) options.onRegistered?.(returned);
  if (params.get('error') === 'access_denied') throw new LoginError('denied');
  const code = params.get('code');
  // 首次注册必须发下新的 client_id；再次登录可以不带，带了就得和保存的一致
  const clientId = saved.clientId ?? returned;
  if (params.has('error') || !code || !clientId || clientId === REGISTER_CLIENT_ID || (returned && returned !== clientId)) {
    throw new LoginError('invalid');
  }
  return orCancelled(exchange({fetch, issuer, clientId, hostId: saved.hostId, code, verifier, redirectUri, nonce}, signal), signal);
}

// 取消以后也做完：可能已经发下令牌，要断开
async function exchange({fetch, issuer, clientId, hostId, code, verifier, redirectUri, nonce}: Exchange, signal: AbortSignal): Promise<Session> {
  const tokens = await requestTokens({fetch, issuer}, {
    grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: redirectUri,
  }, 'OpenAI 没有接受这次登录，请重新登录。');
  const session = {...tokenFields(tokens), clientId, hostId};
  try {
    if (!String(tokens.scope).split(' ').includes(PLAN_SCOPE)) throw new LoginError('no_plan');
    await verifyIdToken(tokens.id_token, {fetch, issuer, clientId, nonce});
    if (signal.aborted) throw new LoginError('cancelled');
    return session;
  } catch (error) {
    await revoke(session, {fetch, issuer}); // 发下来的令牌用不上了；断不开也只报原来的原因
    throw error;
  }
}

export async function refresh(session: Session, {fetch, issuer = ISSUER}: AuthOptions): Promise<Session> {
  const tokens = await requestTokens({fetch, issuer}, {
    grant_type: 'refresh_token', client_id: session.clientId, refresh_token: session.refreshToken,
  }, EXPIRED);
  return {...session, ...tokenFields(tokens)};
}

// 返回有没有断开
export async function revoke(session: Session, {fetch, issuer = ISSUER}: AuthOptions): Promise<boolean> {
  try {
    const {revocation_endpoint: endpoint} = await discover({fetch, issuer});
    const {ok} = await request(fetch, endpoint, postForm({
      token: session.refreshToken, token_type_hint: 'refresh_token', client_id: session.clientId,
    }));
    return ok;
  } catch {
    return false;
  }
}

export async function listModels(session: {accessToken: string}, {fetch, apiBase = RESOURCE}: {fetch: Fetch; apiBase?: string}): Promise<Model[]> {
  const response = await request(fetch, `${apiBase}/models`, {headers: {authorization: `Bearer ${session.accessToken}`}, redirect: 'error'});
  if (response.status === 400) throw new LoginError('network', ODD, 400); // 是请求不对，不是登录失效
  const {models} = readJson(response, EXPIRED);
  if (!Array.isArray(models)) throw new LoginError('network', ODD);
  return models.filter(model => model?.visibility === 'list' && model.slug !== UNSUITABLE_MODEL)
    .map(model => ({slug: String(model.slug), name: String(model.display_name ?? model.slug)}));
}

// 只监听本机；1455 用不了（被占用或被系统保留）就让系统分配
async function listen(server: Server): Promise<number> {
  for (const port of [PREFERRED_PORT, 0]) {
    server.listen(port, '127.0.0.1');
    try {
      await once(server, 'listening');
      return (server.address() as AddressInfo).port;
    } catch {
      // 换下一个端口
    }
  }
  throw new LoginError('network', '本机无法开启登录回调端口，请关闭占用网络的程序后再试。');
}

// 别的网页也能往这个端口发请求，所以只认这次的 state；认不出的不理，接着等
function waitForCallback(server: Server, state: string, openBrowser: () => unknown, timeoutMs: number, signal: AbortSignal): Promise<URLSearchParams> {
  if (signal.aborted) throw new LoginError('cancelled');
  const {promise, resolve, reject} = Promise.withResolvers<URLSearchParams>();
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  let received = false;
  let stray = false;
  const timer = setTimeout(() => reject(new LoginError(stray ? 'invalid' : 'timeout')), timeoutMs);
  server.on('request', (request, response) => {
    // 不用 new URL：本机乱发来的路径（如 //）会让它抛错
    const [path, ...query] = request.url!.split('?');
    if (received || path !== CALLBACK_PATH || request.method !== 'GET' || request.headers.host !== host) {
      response.writeHead(404, {connection: 'close'}).end();
      return;
    }
    const params = new URLSearchParams(query.join('?'));
    if (params.get('state') !== state) {
      stray = true;
      response.writeHead(400, {'content-type': 'text/html; charset=utf-8', connection: 'close'}).end(STRAY_PAGE);
      return;
    }
    received = true;
    // 页面发完再往下走，免得关端口时把它截断
    response.on('close', () => resolve(params));
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', connection: 'close'});
    response.end(CALLBACK_PAGE);
  });
  Promise.resolve().then(openBrowser).catch(() => {
    reject(new LoginError('no_browser'));
  });
  return orCancelled(promise, signal).finally(() => clearTimeout(timer));
}

function orCancelled<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  const {promise, reject} = Promise.withResolvers<never>();
  const cancel = () => reject(new LoginError('cancelled'));
  if (signal.aborted) cancel();
  signal.addEventListener('abort', cancel, {once: true});
  return Promise.race([work, promise]);
}

function close(server: Server): Promise<void> {
  return new Promise(resolve => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

// 原始异常不带出去，里面可能有网址和路径
async function request(fetch: Fetch, url: string, init: RequestInit = {}): Promise<Answer> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, {...init, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(REQUEST_MS)});
    text = await response.text();
  } catch {
    throw new LoginError('network');
  }
  if (response.status === 429 || response.status >= 500) throw new LoginError('network', BUSY, response.status);
  return {ok: response.ok, status: response.status, text};
}

// OpenAI 只有回 400、401 才是不认这次登录，这时用 rejected 说明；别的都不能证明登录没用了
function readJson({ok, status, text}: Answer, rejected: string): any {
  // 403 是地区、代理或账号权限的限制，重新登录没有用
  if (status === 403) throw new LoginError('refused', undefined, status);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // 解析错误会引用原文，不能带出去
  }
  if (!value || typeof value !== 'object') throw new LoginError('network', PORTAL, status);
  if (ok) return value;
  if (status === 400 || status === 401) throw new LoginError('invalid', rejected, status);
  throw new LoginError('network', ODD, status);
}

// 带令牌的请求都不跟着转向走，免得把令牌交给别的网址
const postForm = (form: Record<string, string>): RequestInit => ({method: 'POST', body: new URLSearchParams(form), redirect: 'error'});

async function requestTokens({fetch, issuer}: AuthOptions, form: Record<string, string>, rejected: string) {
  const response = await request(fetch, `${issuer}/api/accounts/oauth/token`, postForm({...form, resource: RESOURCE}));
  const tokens = readJson(response, rejected);
  if (!tokens.access_token || !tokens.refresh_token || !(tokens.expires_in > 0)) throw new LoginError('network', ODD);
  return tokens;
}

const tokenFields = (tokens: any) => ({
  accessToken: String(tokens.access_token),
  refreshToken: String(tokens.refresh_token),
  expiresAt: Date.now() + tokens.expires_in * 1000,
});

async function discover({fetch, issuer}: AuthOptions) {
  return readJson(await request(fetch, `${issuer}/.well-known/openid-configuration`), MESSAGES.invalid);
}

async function verifyIdToken(idToken: string, {fetch, issuer, clientId, nonce}: AuthOptions & {issuer: string; clientId: string; nonce: string}) {
  const {jwks_uri: jwksUri} = await discover({fetch, issuer});
  // 公钥自己取，和其他请求走同一条路（代理、超时、错误分类）
  const keys: JSONWebKeySet = readJson(await request(fetch, jwksUri), MESSAGES.invalid);
  let nonceInToken: unknown;
  try {
    const {payload} = await jwtVerify(idToken, createLocalJWKSet(keys), {
      issuer, audience: clientId, requiredClaims: ['exp', 'nonce'], clockTolerance: CLOCK_TOLERANCE_S,
    });
    nonceInToken = payload.nonce;
  } catch {
    throw new LoginError('invalid');
  }
  if (nonceInToken !== nonce) throw new LoginError('invalid');
}
