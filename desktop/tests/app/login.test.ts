// 登录都要用本机的 1455 端口，所以全放在这一个文件里，一个接一个跑
import assert from 'node:assert/strict';
import {createCipheriv, createDecipheriv, createHash, randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createServer, get, request} from 'node:http';
import type {IncomingMessage} from 'node:http';
import path from 'node:path';
import {test} from 'node:test';
import type {TestContext} from 'node:test';
import {setTimeout as sleep} from 'node:timers/promises';
import {openAccount} from '../../src/app/login.ts';
import type {Account, AccountOptions, AccountState, Crypt} from '../../src/app/login.ts';
import {listModels, LoginError, newHostId, refresh, revoke, signIn as openAiSignIn} from '../../src/app/openai-auth.ts';
import type {Fetch, SignInOptions} from '../../src/app/openai-auth.ts';
import {tempDir} from '../helpers.ts';
import {startFakeAuth} from './fake-auth.ts';
import type {FakeAuth} from './fake-auth.ts';

const CHINESE = /[\u4e00-\u9fff]/;
const EMAIL = 'user@example.com';

// 不能出现在错误、提示和界面数据里的东西
const secretsOf = (fake: FakeAuth) => [...fake.issued, ...fake.codes, EMAIL,
  ...fake.requests.authorize.flatMap(query => [query.state, query.nonce, query.ext_agent_host_id]),
  ...fake.requests.token.map(form => form.client_id)];

function hides(shown: string, secrets: string[]): void {
  for (const secret of secrets) assert.ok(!shown.includes(secret), `带出了不该带的内容：${shown}`);
}

// 返回那个错误，便于接着检查字段
async function rejectsWith(promise: Promise<unknown>, code: string, fake?: FakeAuth): Promise<LoginError> {
  const error = await promise.then(() => assert.fail(`应当失败：${code}`), (caught: unknown) => caught);
  assert.ok(error instanceof LoginError, String(error));
  assert.equal(error.code, code, error.message);
  assert.match(error.message, CHINESE);
  assert.equal(error.cause, undefined);
  if (fake) hides(`${error.message}\n${error.stack}\n${JSON.stringify(error)}`, secretsOf(fake));
  return error;
}

// 监听成功返回关闭函数，端口被占返回 undefined
async function occupy(port: number): Promise<(() => Promise<void>) | undefined> {
  const server = createServer();
  server.listen(port, '127.0.0.1');
  try {
    await once(server, 'listening');
  } catch {
    return undefined;
  }
  return () => new Promise(resolve => server.close(() => resolve()));
}

const redirectOf = (url: string) => new URL(url).searchParams.get('redirect_uri')!;
const portOf = (redirectUri: string) => Number(new URL(redirectUri).port);
// 浏览器：打开授权页，跟着跳回本机回调
const visit = async (url: string) => (await fetch(url)).text();

// ---- 和 OpenAI 打交道：第 0 步搬过来的测试 ----

async function setUp(t: TestContext) {
  const fake = await startFakeAuth();
  t.after(() => fake.close());
  const pages: Promise<string>[] = [];
  const registered: string[] = [];
  const openBrowser = (url: string) => {
    const page = visit(url);
    pages.push(page);
    return page;
  };
  const signIn = (options: Partial<SignInOptions> = {}) => openAiSignIn({
    saved: {hostId: newHostId()}, openBrowser, fetch, issuer: fake.issuer, timeoutMs: 5000,
    onRegistered: clientId => registered.push(clientId), ...options,
  });
  return {fake, signIn, pages, registered, auth: {fetch, issuer: fake.issuer}, api: {fetch, apiBase: fake.apiBase}};
}

