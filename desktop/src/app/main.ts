// 应用从这里开始：拿单实例锁，开窗口
import {mkdirSync, readdirSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {app, BrowserWindow, Menu, protocol, session} from 'electron';

const DIST = import.meta.dirname;
const PAGE = 'app://ki/';
const TYPES: Record<string, string> = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'};
// 只能用应用自己的文件；data: 只给页面图用
const POLICY = ["default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ');

protocol.registerSchemesAsPrivileged([{scheme: 'app', privileges: {standard: true, secure: true}}]);

// KI_DATA_DIR 只在没打包时有效，给测试用
function findDataDir(): string {
  if (!app.isPackaged && process.env.KI_DATA_DIR) return path.resolve(process.env.KI_DATA_DIR);
  const local = process.platform === 'win32' ? path.join('AppData', 'Local') : path.join('.local', 'share');
  return path.join(process.env.LOCALAPPDATA ?? path.join(app.getPath('home'), local), 'KI-Arch');
}

// 界面的文件只有打包时就有的那几个，别的网址一律没有
function servePage(): void {
  const ui = path.join(DIST, 'ui');
  const files = new Map(readdirSync(ui, {recursive: true, withFileTypes: true}).filter(item => item.isFile())
    .map(item => path.join(item.parentPath, item.name))
    .map(file => [PAGE + path.relative(ui, file).replaceAll(path.sep, '/'), file]));
  files.set(PAGE, path.join(ui, 'index.html'));
  protocol.handle('app', async ({url, method}) => {
    const file = method === 'GET' ? files.get(url) : undefined;
    if (file === undefined) return new Response(null, {status: 404});
    return new Response(new Uint8Array(await readFile(file)), {headers: {'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'content-security-policy': POLICY, 'x-content-type-options': 'nosniff'}});
  });
}

// 不开新窗口，不跳到别的网址，不给摄像头之类的权限
function lockDown(): void {
  app.on('web-contents-created', (_, contents) => {
    contents.setWindowOpenHandler(() => ({action: 'deny'}));
    contents.on('will-navigate', event => event.preventDefault());
    contents.on('will-redirect', event => event.preventDefault());
    contents.on('will-attach-webview', event => event.preventDefault());
  });
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
}

function openWindow(): BrowserWindow {
  const window = new BrowserWindow({width: 1280, height: 820, minWidth: 960, minHeight: 600, show: false, title: 'KI Arch',
    webPreferences: {preload: path.join(DIST, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false,
      spellcheck: false, devTools: !app.isPackaged}}); // 拼写检查会去谷歌下载词典
  window.once('ready-to-show', () => window.show());
  void window.loadURL(PAGE);
  return window;
}

const dataDir = findDataDir();
// Electron 自己的文件也放在这里，不放默认的漫游目录。换了位置，存着的登录信息就解不开了
const own = path.join(dataDir, 'electron');
mkdirSync(own, {recursive: true});
app.setPath('userData', own);

let window: BrowserWindow | null = null;

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  });
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    lockDown();
    servePage();
    window = openWindow();
    window.on('closed', () => { window = null; });
  });
} else {
  app.quit();
}
