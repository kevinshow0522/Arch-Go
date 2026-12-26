import test from 'node:test';
import assert from 'node:assert/strict';
import {mcp} from '../lib/mcp.mjs';
import {GET} from '../app/route.ts';

async function rpc(method, params) {
  const req = new Request('https://ki.invalid/mcp', {
    method: 'POST',
    headers: {'Content-Type':'application/json','mcp-protocol-version':'2026-07-28'},
    body: JSON.stringify({jsonrpc:'2.0',id:1,method,params})
  });
  return (await mcp(req, null, null)).json();
}

test('旧页面已撤下，根地址不返回项目或界面', async () => {
  const res = GET();
  assert.equal(res.status,410);
  assert.equal(await res.text(),'');
  assert.equal(res.headers.get('cache-control'),'no-store');
});

test('保留数据工具，移除侧栏、资源及旧版界面调用', async () => {
  for (const method of ['initialize','server/discover','tools/list']) {
    const {result} = await rpc(method);
    assert.equal(result.resultType,'complete');
    if (method !== 'initialize') {
      assert.equal(result.cacheScope,'private');
      assert.equal(result.ttlMs,0);
    }
    if (method === 'tools/list') {
      assert.deepEqual(result.tools.map(t=>t.name).sort(), [
        'ki_cloud_get_project','ki_cloud_list_projects','ki_cloud_publish_artifact','ki_cloud_publish_progress'
      ]);
      for (const t of result.tools) {
        assert.deepEqual(t._meta.ui,{visibility:['model']});
        assert.equal(t._meta['openai/widgetAccessible'],false);
        assert.equal(t._meta['openai/ui'],undefined);
      }
    } else assert.deepEqual(result.capabilities,{tools:{}});
  }
  for (const name of ['resources/list','resources/read']) {
    assert.equal((await rpc(name,{uri:'ui://ki-arch/cloud-workbench-0.6.1.html'})).error.code,-32601);
  }
  assert.ok((await rpc('tools/call',{name:'ki_cloud_open_workbench'})).result.isError);
});