test('首次登录拿到 client_id，第二次沿用', async t => {
  const {fake, signIn, pages, registered} = await setUp(t);
  const before = Date.now();
  const first = await signIn();

  const [query] = fake.requests.authorize;
  assert.equal(query.client_id, 'dynamic_agent_client');
  assert.equal(query.agent_name_hint, 'KI Arch');
  assert.equal(query.response_type, 'code');
  assert.equal(query.scope, 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct');
  assert.equal(query.resource, 'https://api.openai.com/v1');
  assert.equal(query.code_challenge_method, 'S256');
  assert.match(query.ext_agent_host_id, /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(query.redirect_uri, /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);

  const [exchange] = fake.requests.token;
  assert.match(exchange.contentType, /^application\/x-www-form-urlencoded/);
  assert.equal(exchange.client_id, first.clientId);

  assert.notEqual(first.clientId, 'dynamic_agent_client');
  assert.deepEqual(registered, [first.clientId]);
  assert.equal(first.hostId, query.ext_agent_host_id);
  assert.ok(!JSON.stringify(first).includes(EMAIL), '邮箱用不上，不带出来');
  assert.ok(fake.issued.includes(first.accessToken));
  assert.ok(fake.issued.includes(first.refreshToken));
  assert.ok(first.expiresAt >= before + 3600_000 && first.expiresAt <= Date.now() + 3600_000);

  const page = await pages[0];
  assert.match(page, /回到 KI Arch/);
  hides(page, [exchange.code, ...fake.issued]);

  // 再次登录时回调可以不带 client_id
  fake.callback = ({client_id, ...rest}) => rest;
  const second = await signIn({saved: {clientId: first.clientId, hostId: first.hostId}});
  const again = fake.requests.authorize[1];
  assert.equal(again.client_id, first.clientId);
  assert.ok(!('agent_name_hint' in again));
  assert.equal(again.ext_agent_host_id, first.hostId);
  assert.equal(second.clientId, first.clientId);
  for (const key of ['state', 'nonce', 'code_challenge']) assert.notEqual(again[key], query[key]);
});

test('首次注册的回调没给出 client_id 就算没注册完', async t => {
  const {fake, signIn} = await setUp(t);
  for (const clientId of [undefined, 'dynamic_agent_client']) {
    fake.callback = ({client_id, ...rest}) => (clientId ? {...rest, client_id: clientId} : rest);
    await rejectsWith(signIn(), 'invalid', fake);
  }
  assert.equal(fake.requests.token.length, 0);
});

test('state 不对就拒绝，不去换令牌', async t => {
  const {fake, signIn} = await setUp(t);
  fake.callback = params => ({...params, state: 'wrong'});
  await rejectsWith(signIn({timeoutMs: 200}), 'invalid', fake);
  assert.equal(fake.requests.token.length, 0);
});

test('nonce、签发者、受众、过期任一不对就拒绝', async t => {
  const cases: Record<string, Record<string, unknown>> = {
    nonce: {nonce: 'wrong'},
    签发者: {iss: 'https://evil.example'},
    受众: {aud: 'someone-else'},
    过期: {exp: Math.floor(Date.now() / 1000) - 3600},
  };
  for (const [name, change] of Object.entries(cases)) {
    await t.test(name, async t => {
      const {fake, signIn} = await setUp(t);
      fake.claims = claims => ({...claims, ...change});
      await rejectsWith(signIn(), 'invalid', fake);
      assert.equal(fake.requests.token.length, 1);
    });
  }
});

test('ID 令牌签名不对就拒绝', async t => {
  const {fake, signIn} = await setUp(t);
  fake.foreignKey = true;
  await rejectsWith(signIn(), 'invalid', fake);
});

test('回调里的 client_id 和保存的不同就拒绝', async t => {
  const {fake, signIn} = await setUp(t);
  fake.callback = params => ({...params, client_id: 'client-other'});
  await rejectsWith(signIn({saved: {clientId: 'client-saved', hostId: newHostId()}}), 'invalid', fake);
  assert.equal(fake.requests.token.length, 0);
});

test('用户点拒绝', async t => {
  const {fake, signIn} = await setUp(t);
  fake.callback = ({state}) => ({error: 'access_denied', state});
  await rejectsWith(signIn(), 'denied', fake);
  assert.equal(fake.requests.token.length, 0);

  // state 不对的拒绝不可信
  fake.callback = () => ({error: 'access_denied', state: 'wrong'});
  await rejectsWith(signIn({timeoutMs: 200}), 'invalid', fake);
});

test('登录了但没同意用套餐', async t => {
  const {fake, signIn} = await setUp(t);
  fake.scope = 'openid profile email offline_access resource.invoke';
  await rejectsWith(signIn(), 'no_plan', fake);
});

test('别的路径返回 404，不影响这次登录', async t => {
  const {fake, signIn} = await setUp(t);
  const statuses: number[] = [];
  const session = await signIn({
    openBrowser: async url => {
      const callback = new URL(redirectOf(url));
      for (const other of ['/favicon.ico', '/callback?code=x&state=y']) {
        statuses.push((await fetch(new URL(other, callback))).status);
      }
      // fetch 发不出的怪路径
      const [odd] = await once(get({host: '127.0.0.1', port: callback.port, path: '//'}), 'response') as [IncomingMessage];
      odd.resume();
      statuses.push(odd.statusCode!);
      await visit(url);
    },
  });
  assert.deepEqual(statuses, [404, 404, 404]);
  assert.ok(fake.issued.includes(session.accessToken));
});

test('别的网页和程序发来的回调不算数：不打断正在等的登录', async t => {
  const {fake, signIn} = await setUp(t);
  const answers: [number, string][] = [];
  const session = await signIn({
    openBrowser: async url => {
      const callback = new URL(redirectOf(url));
      const target = `/auth/callback?${new URLSearchParams({code: 'x', state: new URL(url).searchParams.get('state')!})}`;
      const send = async (path: string, options: {method?: string; headers?: Record<string, string>} = {}) => {
        const [response] = await once(request({host: '127.0.0.1', port: callback.port, path, ...options}).end(), 'response') as [IncomingMessage];
        let body = '';
        for await (const chunk of response) body += chunk;
        answers.push([response.statusCode!, body]);
      };
      await send(target, {method: 'POST'});
      await send(target, {method: 'HEAD'});
      await send(target, {headers: {host: `evil.example:${callback.port}`}});
      await send('/auth/callback?code=x&state=wrong');
      await send('/auth/callback');
      await visit(url);
    },
  });
  assert.deepEqual(answers.slice(0, 3).map(([code]) => code), [404, 404, 404]);
  for (const [code, body] of answers.slice(3)) {
    assert.equal(code, 400);
    assert.match(body, /不是这次登录/);
    assert.doesNotMatch(body, /已收到/);
  }
  assert.ok(fake.issued.includes(session.accessToken));
});

test('两分钟没完成就退出并关掉端口', async t => {
  const {signIn} = await setUp(t);
  let redirectUri = '';
  const started = Date.now();
  await rejectsWith(signIn({timeoutMs: 200, openBrowser: url => { redirectUri = redirectOf(url); }}), 'timeout');
  assert.ok(Date.now() - started < 3000);
  const release = await occupy(portOf(redirectUri));
  assert.ok(release, '端口没有释放');
  await release();
});

test('打开浏览器的函数一直不返回，也按时退出', async t => {
  const {signIn} = await setUp(t);
  await rejectsWith(signIn({timeoutMs: 200, openBrowser: () => new Promise(() => {})}), 'timeout');
});

test('打不开浏览器就马上说明', async t => {
  const {signIn} = await setUp(t);
  await rejectsWith(signIn({openBrowser: async () => { throw new Error('spawn failed'); }}), 'no_browser');
});

test('1455 被占用时换端口', async t => {
  const {fake, signIn} = await setUp(t);
  await signIn();
  assert.equal(portOf(fake.requests.authorize[0].redirect_uri), 1455);

  const release = await occupy(1455);
  assert.ok(release, '测试没能占住 1455');
  t.after(release);
  await signIn();
  const {redirect_uri: redirectUri} = fake.requests.authorize[1];
  assert.notEqual(portOf(redirectUri), 1455);
  assert.equal(fake.requests.token[1].redirect_uri, redirectUri);
});

test('续期后换上新的续期令牌', async t => {
  const {fake, signIn, auth} = await setUp(t);
  const session = await signIn();
  const next = await refresh(session, auth);
  const third = await refresh(next, auth);

  const [, firstRefresh, secondRefresh] = fake.requests.token;
  const {contentType, ...sent} = firstRefresh;
  assert.match(contentType, /^application\/x-www-form-urlencoded/);
  assert.deepEqual(sent, {
    grant_type: 'refresh_token', client_id: session.clientId,
    refresh_token: session.refreshToken, resource: 'https://api.openai.com/v1',
  });
  assert.equal(secondRefresh.refresh_token, next.refreshToken);
  assert.equal(new Set([session, next, third].map(item => item.refreshToken)).size, 3);
  assert.notEqual(next.accessToken, session.accessToken);
  assert.deepEqual([third.clientId, third.hostId], [session.clientId, session.hostId]);

  await rejectsWith(refresh(session, auth), 'invalid', fake);
});

test('撤销续期令牌', async t => {
  const {fake, signIn, auth} = await setUp(t);
  const session = await signIn();
  assert.equal(await revoke(session, auth), true);
  assert.deepEqual(fake.requests.revoke, [{
    token: session.refreshToken, token_type_hint: 'refresh_token', client_id: session.clientId,
  }]);
  await fake.close();
  assert.equal(await revoke(session, auth), false);
});

test('只列出可见的模型，保持顺序；模型列表里没有 gpt-5.5', async t => {
  const {fake, signIn, api} = await setUp(t);
  fake.models = [
    {slug: 'b', display_name: 'B 模型', visibility: 'list'},
    {slug: 'gpt-5.5', display_name: 'GPT-5.5', visibility: 'list'},
    {slug: 'x', display_name: 'X', visibility: 'hide'},
    {slug: 'a', display_name: 'A 模型', visibility: 'list'},
  ];
  const session = await signIn();
  assert.deepEqual(await listModels(session, api), [{slug: 'b', name: 'B 模型'}, {slug: 'a', name: 'A 模型'}]);
  assert.equal(fake.requests.models[0].authorization, `Bearer ${session.accessToken}`);
});

test('连不上时报网络错误', async t => {
  const {fake, signIn, auth, api} = await setUp(t);
  const session = await signIn();
  await fake.close();
  await rejectsWith(refresh(session, auth), 'network', fake);
  await rejectsWith(listModels(session, api), 'network', fake);
});

test('换令牌时回 403：说明是被拒绝，不是让人重新登录', async t => {
  const {fake, signIn, registered, auth} = await setUp(t);
  const session = await signIn();
  fake.tokenStatus = 403;
  const atLogin = await rejectsWith(signIn(), 'refused', fake);
  assert.equal(atLogin.status, 403);
  assert.match(atLogin.message, /地区/);
  assert.match(atLogin.message, /重新登录不能解决/);
  assert.match(registered[1], /^client-/);

  assert.equal((await rejectsWith(refresh(session, auth), 'refused', fake)).status, 403);
});

test('读模型列表时回 403 是被拒绝，回 401 才是登录失效', async t => {
  const {fake, signIn, api} = await setUp(t);
  const session = await signIn();
  fake.modelsStatus = 403;
  assert.equal((await rejectsWith(listModels(session, api), 'refused', fake)).status, 403);
  fake.modelsStatus = 401;
  const expired = await rejectsWith(listModels(session, api), 'invalid', fake);
  assert.equal(expired.status, 401);
  assert.match(expired.message, /重新登录/);
});

test('429 和 5xx 说是 OpenAI 忙，不怪本机网络', async t => {
  const {fake, signIn, auth, api} = await setUp(t);
  const session = await signIn();
  for (const status of [429, 503]) {
    fake.tokenStatus = status;
    fake.modelsStatus = status;
    for (const call of [() => refresh(session, auth), () => listModels(session, api)]) {
      const error = await rejectsWith(call(), 'network', fake);
      assert.equal(error.status, status);
      assert.match(error.message, /繁忙.*稍后再试/);
      assert.doesNotMatch(error.message, /代理/);
    }
  }
  await fake.close();
  const offline = await rejectsWith(refresh(session, auth), 'network', fake);
  assert.equal(offline.status, null);
  assert.match(offline.message, /网络或代理/);
});

test('拿到令牌后登录才失败：先断开这次登录，断不开也照样报原来的原因', async t => {
  const {fake, signIn} = await setUp(t);
  const fullScope = fake.scope;
  fake.scope = 'openid';
  await rejectsWith(signIn(), 'no_plan', fake);
  const refreshToken = fake.issued.find(token => token.startsWith('refresh-'));
  assert.deepEqual(fake.requests.revoke.map(({token, client_id: id}) => [token, id]), [[refreshToken, fake.requests.token[0].client_id]]);

  fake.scope = fullScope;
  fake.foreignKey = true;
  await rejectsWith(signIn(), 'invalid', fake);
  assert.equal(fake.requests.revoke.length, 2);

  fake.scope = 'openid';
  fake.revokeStatus = 500;
  await rejectsWith(signIn(), 'no_plan', fake);
  assert.equal(fake.requests.revoke.length, 3);

  fake.scope = fullScope;
  fake.foreignKey = false;
  await signIn();
  assert.equal(fake.requests.revoke.length, 3); // 登录成功时不断开
});

test('读登录服务的说明或公钥时回 403，也是被拒绝', async t => {
  const {fake, signIn} = await setUp(t);
  for (const setting of ['discoveryStatus', 'jwksStatus'] as const) {
    fake[setting] = 403;
    assert.equal((await rejectsWith(signIn(), 'refused', fake)).status, 403, setting);
    fake[setting] = undefined;
  }
});

test('登录失败时也交出刚注册的 client_id，信不过的不交', async t => {
  const {fake, signIn, registered} = await setUp(t);
  fake.scope = 'openid';
  const saved = {hostId: newHostId()};
  assert.equal((await rejectsWith(signIn({saved}), 'no_plan', fake)).status, null);
  assert.deepEqual(registered, [fake.requests.token[0].client_id]);
  assert.equal(fake.requests.authorize[0].ext_agent_host_id, saved.hostId);

  // 拿它重试，不再注册新客户端
  await rejectsWith(signIn({saved: {...saved, clientId: registered[0]}}), 'no_plan', fake);
  assert.equal(fake.requests.authorize[1].client_id, registered[0]);

  // 没等到回调、state 不对、还是占位的 client_id、和保存的对不上：都不交
  await rejectsWith(signIn({timeoutMs: 100, openBrowser: () => {}}), 'timeout');
  fake.callback = params => ({...params, state: 'wrong'});
  await rejectsWith(signIn({timeoutMs: 200}), 'invalid', fake);
  fake.callback = params => ({...params, client_id: 'dynamic_agent_client'});
  await rejectsWith(signIn(), 'invalid', fake);
  fake.callback = params => ({...params, client_id: 'client-other'});
  await rejectsWith(signIn({saved: {...saved, clientId: 'client-saved'}}), 'invalid', fake);
  assert.equal(registered.length, 1);
});

test('要求重新确认授权时才带 prompt=consent', async t => {
  const {fake, signIn} = await setUp(t);
  await signIn();
  await signIn({askConsent: true});
  const [usual, asked] = fake.requests.authorize;
  assert.ok(!('prompt' in usual));
  assert.equal(asked.prompt, 'consent');
});

test('所有请求都走传进来的 fetch（它跟随系统代理），不带 cookie，不进缓存', async t => {
  const {fake, signIn} = await setUp(t);
  const seen: string[] = [];
  const watched: Fetch = (url, init) => {
    seen.push(new URL(url).pathname);
    assert.deepEqual([init?.credentials, init?.cache], ['omit', 'no-store']);
    assert.ok(init?.signal, '没有时限');
    const carriesToken = init?.body || new Headers(init?.headers).has('authorization');
    if (carriesToken) assert.equal(init?.redirect, 'error', `${url} 会带着令牌转向别处`);
    return fetch(url, init);
  };
  const auth = {fetch: watched, issuer: fake.issuer};
  const session = await signIn({fetch: watched});
  await refresh(session, auth);
  await listModels(session, {fetch: watched, apiBase: fake.apiBase});
  await revoke(session, auth);
  const token = '/api/accounts/oauth/token';
  const discovery = '/.well-known/openid-configuration';
  assert.deepEqual(seen, [token, discovery, '/jwks', token, '/v1/models', discovery, '/revoke-here']);
});

test('令牌不跟着转向交给别的网址', async t => {
  const {fake, signIn, auth} = await setUp(t);
  const session = await signIn();
  let reached = false;
  const elsewhere = createServer((_, response) => { reached = true; response.end('{}'); });
  const redirecting = createServer((_, response) => {
    response.writeHead(307, {location: `http://127.0.0.1:${(elsewhere.address() as {port: number}).port}/`}).end();
  });
  for (const server of [elsewhere, redirecting]) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => { server.closeAllConnections(); server.close(); });
  }
  const issuer = `http://127.0.0.1:${(redirecting.address() as {port: number}).port}`;
  await rejectsWith(refresh(session, {...auth, issuer}), 'network', fake);
  await rejectsWith(listModels(session, {fetch, apiBase: issuer}), 'network', fake);
  assert.equal(reached, false);
});

