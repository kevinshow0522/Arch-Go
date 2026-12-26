import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, get } from 'node:http';
import { test } from 'node:test';
import { listModels, login, LoginError, refresh, revoke } from '../src/login.mjs';
import { startFakeAuth } from './fake-auth.mjs';

const CHINESE = /[\u4e00-\u9fff]/;

async function setUp(t) {
  const fake = await startFakeAuth();
  t.after(() => fake.close());
  const pages = [];
  // 浏览器：打开授权页，跟着跳回本机回调
  const openBrowser = url => {
    const page = fetch(url).then(response => response.text());
    pages.push(page);
    return page;
  };
  const signIn = (options = {}) => login({ openBrowser, issuer: fake.issuer, timeoutMs: 5000, ...options });
  return { fake, signIn, pages };
}

// 返回那个错误，便于接着检查字段
async function rejectsWith(promise, code, secrets = []) {
  let caught;
  await assert.rejects(promise, error => {
    caught = error;
    assert.ok(error instanceof LoginError, String(error));
    assert.equal(error.code, code, error.message);
    assert.match(error.message, CHINESE);
    assert.equal(error.cause, undefined);
    const shown = `${error.message}\n${error.stack}\n${JSON.stringify(error)}`;
    for (const secret of secrets) assert.ok(!shown.includes(secret), '错误信息里带了令牌');
    return true;
  });
  return caught;
}

// 监听成功返回关闭函数，端口被占返回 undefined
async function occupy(port) {
  const server = createServer();
  server.listen(port, '127.0.0.1');
  try {
    await once(server, 'listening');
  } catch {
    return undefined;
  }
  return () => new Promise(resolve => server.close(resolve));
}

const portOf = redirectUri => Number(new URL(redirectUri).port);

test('首次登录拿到 client_id，第二次沿用', async t => {
  const { fake, signIn, pages } = await setUp(t);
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
  assert.equal(first.hostId, query.ext_agent_host_id);
  assert.equal(first.email, 'user@example.com');
  assert.ok(fake.issued.includes(first.accessToken));
  assert.ok(fake.issued.includes(first.refreshToken));
  assert.ok(first.expiresAt >= before + 3600_000 && first.expiresAt <= Date.now() + 3600_000);

  const page = await pages[0];
  assert.match(page, CHINESE);
  for (const secret of [exchange.code, ...fake.issued]) assert.ok(!page.includes(secret));

  // 再次登录时回调可以不带 client_id
  fake.callback = ({ client_id, ...rest }) => rest;
  const second = await signIn({ saved: { clientId: first.clientId, hostId: first.hostId } });
  const again = fake.requests.authorize[1];
  assert.equal(again.client_id, first.clientId);
  assert.ok(!('agent_name_hint' in again));
  assert.equal(again.ext_agent_host_id, first.hostId);
  assert.equal(second.clientId, first.clientId);
  for (const key of ['state', 'nonce', 'code_challenge']) assert.notEqual(again[key], query[key]);
});

test('首次注册的回调没给出 client_id 就算没注册完', async t => {
  const { fake, signIn } = await setUp(t);
  for (const clientId of [undefined, 'dynamic_agent_client']) {
    fake.callback = ({ client_id, ...rest }) => (clientId ? { ...rest, client_id: clientId } : rest);
    await rejectsWith(signIn(), 'invalid');
  }
  assert.equal(fake.requests.token.length, 0);
});

test('state 不对就拒绝，不去换令牌', async t => {
  const { fake, signIn } = await setUp(t);
  fake.callback = params => ({ ...params, state: 'wrong' });
  await rejectsWith(signIn(), 'invalid');
  assert.equal(fake.requests.token.length, 0);
});

test('nonce、签发者、受众、过期任一不对就拒绝', async t => {
  const cases = {
    nonce: { nonce: 'wrong' },
    签发者: { iss: 'https://evil.example' },
    受众: { aud: 'someone-else' },
    过期: { exp: Math.floor(Date.now() / 1000) - 3600 },
  };
  for (const [name, change] of Object.entries(cases)) {
    await t.test(name, async t => {
      const { fake, signIn } = await setUp(t);
      fake.claims = claims => ({ ...claims, ...change });
      await rejectsWith(signIn(), 'invalid', fake.issued);
      assert.equal(fake.requests.token.length, 1);
    });
  }
});

test('ID 令牌签名不对就拒绝', async t => {
  const { fake, signIn } = await setUp(t);
  fake.foreignKey = true;
  await rejectsWith(signIn(), 'invalid', fake.issued);
});

