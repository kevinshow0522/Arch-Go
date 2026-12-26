import { registerHooks } from 'node:module';

// 只给对照测试用：加载时把 engine.mjs 的副本改成“能写、能执行”，源文件和正常引擎不受影响。
// 对照用来证明越界调用的写法是对的，被拒绝是因为我们的限制。
const LOOSE_URL = new URL('../src/engine.mjs?loose', import.meta.url).href;
const CHANGES = [
  ["sandbox: 'read-only'", "sandbox: 'danger-full-access'"],
  ["text('read-only')", "text('danger-full-access')"],
  ["'shell_tool', 'unified_exec', ", ''],
];

const hooks = registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (url !== LOOSE_URL) return loaded;
    let source = String(loaded.source);
    for (const [from, to] of CHANGES) {
      if (source.split(from).length !== 2) throw new Error(`engine.mjs 里应当正好有一处 ${from}`);
      source = source.replace(from, to);
    }
    return { ...loaded, source };
  },
});
export const { startEngine: startLooseEngine } = await import(LOOSE_URL);
hooks.deregister();