// ---- 登录信息怎么存、怎么续、出错时怎么说 ----

// 像 Windows 那样：换了账户就解不开
function cryptOf(user: string, available = true, shouldReEncrypt = false): Crypt {
  const key = createHash('sha256').update(user).digest();
  return {
    available: async () => available,
    async encrypt(text) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]);
    },
    async decrypt(data) {
      if (!available) throw new Error('不能用');
      const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
      decipher.setAuthTag(data.subarray(12, 28));
      return {result: Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8'), shouldReEncrypt};
    },
  };
}

type Opened = Account & {changes: AccountState[]};

async function computer(t: TestContext) {
  const fake = await startFakeAuth();
  t.after(() => fake.close());
  const dataDir = path.join(tempDir(t).dir, '数据');
  const file = path.join(dataDir, 'login.bin');
  const crypt = cryptOf('张三');
  const net = {down: false, hold: null as null | ((url: string) => Promise<void> | undefined)};
  const through: Fetch = async (url, init) => {
    if (net.down) throw new TypeError(`fetch failed ${url}`);
    const response = await fetch(url, init);
    await net.hold?.(url); // 对方已经办了，回答还在路上
    return response;
  };
  const open = (options: Partial<AccountOptions> = {}): Opened => {
    const changes: AccountState[] = [];
    const account = openAccount({
      dataDir, crypt, openBrowser: async url => { await visit(url); }, fetch: through,
      issuer: fake.issuer, apiBase: fake.apiBase, timeoutMs: 5000,
      onChange: () => { void account.state().then(state => changes.push(state)); }, ...options,
    });
    t.after(() => account.cancel());
    return {...account, changes};
  };
  const saved = async () => JSON.parse((await crypt.decrypt(readFileSync(file))).result);
  // 上次登录过，现在应用关着；过了很久，令牌到期了
  const signedInBefore = async () => {
    const account = open();
    await account.login();
    await ready(account);
    writeFileSync(file, await crypt.encrypt(JSON.stringify({...await saved(), expiresAt: Date.now() + 100_000})));
    for (const list of Object.values(fake.requests)) list.length = 0;
  };
  return {fake, dataDir, file, net, open, saved, signedInBefore};
}