test('回调里的 client_id 和保存的不同就拒绝', async t => {
  const { fake, signIn } = await setUp(t);
  fake.callback = params => ({ ...params, client_id: 'client-other' });
  await rejectsWith(signIn({ saved: { clientId: 'client-saved' } }), 'invalid');
  assert.equal(fake.requests.token.length, 0);
});

test('用户点拒绝', async t => {
  const { fake, signIn } = await setUp(t);
  fake.callback = ({ state }) => ({ error: 'access_denied', state });
  await rejectsWith(signIn(), 'denied');
  assert.equal(fake.requests.token.length, 0);

  // state 不对的拒绝不可信
  fake.callback = () => ({ error: 'access_denied', state: 'wrong' });
  await rejectsWith(signIn(), 'invalid');
});

test('登录了但没同意用套餐', async t => {
  const { fake, signIn } = await setUp(t);
  fake.scope = 'openid profile email offline_access resource.invoke';
  await rejectsWith(signIn(), 'no_plan', fake.issued);
});

test('别的路径返回 404，不影响这次登录', async t => {
  const { fake, signIn } = await setUp(t);
  const statuses = [];
  const session = await signIn({
    openBrowser: async url => {
      const callback = new URL(new URL(url).searchParams.get('redirect_uri'));
      for (const path of ['/favicon.ico', '/callback?code=x&state=y']) {
        statuses.push((await fetch(new URL(path, callback))).status);
      }
      // fetch 发不出的怪路径
      const [odd] = await once(get({ host: '127.0.0.1', port: callback.port, path: '//' }), 'response');
      odd.resume();
      statuses.push(odd.statusCode);
      await (await fetch(url)).text();
    },
  });
  assert.deepEqual(statuses, [404, 404, 404]);
  assert.ok(fake.issued.includes(session.accessToken));
});

test('两分钟没完成就退出并关掉端口', async t => {
  const { signIn } = await setUp(t);
  let redirectUri;
  const started = Date.now();
  await rejectsWith(signIn({
    timeoutMs: 200,
    openBrowser: url => { redirectUri = new URL(url).searchParams.get('redirect_uri'); },
  }), 'timeout');
  assert.ok(Date.now() - started < 3000);
  const release = await occupy(portOf(redirectUri));
  assert.ok(release, '端口没有释放');
  await release();
});

test('打开浏览器的函数一直不返回，也按时退出', async t => {
  const { signIn } = await setUp(t);
  await rejectsWith(signIn({ timeoutMs: 200, openBrowser: () => new Promise(() => {}) }), 'timeout');
});

test('打不开浏览器就马上说明', async t => {
  const { signIn } = await setUp(t);
  await rejectsWith(signIn({ openBrowser: async () => { throw new Error('spawn failed'); } }), 'invalid');
});

test('1455 被占用时换端口', async t => {
  const { fake, signIn } = await setUp(t);
  await signIn();
  assert.equal(portOf(fake.requests.authorize[0].redirect_uri), 1455);

  const release = await occupy(1455);
  assert.ok(release, '测试没能占住 1455');
  t.after(release);
  await signIn();
  const { redirect_uri: redirectUri } = fake.requests.authorize[1];
  assert.notEqual(portOf(redirectUri), 1455);
  assert.equal(fake.requests.token[1].redirect_uri, redirectUri);
});

test('续期后换上新的刷新令牌', async t => {
  const { fake, signIn } = await setUp(t);
  const session = await signIn();
  const next = await refresh(session, { issuer: fake.issuer });
  const third = await refresh(next, { issuer: fake.issuer });

  const [, firstRefresh, secondRefresh] = fake.requests.token;
  const { contentType, ...sent } = firstRefresh;
  assert.match(contentType, /^application\/x-www-form-urlencoded/);
  assert.deepEqual(sent, {
    grant_type: 'refresh_token', client_id: session.clientId,
    refresh_token: session.refreshToken, resource: 'https://api.openai.com/v1',
  });
  assert.equal(secondRefresh.refresh_token, next.refreshToken);
  assert.equal(new Set([session, next, third].map(s => s.refreshToken)).size, 3);
  assert.notEqual(next.accessToken, session.accessToken);
  for (const key of ['clientId', 'hostId', 'email']) assert.equal(third[key], session[key]);

  await rejectsWith(refresh(session, { issuer: fake.issuer }), 'invalid', [session.refreshToken]);
});

