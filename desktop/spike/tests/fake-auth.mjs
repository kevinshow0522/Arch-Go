// 假登录服务：授权、换令牌、续期、撤销、模型列表都在本机，签发测试用的 RS256 令牌
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';

export async function startFakeAuth() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const otherKey = (await generateKeyPair('RS256')).privateKey;
  const jwk = { ...await exportJWK(publicKey), kid: 'test', alg: 'RS256', use: 'sig' };
  const codes = new Map();
  const refreshTokens = new Map(); // 刷新令牌 → client_id，用过即删

  const fake = {
    requests: { authorize: [], token: [], revoke: [], models: [] },
    // 测试用来制造异常情况
    callback: params => params, // 改回调参数
    claims: claims => claims, // 改 ID 令牌内容
    foreignKey: false, // 用不在 JWKS 里的密钥签名
    scope: SCOPE,
    models: [],
    tokenStatus: undefined, // 设了就让令牌地址回这个状态码
    modelsStatus: undefined,
    discoveryStatus: undefined,
    jwksStatus: undefined,
    revokeStatus: undefined,
    codes: [], // 发出过的授权码
    issued: [], // 发出过的所有令牌，用来查有没有泄露
  };

  function newTokens(clientId) {
    const access = `access-${randomUUID()}`;
    const refresh = `refresh-${randomUUID()}`;
    refreshTokens.set(refresh, clientId);
    fake.issued.push(access, refresh);
    return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: 3600, scope: fake.scope };
  }

  async function handle(request, response) {
    const url = new URL(request.url, fake.issuer);
    let body = '';
    for await (const chunk of request) body += chunk;
    const form = Object.fromEntries(new URLSearchParams(body));
    const send = (status, value) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(value === undefined ? undefined : JSON.stringify(value));
    };
    const route = `${request.method} ${url.pathname}`;

    if (route === 'GET /.well-known/openid-configuration') {
      if (fake.discoveryStatus) return send(fake.discoveryStatus, {});
      return send(200, {
        issuer: fake.issuer, jwks_uri: `${fake.issuer}/jwks`, revocation_endpoint: `${fake.issuer}/revoke-here`,
      });
    }
    if (route === 'GET /jwks') return send(fake.jwksStatus ?? 200, { keys: [jwk] });

    if (route === 'GET /api/accounts/authorize') {
      const query = Object.fromEntries(url.searchParams);
      fake.requests.authorize.push(query);
      const clientId = query.client_id === 'dynamic_agent_client' ? `client-${randomUUID()}` : query.client_id;
      const code = `code-${randomUUID()}`;
      codes.set(code, { ...query, clientId });
      fake.codes.push(code);
      const target = new URL(query.redirect_uri);
      const params = fake.callback({ code, state: query.state, client_id: clientId, scope: fake.scope });
      target.search = new URLSearchParams(params).toString();
      response.writeHead(302, { location: target.href });
      return response.end();
    }

    if (route === 'POST /api/accounts/oauth/token') {
      fake.requests.token.push({ ...form, contentType: request.headers['content-type'] });
      if (fake.tokenStatus) return send(fake.tokenStatus, { error: 'refused' });
      if (form.resource !== 'https://api.openai.com/v1' || 'client_secret' in form) return send(400, {});
      if (form.grant_type === 'refresh_token') {
        if (refreshTokens.get(form.refresh_token) !== form.client_id) return send(400, { error: 'invalid_grant' });
        refreshTokens.delete(form.refresh_token);
        return send(200, newTokens(form.client_id));
      }
      const grant = codes.get(form.code);
      codes.delete(form.code);
      const challenge = createHash('sha256').update(form.code_verifier ?? '').digest('base64url');
      if (form.grant_type !== 'authorization_code' || !grant || grant.clientId !== form.client_id
        || grant.redirect_uri !== form.redirect_uri || grant.code_challenge !== challenge) {
        return send(400, { error: 'invalid_grant' });
      }
      const now = Math.floor(Date.now() / 1000);
      const claims = fake.claims({
        iss: fake.issuer, aud: grant.clientId, sub: 'user-1', email: 'user@example.com',
        nonce: grant.nonce, iat: now, exp: now + 3600,
      });
      const idToken = await new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: 'test' })
        .sign(fake.foreignKey ? otherKey : privateKey);
      fake.issued.push(idToken);
      return send(200, { ...newTokens(grant.clientId), id_token: idToken });
    }

    if (route === 'POST /revoke-here') {
      fake.requests.revoke.push(form);
      if (fake.revokeStatus) return send(fake.revokeStatus, {});
      refreshTokens.delete(form.token);
      return send(200);
    }
    if (route === 'GET /v1/models') {
      fake.requests.models.push({ authorization: request.headers.authorization });
      if (fake.modelsStatus) return send(fake.modelsStatus, {});
      return send(200, { models: fake.models });
    }
    return send(404, {});
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(() => response.destroy());
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  fake.issuer = `http://127.0.0.1:${server.address().port}`;
  fake.apiBase = `${fake.issuer}/v1`;
  fake.close = () => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
  return fake;
}