async function until(account: Account, wanted: (state: AccountState) => boolean): Promise<AccountState> {
  for (let tries = 0; tries < 400; tries += 1) {
    const state = await account.state();
    if (wanted(state)) return state;
    await sleep(10);
  }
  return assert.fail(`一直没有等到，现在是 ${JSON.stringify(await account.state())}`);
}
const ready = (account: Account) => until(account, state => state.models.length > 0);
const status = (wanted: string) => (state: AccountState) => state.status === wanted;

const SIGNED_IN = {status: '已登录', models: [{slug: 'gpt-a', name: '甲模型'}], message: null};
const SIGNED_OUT = {status: '没登录', models: [], message: null};

test('令牌加密后存 login.bin；文件里搜不到令牌原文', async t => {
  const {fake, dataDir, file, open, saved} = await computer(t);
  const account = open();
  assert.deepEqual(await account.state(), SIGNED_OUT);
  await rejectsWith(account.session(), 'signed_out');
  await account.login();
  assert.deepEqual(await ready(account), SIGNED_IN);

  assert.deepEqual(readdirSync(dataDir), ['login.bin']);
  hides(readFileSync(file, 'latin1'), secretsOf(fake));
  const kept = await saved();
  assert.deepEqual(Object.keys(kept).sort(), ['accessToken', 'clientId', 'expiresAt', 'hostId', 'refreshToken']);
  assert.deepEqual(await account.session(), {accessToken: kept.accessToken, expiresAt: kept.expiresAt});
});