test('撤销刷新令牌', async t => {
  const { fake, signIn } = await setUp(t);
  const session = await signIn();
  assert.equal(await revoke(session, { issuer: fake.issuer }), true);
  assert.deepEqual(fake.requests.revoke, [{
    token: session.refreshToken, token_type_hint: 'refresh_token', client_id: session.clientId,
  }]);
  await fake.close();
  assert.equal(await revoke(session, { issuer: fake.issuer }), false);
});

test('只列出可见的模型，保持顺序', async t => {
  const { fake, signIn } = await setUp(t);
  fake.models = [
    { slug: 'b', display_name: 'B 模型', visibility: 'list' },
    { slug: 'x', display_name: 'X', visibility: 'hide' },
    { slug: 'a', display_name: 'A 模型', visibility: 'list' },
  ];
  const session = await signIn();
  assert.deepEqual(await listModels(session, { apiBase: fake.apiBase }), [
    { slug: 'b', name: 'B 模型' }, { slug: 'a', name: 'A 模型' },
  ]);
  assert.equal(fake.requests.models[0].authorization, `Bearer ${session.accessToken}`);
});

test('连不上时报网络错误', async t => {
  const { fake, signIn } = await setUp(t);
  const session = await signIn();
  await fake.close();
  await rejectsWith(refresh(session, { issuer: fake.issuer }), 'network', [session.refreshToken]);
  await rejectsWith(listModels(session, { apiBase: fake.apiBase }), 'network', [session.accessToken]);
});

test('换令牌时回 403：说明是被拒绝，不是让人重新登录', async t => {
  const { fake, signIn } = await setUp(t);
  const session = await signIn();
  fake.tokenStatus = 403;
  const atLogin = await rejectsWith(signIn(), 'refused', [...fake.issued]);
  assert.equal(atLogin.status, 403);
  assert.match(atLogin.message, /地区/);
  assert.match(atLogin.message, /重新登录不能解决/);
  assert.match(atLogin.clientId, /^client-/);
  assert.match(atLogin.hostId, /^urn:uuid:/);
  assert.ok(!JSON.stringify(atLogin).includes(fake.codes.at(-1)), '错误信息里带了授权码');

  const atRefresh = await rejectsWith(refresh(session, { issuer: fake.issuer }), 'refused', fake.issued);
  assert.deepEqual([atRefresh.status, atRefresh.clientId, atRefresh.hostId], [403, session.clientId, session.hostId]);
});

test('读模型列表时回 403 是被拒绝，回 401 才是登录失效', async t => {
  const { fake, signIn } = await setUp(t);
  const session = await signIn();
  const list = () => listModels(session, { apiBase: fake.apiBase });
  fake.modelsStatus = 403;
  const refused = await rejectsWith(list(), 'refused', fake.issued);
  assert.deepEqual([refused.status, refused.clientId, refused.hostId], [403, session.clientId, session.hostId]);
  fake.modelsStatus = 401;
  const expired = await rejectsWith(list(), 'invalid', fake.issued);
  assert.equal(expired.status, 401);
  assert.match(expired.message, /重新登录/);
});

test('429 和 5xx 说是 OpenAI 忙，不怪本机网络', async t => {
  const { fake, signIn } = await setUp(t);
  const session = await signIn();
  for (const status of [429, 503]) {
    fake.tokenStatus = status;
    fake.modelsStatus = status;
    for (const call of [() => refresh(session, { issuer: fake.issuer }), () => listModels(session, { apiBase: fake.apiBase })]) {
      const error = await rejectsWith(call(), 'network', fake.issued);
      assert.equal(error.status, status);
      assert.match(error.message, /繁忙.*稍后再试/);
      assert.doesNotMatch(error.message, /代理/);
    }
  }
  await fake.close();
  const offline = await rejectsWith(refresh(session, { issuer: fake.issuer }), 'network', fake.issued);
  assert.equal(offline.status, null);
  assert.match(offline.message, /网络或代理/);
});

test('拿到令牌后登录才失败：先断开这次登录，断不开也照样报原来的原因', async t => {
  const { fake, signIn } = await setUp(t);
  const fullScope = fake.scope;
  fake.scope = 'openid';
  await rejectsWith(signIn(), 'no_plan', fake.issued);
  const refreshToken = fake.issued.find(token => token.startsWith('refresh-'));
  assert.deepEqual(fake.requests.revoke.map(({ token, client_id: id }) => [token, id]), [[refreshToken, fake.requests.token[0].client_id]]);

  fake.scope = fullScope;
  fake.foreignKey = true;
  await rejectsWith(signIn(), 'invalid', fake.issued);
  assert.equal(fake.requests.revoke.length, 2);

  fake.scope = 'openid';
  fake.revokeStatus = 500;
  await rejectsWith(signIn(), 'no_plan', fake.issued);
  assert.equal(fake.requests.revoke.length, 3);

  fake.scope = fullScope;
  fake.foreignKey = false;
  await signIn();
  assert.equal(fake.requests.revoke.length, 3); // 登录成功时不断开
});

