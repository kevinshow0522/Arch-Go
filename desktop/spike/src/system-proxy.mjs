// 浏览器走 Windows 系统代理，Node 不会自己读它：在这里换成环境变量，由 开始检查.cmd 设上
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';

const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';

// registry 是 reg query 的输出
export function proxyVariables(registry) {
  const read = name => registry.match(new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(\\S.*?)\\s*$`, 'm'))?.[1] ?? '';
  if (Number(read('ProxyEnable')) !== 1) return {};
  // 两种写法：host:port，或 http=host:port;https=host:port
  const servers = {};
  for (const part of read('ProxyServer').split(/[;\s]+/).filter(Boolean)) {
    const [, scheme, server] = part.match(/^(?:(\w+)=)?(.+)$/);
    for (const name of scheme ? [scheme.toLowerCase()] : ['https', 'http']) servers[name] = server;
  }
  const url = server => (server.includes('://') ? server : `http://${server}`);
  return {
    ...(servers.https && { HTTPS_PROXY: url(servers.https) }),
    ...(servers.http && { HTTP_PROXY: url(servers.http) }),
  };
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  try {
    const registry = execFileSync('reg', ['query', KEY], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const [name, value] of Object.entries(proxyVariables(registry))) console.log(`${name}=${value}`);
  } catch {
    // 读不到就当没有系统代理
  }
}