test('这台电脑不能加密：不存盘，本次能用，并说明下次要重新登录', async t => {
  const {dataDir, open} = await computer(t);
  const account = open({crypt: cryptOf('张三', false)});
  await account.login();
  const state = await ready(account);
  assert.equal(state.status, '已登录');
  assert.match(state.message!, /不能加密.*关掉应用后要重新登录/);
  assert.ok((await account.session()).accessToken);
  assert.ok(!existsSync(dataDir) || readdirSync(dataDir).length === 0);
  assert.deepEqual(await open().state(), SIGNED_OUT);
});

test('重开应用还是已登录；解不开旧文件（换了 Windows 账户）时变成“没登录”，不报错退出', async t => {
  const {fake, file, open} = await computer(t);
  await open().login();
  const again = open();
  assert.equal((await again.state()).status, '已登录');
  assert.deepEqual(await ready(again), SIGNED_IN);
  assert.equal(fake.requests.authorize.length, 1);

  const damaged = readFileSync(file);
  for (const spoil of [() => {}, () => writeFileSync(file, damaged.subarray(0, 20)), () => writeFileSync(file, '')]) {
    spoil();
    const other = open({crypt: cryptOf('李四')});
    const state = await other.state();
    assert.equal(state.status, '没登录');
    assert.match(state.message!, /打不开.*重新登录/);
  }
  const other = open({crypt: cryptOf('李四')});
  await other.login();
  assert.deepEqual(await ready(other), SIGNED_IN);
  assert.deepEqual(await ready(open({crypt: cryptOf('李四')})), SIGNED_IN);
});

test('同时两处要用、令牌正好过期：只续一次；新的先存好才交出去', async t => {
  const {fake, open, saved} = await computer(t);
  fake.expiresIn = 299; // 不到 5 分钟，算过期
  const account = open();
  await account.login();
  fake.expiresIn = 3600;
  const [one, two] = await Promise.all([account.session(), account.session()]);
  const kept = await saved();
  assert.deepEqual(one, two);
  assert.equal(one.accessToken, kept.accessToken);
  await ready(account);
  assert.deepEqual(await account.session(), one);
  assert.deepEqual(fake.requests.token.map(form => form.grant_type), ['authorization_code', 'refresh_token']);
  assert.ok(fake.issued.slice(-2).includes(kept.refreshToken), '存的不是新的续期令牌');
});

test('令牌还剩 5 分多钟：不续', async t => {
  const {fake, open} = await computer(t);
  fake.expiresIn = 330;
  const account = open();
  await account.login();
  await ready(account);
  await account.session();
  assert.equal(fake.requests.token.length, 1);
});

test('断网：显示“连不上”，不清掉登录；网络好了自己恢复', async t => {
  const {fake, file, net, open, signedInBefore} = await computer(t);
  await signedInBefore();
  const before = readFileSync(file);
  net.down = true;
  const account = open({retryMs: 30});
  const state = await until(account, status('连不上'));
  assert.match(state.message!, /网络或代理/);
  await rejectsWith(account.session(), 'network', fake);
  assert.deepEqual(readFileSync(file), before);

  await sleep(100);
  assert.deepEqual(account.changes.map(item => item.status), ['已登录', '连不上'], '一直连不上时不反复通知');
  net.down = false;
  assert.deepEqual(await until(account, status('已登录')), SIGNED_IN);
});

test('OpenAI 繁忙、上网要先登录的 Wi-Fi：都算连不上，不清掉登录', async t => {
  const {fake, open, saved, signedInBefore} = await computer(t);
  await signedInBefore();
  const kept = await saved();
  const cases = [['tokenStatus', 503], ['tokenStatus', 429], ['tokenStatus', 404], ['portalStatus', 200], ['portalStatus', 401]] as const;
  for (const [setting, value] of cases) {
    fake[setting] = value;
    const account = open();
    await rejectsWith(account.session(), 'network', fake);
    const state = await account.state();
    assert.equal(state.status, '连不上', `${setting} ${value}`);
    if (setting === 'portalStatus') assert.match(state.message!, /Wi-Fi/);
    assert.deepEqual(await saved(), kept);
    fake[setting] = undefined;
  }
  // 登录途中碰上也一样说
  fake.portalStatus = 200;
  await rejectsWith(open().login(), 'network', fake);
});

test('续期被拒绝（断开了、过期了）：要重新登录，删掉没用的令牌；再登录沿用原来的编号', async t => {
  const {fake, open, saved, signedInBefore} = await computer(t);
  await signedInBefore();
  const {clientId, hostId} = await saved();
  fake.disconnect();
  const account = open();
  await rejectsWith(account.session(), 'invalid', fake);
  const state = await account.state();
  assert.deepEqual([state.status, state.models], ['要重新登录', []]);
  assert.match(state.message!, /重新登录/);
  assert.deepEqual(await saved(), {clientId, hostId});
  const asked = fake.requests.token.length;
  await rejectsWith(account.session(), 'signed_out');
  assert.equal(fake.requests.token.length, asked, '没有令牌还去续');

  await account.login();
  assert.deepEqual(await ready(account), SIGNED_IN);
  assert.equal(fake.requests.authorize.at(-1)!.client_id, clientId);
  assert.equal(fake.requests.authorize.at(-1)!.ext_agent_host_id, hostId);
});

