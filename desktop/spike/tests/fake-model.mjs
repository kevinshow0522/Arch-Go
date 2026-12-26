import { once } from 'node:events';
import { createServer } from 'node:http';

// 假的 Responses 接口：每个请求按顺序回一个输出项。
// 特殊步骤：{httpStatus, body} 返回错误；{hang: true} 一直不回。
// steps 也可以是函数：按请求内容给出这一步，用于有子代理同时来请求时。
export async function startFakeModel(steps) {
  const requests = [];
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || !req.url.endsWith('/responses')) return res.writeHead(404).end();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    const id = `resp_${requests.length}`;
    const step = (typeof steps === 'function' ? steps(requests.at(-1)) : steps[requests.length - 1])
      ?? { httpStatus: 400, body: { error: { message: '假模型没有更多步骤' } } };
    if (step.hang) return;
    if (step.httpStatus) {
      res.writeHead(step.httpStatus, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(step.body));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = event => res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    send({ type: 'response.created', response: { id } });
    send({ type: 'response.output_item.done', item: step });
    send({
      type: 'response.completed',
      response: {
        id,
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: null, output_tokens_details: null },
      },
    });
    res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    requests,
    async close() {
      server.closeAllConnections();
      await new Promise(done => server.close(done));
    },
  };
}
