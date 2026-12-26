import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';

const SAVE_DRAFT = {
  name: 'save_draft',
  description: '把成果草稿存进项目',
  inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
};

// 本机的项目工具服务：无会话的 HTTP MCP
export async function startToolServer() {
  const token = randomBytes(32).toString('hex');
  const calls = [];

  const handle = ({ method, params }) => {
    if (method === 'initialize') {
      return {
        result: {
          protocolVersion: params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'ki', version: '1' },
        },
      };
    }
    if (method === 'tools/list') return { result: { tools: [SAVE_DRAFT] } };
    if (method === 'tools/call') {
      const code = params?.arguments?.code;
      if (params?.name !== SAVE_DRAFT.name || typeof code !== 'string') {
        return { error: { code: -32602, message: '工具名或参数不对' } };
      }
      calls.push({ code });
      return { result: { content: [{ type: 'text', text: '已存草稿' }] } };
    }
    return { error: { code: -32601, message: '不支持的方法' } };
  };

  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) return res.writeHead(401).end();
    if (req.method !== 'POST') return res.writeHead(405, { allow: 'POST' }).end();
    let message;
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      message = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return res.writeHead(400).end();
    }
    // 通知没有 id，只需应答已收到
    if (message?.id === undefined) return res.writeHead(202).end();
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...handle(message) }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  return {
    url: `http://127.0.0.1:${server.address().port}/mcp`,
    token,
    calls,
    async close() {
      server.closeAllConnections();
      await new Promise(done => server.close(done));
    },
  };
}