test('续期回 403：不清掉登录，说清楚重新登录没有用', async t => {
  const {fake, open, saved, signedInBefore} = await computer(t);
  await signedInBefore();
  const kept = await saved();
  fake.tokenStatus = 403;
  const account = open();
  await rejectsWith(account.session(), 'refused', fake);
  const state = await account.state();
  assert.equal(state.status, '已登录');
  assert.match(state.message!, /重新登录不能解决/);
  assert.deepEqual(await saved(), kept);
});

test('没到期的令牌被拒绝：先续一次再读模型；续了还不行就要重新登录', async t => {
  const {fake, open, saved} = await computer(t);
  await open().login();
  const stale = await saved();
  let refused = 1;
  const pick: Fetch = async (url, init) => {
    if (url.endsWith('/models') && refused-- > 0) return Response.json({}, {status: 401});
    return fetch(url, init);
  };
  const account = open({fetch: pick});
  assert.deepEqual(await ready(account), SIGNED_IN);
  assert.notEqual((await saved()).refreshToken, stale.refreshToken);

  refused = 2;
  const worse = open({fetch: pick});
  await until(worse, status('要重新登录'));
  await rejectsWith(worse.session(), 'signed_out');
  for (let tries = 0; tries < 200 && 'accessToken' in await saved(); tries += 1) await sleep(10);
  assert.ok(!('accessToken' in await saved()));
});

test('新令牌存不下：这次照样能用，并说明关掉后要重新登录；以后存下了就不再提', async t => {
  const {fake, file, open, saved, signedInBefore} = await computer(t);
  await signedInBefore();
  const kept = await saved();
  fake.expiresIn = 100;
  mkdirSync(`${file}.tmp`); // 占住临时文件的名字，就写不进去
  const account = open();
  const {accessToken} = await account.session();
  assert.notEqual(accessToken, kept.accessToken);
  assert.match((await ready(account)).message!, /没能存.*关掉应用后要重新登录/);
  assert.deepEqual(await saved(), kept, '原来的文件要完好');
  assert.equal((await account.state()).status, '已登录');

  rmSync(`${file}.tmp`, {recursive: true});
  fake.expiresIn = 3600;
  const next = await account.session();
  assert.equal((await saved()).accessToken, next.accessToken);
  assert.equal((await account.state()).message, null);
});

test('上次存到一半就断电：旧的还在，照样能用', async t => {
  const {file, open} = await computer(t);
  await open().login();
  writeFileSync(`${file}.tmp`, '写了一半');
  const account = open();
  assert.deepEqual(await ready(account), SIGNED_IN);
  await account.logout();
  assert.ok(!existsSync(`${file}.tmp`));
});

test('退出登录：断开授权、删掉文件；断不开也删本机的，并说明', async t => {
  const {fake, dataDir, net, open, saved} = await computer(t);
  const account = open();
  await account.login();
  const {refreshToken} = await saved();
  await account.logout();
  assert.deepEqual(await account.state(), SIGNED_OUT);
  assert.deepEqual(readdirSync(dataDir), []);
  assert.deepEqual(fake.requests.revoke.map(form => form.token), [refreshToken]);
  await rejectsWith(account.session(), 'signed_out');
  await account.logout(); // 没登录时再点一次也没事
  assert.deepEqual(await account.state(), SIGNED_OUT);

  await account.login();
  assert.equal(fake.requests.authorize[1].client_id, 'dynamic_agent_client', '退出后不沿用旧编号');
  await ready(account);
  net.down = true;
  await account.logout();
  const state = await account.state();
  assert.equal(state.status, '没登录');
  assert.match(state.message!, /ChatGPT 的设置里.*KI Arch.*断开/);
  assert.deepEqual(readdirSync(dataDir), []);
});

test('正在续期时退出：断开的是新换的令牌，文件不会又冒出来', async t => {
  const {fake, dataDir, net, open, signedInBefore} = await computer(t);
  await signedInBefore();
  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  net.hold = url => (url.endsWith('/oauth/token') ? (reached.resolve(), release.promise) : undefined);
  const account = open();
  const asking = rejectsWith(account.session(), 'signed_out');
  await reached.promise;
  const leaving = account.logout();
  await until(account, status('没登录')); // 不等网络，马上就退出
  await until(account, () => !readdirSync(dataDir).length);
  release.resolve();
  await Promise.all([asking, leaving]);
  const newest = fake.issued.filter(token => token.startsWith('refresh-')).at(-1);
  assert.deepEqual(fake.requests.revoke.map(form => form.token), [newest]);
  assert.deepEqual(readdirSync(dataDir), []);
  assert.deepEqual(await account.state(), SIGNED_OUT);
});

test('同时只登录一次：再点返回同一个等待；取消后马上能再登录', async t => {
  const {fake, open} = await computer(t);
  const opened: string[] = [];
  const signal = Promise.withResolvers<void>();
  let follow = false;
  const account = open({openBrowser: async url => {
    opened.push(url);
    signal.resolve();
    if (follow) await visit(url);
  }});
  account.cancel(); // 没在登录时什么也不做
  const first = account.login();
  assert.equal(account.login(), first);
  await signal.promise;
  assert.equal(opened.length, 1);
  const ended = rejectsWith(first, 'cancelled', fake);
  const started = Date.now();
  account.cancel();
  await ended;
  assert.ok(Date.now() - started < 1000);
  assert.deepEqual(await account.state(), SIGNED_OUT);
  const release = await occupy(portOf(redirectOf(opened[0])));
  assert.ok(release, '端口没有释放');
  await release();

  follow = true;
  await account.login();
  assert.deepEqual(await ready(account), SIGNED_IN);
});

test('刚点登录就取消：不开浏览器', async t => {
  const {open} = await computer(t);
  let opened = 0;
  const account = open({openBrowser: () => { opened += 1; }});
  const login = rejectsWith(account.login(), 'cancelled');
  account.cancel();
  await login;
  assert.equal(opened, 0);
});