test('读登录服务的说明或公钥时回 403，也是被拒绝', async t => {
  const { fake, signIn } = await setUp(t);
  for (const setting of ['discoveryStatus', 'jwksStatus']) {
    fake[setting] = 403;
    assert.equal((await rejectsWith(signIn(), 'refused', fake.issued)).status, 403, setting);
    fake[setting] = undefined;
  }
});

test('登录失败时带上已知的 client_id 和 hostId', async t => {
  const { fake, signIn } = await setUp(t);
  fake.scope = 'openid';
  const noPlan = await rejectsWith(signIn(), 'no_plan', fake.issued);
  const [query] = fake.requests.authorize;
  assert.equal(noPlan.clientId, fake.requests.token[0].client_id);
  assert.equal(noPlan.hostId, query.ext_agent_host_id);
  assert.equal(noPlan.status, null);

  // 拿带回来的值重试，不再注册新客户端
  await rejectsWith(signIn({ saved: { clientId: noPlan.clientId, hostId: noPlan.hostId } }), 'no_plan', fake.issued);
  assert.equal(fake.requests.authorize[1].client_id, noPlan.clientId);

  const timedOut = await rejectsWith(signIn({ timeoutMs: 100, openBrowser: () => {} }), 'timeout');
  assert.equal(timedOut.clientId, null);
  assert.match(timedOut.hostId, /^urn:uuid:/);

  // state 不对时回调里的 client_id 不可信；占位的 client_id 从不带出去
  fake.callback = params => ({ ...params, state: 'wrong' });
  assert.equal((await rejectsWith(signIn(), 'invalid')).clientId, null);
  fake.callback = params => ({ ...params, client_id: 'dynamic_agent_client' });
  assert.equal((await rejectsWith(signIn(), 'invalid')).clientId, null);
  fake.callback = params => ({ ...params, client_id: 'client-other' });
  assert.equal((await rejectsWith(signIn({ saved: { clientId: 'client-saved' } }), 'invalid')).clientId, 'client-saved');
});

test('要求重新确认授权时才带 prompt=consent', async t => {
  const { fake, signIn } = await setUp(t);
  await signIn();
  await signIn({ askConsent: true });
  const [usual, asked] = fake.requests.authorize;
  assert.ok(!('prompt' in usual));
  assert.equal(asked.prompt, 'consent');
});

test('设了 HTTPS_PROXY 时请求走代理', async t => {
  const fake = await startFakeAuth();
  const seen = [];
  const proxy = createServer((request, response) => {
    seen.push(request.url);
    response.writeHead(502).end();
  });
  proxy.on('connect', (request, socket) => {
    seen.push(request.url);
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  t.after(async () => {
    proxy.closeAllConnections();
    proxy.close();
    await fake.close();
  });

  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/_proxy$/i.test(key)));
  const proxyUrl = `http://127.0.0.1:${proxy.address().port}`;
  Object.assign(env, {
    NODE_USE_ENV_PROXY: '1', HTTPS_PROXY: proxyUrl, HTTP_PROXY: proxyUrl, NO_PROXY: '127.0.0.1',
  });
  // .invalid 域名永远解析不到，代理设置失效时也不会连到任何真实服务器
  const script = `
    const { login, refresh, listModels } = await import(${JSON.stringify(new URL('../src/login.mjs', import.meta.url).href)});
    const session = await login({ issuer: ${JSON.stringify(fake.issuer)}, timeoutMs: 5000,
      openBrowser: async url => { await (await fetch(url)).text(); } });
    const codes = [];
    await refresh(session, { issuer: 'https://auth.example.invalid' }).catch(error => codes.push(error.code));
    await listModels(session, { apiBase: 'https://api.example.invalid/v1' }).catch(error => codes.push(error.code));
    console.log(JSON.stringify(codes));
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { env, timeout: 20_000 });
  let out = '';
  let err = '';
  child.stdout.on('data', chunk => { out += chunk; });
  child.stderr.on('data', chunk => { err += chunk; });
  const [status] = await once(child, 'close');

  assert.equal(status, 0, err);
  assert.deepEqual(JSON.parse(out), ['network', 'network']);
  // 本机的登录服务和回调都没有经过代理
  assert.deepEqual(seen, ['auth.example.invalid:443', 'api.example.invalid:443']);
});
