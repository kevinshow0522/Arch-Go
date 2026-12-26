// 在主程序启动前整理代理设置，结果由 开始检查.cmd 设成环境变量。
// 浏览器走 Windows 系统代理，Node 不会自己读它；而代理写得不对时，Node 一启动就会崩溃
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';

const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';

// registry 是 reg query 的输出。variables 里空字符串表示清掉；ignored 表示有看不懂的设置
export function proxySettings(env, registry, nodeVersion = process.versions.node) {
  const [major, minor] = nodeVersion.split('.').map(Number);
  // 24.16 之前的 Node 遇到 socks5 代理，一启动就崩溃
  const usable = ['http:', 'https:', ...(major > 24 || (major === 24 && minor >= 16) ? ['socks5:'] : [])];
  const system = readSystemProxy(registry);
  const variables = {};
  let ignored = false;
  for (const [name, scheme] of [['HTTPS_PROXY', 'https'], ['HTTP_PROXY', 'http']]) {
    const own = env[name] || env[name.toLowerCase()];
    const candidates = [own, system[scheme]].filter(Boolean);
    const url = candidates.map(value => proxyUrl(value, usable)).find(Boolean);
    if (candidates.length && proxyUrl(candidates[0], usable) === null) ignored = true;
    if (url) variables[name] = url;
    else if (own) variables[name] = '';
  }
  if (!variables.HTTPS_PROXY && system.socks) variables.KI_SYSTEM_PROXY = 'socks';
  return { variables, ignored };
}

// 代理设置里不能写进报告的部分：地址（连端口）和账号
export function proxySecrets(env) {
  return Object.entries(env).filter(([name, value]) => /^(https?|all)_proxy$/i.test(name) && value).flatMap(([, value]) => {
    const url = parse(value);
    return url ? [value, url.host, url.hostname, url.username, url.password] : [value];
  });
}

function readSystemProxy(registry) {
  // 只在同一行里找值：ProxyServer 可能是空的
  const read = name => registry.match(new RegExp(`^[^\\S\\r\\n]*${name}[^\\S\\r\\n]+REG_\\w+[^\\S\\r\\n]+(\\S.*?)[^\\S\\r\\n]*$`, 'm'))?.[1] ?? '';
  if (Number(read('ProxyEnable')) !== 1) return {};
  // 两种写法：host:port，或 http=host:port;https=host:port
  const servers = {};
  for (const part of read('ProxyServer').split(/[;\s]+/).filter(Boolean)) {
    const [, scheme, server] = part.match(/^(?:(\w+)=)?(.*)$/);
    for (const name of scheme ? [scheme.toLowerCase()] : ['https', 'http']) servers[name] = server;
  }
  return servers;
}

function parse(value) {
  const text = value.trim();
  return URL.parse(text.includes('://') ? text : `http://${text}`);
}

// Node 只收“协议://地址:端口”，多出来的路径也会让它崩溃
function proxyUrl(value, usable) {
  const url = parse(value);
  if (!url || !url.hostname || !usable.includes(url.protocol)) return null;
  Object.assign(url, { pathname: '', search: '', hash: '' });
  return url.href.replace(/\/$/, '');
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  let registry = '';
  try {
    registry = execFileSync('reg', ['query', KEY], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    // 读不到就当没有系统代理
  }
  const { variables, ignored } = proxySettings(process.env, registry);
  for (const [name, value] of Object.entries(variables)) console.log(`${name}=${value}`);
  if (ignored) console.error('有一处代理设置用不了，已忽略；如果后面连不上网，请检查代理设置。');
}