test('换令牌的时候取消：马上停下，发下来的令牌断开，不存盘', async t => {
  const {fake, net, open, saved} = await computer(t);
  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  net.hold = url => (url.endsWith('/oauth/token') ? (reached.resolve(), release.promise) : undefined);
  const account = open();
  const login = rejectsWith(account.login(), 'cancelled', fake);
  await reached.promise;
  account.cancel();
  await login;
  release.resolve();
  for (let tries = 0; tries < 200 && !fake.requests.revoke.length; tries += 1) await sleep(10);
  assert.equal(fake.requests.revoke.length, 1);
  assert.deepEqual(await account.state(), SIGNED_OUT);
  assert.deepEqual(Object.keys(await saved()).sort(), ['clientId', 'hostId']);
});

test('正在登录时退出：登录停下，不留下文件', async t => {
  const {fake, dataDir, net, open} = await computer(t);
  const reached = Promise.withResolvers<void>();
  net.hold = url => (url.endsWith('/oauth/token') ? (reached.resolve(), new Promise(() => {})) : undefined);
  const account = open();
  const login = rejectsWith(account.login(), 'cancelled', fake);
  await reached.promise;
  await account.logout();
  await login;
  await sleep(50);
  assert.ok(!existsSync(dataDir) || !readdirSync(dataDir).length);
  assert.deepEqual(await account.state(), SIGNED_OUT);
});

test('打不开浏览器：马上说明，不干等；原来的登录还在', async t => {
  const {fake, open} = await computer(t);
  await open().login();
  const secret = 'C:\\Users\\张三\\browser.exe';
  for (const openBrowser of [async () => { throw new Error(secret); }, () => { throw new Error(secret); }]) {
    const account = open({openBrowser});
    const started = Date.now();
    const error = await rejectsWith(account.login(), 'no_browser', fake);
    assert.ok(Date.now() - started < 1000);
    assert.match(error.message, /打不开浏览器/);
    hides(`${error.stack}${JSON.stringify(error)}`, [secret]);
    assert.deepEqual(await ready(account), SIGNED_IN);
  }
});

test('没有同意使用套餐：再登录时带着同一个编号，请 OpenAI 重新问一次；重开应用也记得编号', async t => {
  const {fake, open} = await computer(t);
  const {scope} = fake;
  fake.scope = 'openid';
  const account = open();
  await rejectsWith(account.login(), 'no_plan', fake);
  await rejectsWith(account.login(), 'no_plan', fake);
  const reopened = open();
  assert.deepEqual(await reopened.state(), SIGNED_OUT);
  fake.scope = scope;
  await reopened.login();
  await ready(reopened);
  const [first, second, third] = fake.requests.authorize;
  assert.deepEqual([first.prompt, second.prompt], [undefined, 'consent']);
  assert.equal(first.client_id, 'dynamic_agent_client');
  assert.match(second.client_id, /^client-/);
  assert.deepEqual([third.client_id, third.ext_agent_host_id], [second.client_id, first.ext_agent_host_id]);
});

test('存着的编号可能失效了（一直没等到结果）：下一次重新注册，不会一直卡住', async t => {
  const {fake, open, saved, signedInBefore} = await computer(t);
  await signedInBefore();
  const {clientId} = await saved();
  fake.disconnect();
  const asked: string[] = [];
  const account = open({timeoutMs: 200, openBrowser: async url => {
    asked.push(new URL(url).searchParams.get('client_id')!);
    if (asked.length > 1) await visit(url); // 第一次浏览器里只有一页报错
  }});
  await until(account, status('要重新登录'));
  await rejectsWith(account.login(), 'timeout');
  await account.login();
  await ready(account);
  assert.deepEqual(asked, [clientId, 'dynamic_agent_client']);
});

test('已登录时换账号没成功：原来的登录照常用，还能续期', async t => {
  const {open, saved, signedInBefore} = await computer(t);
  await signedInBefore();
  const {clientId} = await saved();
  const account = open({timeoutMs: 100, openBrowser: () => {}});
  await rejectsWith(account.login(), 'timeout');
  await account.session();
  assert.deepEqual(await ready(account), SIGNED_IN);
  assert.equal((await saved()).clientId, clientId);
});

test('查登录状态不等网络', async t => {
  const {net, open} = await computer(t);
  await open().login();
  net.hold = () => new Promise(() => {});
  const account = open();
  const started = Date.now();
  assert.deepEqual(await account.state(), {status: '已登录', models: [], message: null});
  assert.ok(Date.now() - started < 1000);
});

test('状态变了才通知；从头到尾不往外带令牌、编号和邮箱，也不写日志', async t => {
  const {fake, open} = await computer(t);
  const printed: unknown[] = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    t.mock.method(console, method, (...args: unknown[]) => { printed.push(args); });
  }
  const account = open();
  await account.login();
  await ready(account);
  const changes = [...account.changes];
  await account.session();
  await account.state();
  assert.deepEqual(account.changes, changes);
  await account.logout();
  await sleep(0);
  assert.deepEqual(account.changes.map(state => [state.status, state.models.length]), [['已登录', 0], ['已登录', 1], ['没登录', 0]]);
  hides(JSON.stringify(account.changes), secretsOf(fake));
  assert.deepEqual(printed, []);
});

test('账号里没有能用的模型：说明一下', async t => {
  const {fake, open} = await computer(t);
  fake.models = [{slug: 'gpt-5.5', display_name: 'GPT-5.5', visibility: 'list'}];
  const account = open();
  await account.login();
  const state = await until(account, item => item.message !== null);
  assert.deepEqual([state.status, state.models], ['已登录', []]);
  assert.match(state.message!, /没有能用的模型/);
});

test('打不开浏览器不说明编号失效：下次还用原来的编号', async t => {
  const {fake, open, saved, signedInBefore} = await computer(t);
  await signedInBefore();
  const {clientId} = await saved();
  fake.disconnect();
  let works = false;
  const account = open({openBrowser: async url => {
    if (!works) throw new Error('没有浏览器');
    await visit(url);
  }});
  await until(account, status('要重新登录'));
  await rejectsWith(account.login(), 'no_browser', fake);
  works = true;
  await account.login();
  assert.equal(fake.requests.authorize[0].client_id, clientId);
});

test('这一次开着时不能加密，又换了账号登录：下次打开不会变回旧账号', async t => {
  const {file, open} = await computer(t);
  await open().login();
  const account = open({crypt: cryptOf('张三', false)});
  assert.equal((await account.state()).status, '没登录');
  await account.login();
  assert.match((await ready(account)).message!, /不能加密/);
  assert.ok(!existsSync(file));
  assert.deepEqual(await open().state(), SIGNED_OUT);
});

test('换账号时存不下：旧账号的文件删掉，下次打开不会变回旧账号', async t => {
  const {file, open} = await computer(t);
  const account = open();
  await account.login();
  await ready(account);
  mkdirSync(`${file}.tmp`);
  await account.login();
  assert.match((await ready(account)).message!, /没能存/);
  assert.ok(!existsSync(file));
  assert.deepEqual(await open().state(), SIGNED_OUT);
});

test('换账号时存不下，旧账号的文件也删不掉：说清楚下次打开可能还是上一个账号', async t => {
  const {file, open} = await computer(t);
  const account = open();
  await account.login();
  await ready(account);
  rmSync(file);
  mkdirSync(file); // 换不掉，也删不掉
  await account.login();
  const {message} = await ready(account);
  assert.match(message!, /没能存.*没能删.*上一个账号/);
});

test('退出时 login.bin 暂时删不掉：等一下再删，删掉了就不提', async t => {
  const {file, open} = await computer(t);
  const account = open();
  await account.login();
  await ready(account);
  rmSync(file);
  mkdirSync(file);
  setTimeout(() => rmSync(file, {recursive: true, force: true}), 100);
  await account.logout();
  assert.ok(!existsSync(file));
  assert.deepEqual(await account.state(), SIGNED_OUT);
});

test('重新登录到一半就关应用：登记的编号还留着，下次接着用', async t => {
  const {fake, open, saved, signedInBefore} = await computer(t);
  await signedInBefore();
  const {clientId, hostId} = await saved();
  fake.disconnect();
  const opened = Promise.withResolvers<void>();
  const account = open({openBrowser: () => opened.resolve()}); // 浏览器打开了，用户还没点
  await rejectsWith(account.session(), 'invalid', fake);
  const login = rejectsWith(account.login(), 'cancelled', fake);
  await opened.promise;
  await account.close();
  await login;
  assert.deepEqual(await saved(), {clientId, hostId});

  await open().login();
  assert.equal(fake.requests.authorize.at(-1)!.client_id, clientId);
});

test('没存下的登录信息：过一会儿自己再存，不用等下次续期', async t => {
  const {fake, file, open, saved, signedInBefore} = await computer(t);
  await signedInBefore();
  mkdirSync(`${file}.tmp`);
  const account = open({retryMs: 30});
  const {accessToken} = await account.session();
  assert.match((await ready(account)).message!, /没能存/);
  rmSync(`${file}.tmp`, {recursive: true});
  assert.deepEqual(await until(account, state => state.message === null), SIGNED_IN);
  assert.equal((await saved()).accessToken, accessToken);
  assert.equal(fake.requests.token.length, 1);
});

test('续期的回答还在路上就关应用：等它存好再关，重开还是已登录', async t => {
  const {fake, net, open, saved, signedInBefore} = await computer(t);
  await signedInBefore();
  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  net.hold = url => (url.endsWith('/oauth/token') ? (reached.resolve(), release.promise) : undefined);
  const account = open();
  await reached.promise;
  const closing = account.close();
  await sleep(50);
  release.resolve();
  await closing;
  assert.equal((await saved()).refreshToken, fake.issued.at(-1), '新令牌没有存下');
  net.hold = null;
  assert.deepEqual(await ready(open()), SIGNED_IN);
});

test('关应用：最多等一小会儿；停下登录和重试；之后不再开始续期，也不再通知', async t => {
  const {fake, net, open, signedInBefore} = await computer(t);
  await signedInBefore();
  const reached = Promise.withResolvers<void>();
  net.hold = url => (url.endsWith('/oauth/token') ? (reached.resolve(), new Promise(() => {})) : undefined);
  const stuck = open({closeMs: 100});
  await reached.promise;
  const started = Date.now();
  await stuck.close();
  assert.ok(Date.now() - started < 2000);

  net.hold = null;
  net.down = true;
  const signal = Promise.withResolvers<void>();
  const account = open({retryMs: 30, openBrowser: () => signal.resolve()});
  await until(account, status('连不上'));
  const login = rejectsWith(account.login(), 'cancelled', fake);
  await signal.promise;
  await account.close();
  await login;
  const [asked, told] = [fake.requests.token.length, account.changes.length];
  net.down = false;
  await sleep(100);
  await rejectsWith(account.session(), 'cancelled', fake);
  await rejectsWith(account.login(), 'cancelled', fake);
  assert.deepEqual([fake.requests.token.length, account.changes.length], [asked, told]);
});

test('login.bin 暂时被别的程序占着：等一下再读；一直读不到也不说换了账户', async t => {
  const {file, open} = await computer(t);
  await open().login();
  const data = readFileSync(file);
  rmSync(file);
  mkdirSync(file); // 读它会出错，但不是“没有这个文件”
  const stuck = open();
  const state = await stuck.state();
  assert.equal(state.status, '没登录');
  assert.match(state.message!, /读不出来/);
  assert.doesNotMatch(state.message!, /Windows 账户/);

  const account = open();
  await sleep(20);
  rmSync(file, {recursive: true});
  writeFileSync(file, data);
  assert.equal((await account.state()).status, '已登录');
});

test('系统换了加密用的钥匙：用新的再存一遍', async t => {
  const {file, open, saved} = await computer(t);
  const first = open();
  await first.login();
  await ready(first);
  const [before, kept] = [readFileSync(file), await saved()];
  const usual = open();
  await ready(usual);
  await usual.close();
  assert.deepEqual(readFileSync(file), before, '没换就不用再存');
  const account = open({crypt: cryptOf('张三', true, true)});
  await ready(account);
  await account.close();
  assert.notDeepEqual(readFileSync(file), before);
  assert.deepEqual(await saved(), kept);
});
