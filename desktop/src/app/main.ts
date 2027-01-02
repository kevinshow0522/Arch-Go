// 应用从这里开始：拿单实例锁，打开项目库和文字库，开窗口，把窗口接到通道上；关的时候按顺序关
import {mkdirSync, readdirSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, safeStorage, session, shell, utilityProcess} from 'electron';
import type {IpcMainEvent, IpcMainInvokeEvent, OpenDialogOptions} from 'electron';
import {ApiError} from '../core/errors.ts';
import {loadModules} from '../core/module-definition.ts';
import {openService} from '../core/service.ts';
import {startCalculator} from '../local/calculator.ts';
import {startReader} from '../local/reader-process.ts';
import type {ReaderChild} from '../local/reader-process.ts';
import {gatherChanges, openChannel} from './channel.ts';
import type {Change} from './channel.ts';
import {openHost} from './host.ts';
import type {Host} from './host.ts';
import type {Desktop} from './local-method.ts';
import {openLog} from './log.ts';
import {openAccount} from './login.ts';
import {openSettings} from './settings.ts';
import type {Settings} from './settings.ts';

const DIST = import.meta.dirname;
const PAGE = 'app://ki/';
const SIZE = {width: 1280, height: 820};
const SMALLEST = {minWidth: 960, minHeight: 600};
const TYPES: Record<string, string> = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'};
// 只能用应用自己的文件；data: 只给页面图用
const POLICY = ["default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ');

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

// 不开新窗口，不跳到别的网址，不下载，不给摄像头之类的权限；页面也拦不住关窗口
function lockDown(): void {
  app.on('web-contents-created', (_, contents) => {
    contents.setWindowOpenHandler(() => ({action: 'deny'}));
    contents.on('will-navigate', event => event.preventDefault());
    contents.on('will-redirect', event => event.preventDefault());
    contents.on('will-attach-webview', event => event.preventDefault());
    contents.on('will-prevent-unload', event => event.preventDefault());
  });
  session.defaultSession.on('will-download', event => event.preventDefault());
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.setSpellCheckerLanguages([]); // 不用拼写检查；不写这句，一打开就去谷歌下载词典
}

// serviceName 是任务管理器里显示的名字
const startAs = (serviceName: string) => (script: string): ReaderChild => {
  const child = utilityProcess.fork(script, [], {stdio: 'ignore', serviceName});
  return {
    send: message => child.postMessage(message),
    onMessage: listener => { child.on('message', listener); },
    onExit: listener => { child.once('exit', listener); },
    kill: () => { child.kill(); },
  };
};

protocol.registerSchemesAsPrivileged([{scheme: 'app', privileges: {standard: true, secure: true}}]);

const dataDir = findDataDir();
// Electron 自己的文件也放在这里，不放默认的漫游目录。以后不能再换：解开登录信息的钥匙也在里面
const own = path.join(dataDir, 'electron');
try {
  mkdirSync(own, {recursive: true});
} catch {
  dialog.showErrorBox('KI Arch 打不开', '存应用数据的文件夹建不了。请检查磁盘是不是满了、能不能写，再打开一次。');
  process.exit(1);
}
app.setPath('userData', own);

const log = openLog(path.join(dataDir, 'logs'));
const settings = openSettings(dataDir);
// 不接的话，Electron 会弹出带堆栈和本机位置的英文窗口
process.on('uncaughtException', error => log.error('没人接的错', error));
process.on('unhandledRejection', error => log.error('没人接的错', error));

let window: BrowserWindow | null = null;
let host: Host | null = null;
let trouble: ApiError | null = null; // 没有打开成功的原因
let closing = false;
let reopen = false;

const changes = gatherChanges(change => window?.webContents.send('ki-change', change));
const channel = openChannel({
  host() {
    if (trouble || !host) throw trouble ?? new ApiError('blocked', '应用还没有打开好，请等一下。');
    return host;
  },
  changed: changes.add, log,
});

async function choose(options: OpenDialogOptions): Promise<string[]> {
  const {canceled, filePaths} = await dialog.showOpenDialog(window!, options);
  return canceled ? [] : filePaths;
}

const desktop: Desktop = {
  chooseFolder: async () => (await choose({title: '选项目文件夹', buttonLabel: '选这个文件夹', properties: ['openDirectory', 'createDirectory']}))[0] ?? null,
  // Windows 上一个窗口里不能又选文件又选文件夹
  chooseFiles: what => choose({title: `选要导入的${what}`, buttonLabel: '选好了', properties: [what === '文件' ? 'openFile' : 'openDirectory', 'multiSelections']}),
  open: async file => await shell.openPath(file) === '',
  showInFolder: file => shell.showItemInFolder(file),
  async saveFile(name) {
    const {canceled, filePath} = await dialog.showSaveDialog(window!, {title: '导出表格', defaultPath: name, filters: [{name: 'Excel 表格', extensions: ['xlsx']}]});
    return canceled || !filePath ? null : filePath;
  },
};

function openHostHere(): Host {
  const service = openService({dbPath: path.join(dataDir, 'project.db'),
    modules: loadModules({moduleRoots: [path.join(DIST, 'modules')], skillRoots: [path.join(DIST, 'skills')]})});
  const loginChanged: Change = {project_id: null, what: '登录'};
  const account = openAccount({dataDir, fetch: (url, init) => net.fetch(url, init), openBrowser: url => shell.openExternal(url),
    onChange: () => changes.add(loginChanged), crypt: {
      available: () => safeStorage.isAsyncEncryptionAvailable(),
      encrypt: text => safeStorage.encryptStringAsync(text),
      decrypt: data => safeStorage.decryptStringAsync(Buffer.from(data)),
    }});
  const reader = startReader({script: path.join(DIST, 'reader.js'), pdfData: path.join(DIST, 'pdf'), start: startAs('KI Arch 读文件')});
  const calculator = startCalculator({script: path.join(DIST, 'things.js'), start: startAs('KI Arch 计算'),
    onTrouble: trouble => log.error('没有算成', trouble)});
  return openHost({dataDir, service, settings, account, reader, calculator, desktop, log, changed: changes.add});
}

function lastSize(): Settings['window'] {
  try {
    return settings.read().window;
  } catch {
    return null; // 读不出来的原因，窗口里会说
  }
}

function openWindow(): BrowserWindow {
  const opened = new BrowserWindow({...SIZE, ...lastSize(), ...SMALLEST, show: false, title: 'KI Arch',
    webPreferences: {preload: path.join(DIST, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false,
      spellcheck: false, devTools: !app.isPackaged}});
  opened.once('ready-to-show', () => opened.show());
  opened.on('close', () => {
    const {width, height} = opened.getNormalBounds();
    try {
      settings.write({window: {width, height}});
    } catch {
      // 没记住窗口大小，不耽误关
    }
  });
  opened.on('closed', () => { window = null; });
  opened.webContents.on('render-process-gone', (_, {reason}) => log.note(`界面退出了：${reason}`));
  void opened.loadURL(PAGE);
  return opened;
}

const fromMainWindow = ({sender, senderFrame}: IpcMainEvent | IpcMainInvokeEvent) =>
  window !== null && sender === window.webContents && senderFrame === sender.mainFrame && sender.getURL().startsWith(PAGE);

function openApp(): void {
  Menu.setApplicationMenu(null);
  lockDown();
  servePage();
  takeCalls();
  openProjects();
  window = openWindow();
}

function takeCalls(): void {
  ipcMain.handle('ki', (event, kind, method, input) => channel.answer(fromMainWindow(event), kind, method, input));
  ipcMain.on('ki-drop', (event, id, file) => { if (fromMainWindow(event)) host?.dropped(id, file); });
}

// 打不开的，窗口照样开，在里面说明原因
function openProjects(): void {
  try {
    host = openHostHere();
    host.start();
  } catch (error) {
    log.error('没有打开成功', error);
    trouble = error instanceof ApiError ? error : new ApiError('invalid', '应用没有打开成功。请关掉再打开一次；还不行，请检查磁盘是不是满了。');
  }
}

// 不退出的话，看不见的进程占着单实例锁，再双击也打不开
function giveUp(error: unknown): void {
  log.error('窗口没有打开', error);
  dialog.showErrorBox('KI Arch 打不开', '应用的文件可能不全，请重新解压或者重新安装一次。项目和资料都还在。');
  app.quit();
}

async function closeApp(): Promise<void> {
  channel.close();
  changes.stop();
  window?.close();
  await host?.close();
  log.note('关了');
  if (reopen) app.relaunch();
  app.exit();
}

if (app.requestSingleInstanceLock()) {
  log.note(`打开，版本 ${app.getVersion()}`);
  app.on('second-instance', () => {
    if (closing) reopen = true; // 窗口已经关了，正在收尾：收好以后再打开
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', event => {
    event.preventDefault();
    if (closing) return;
    closing = true;
    void closeApp();
  });
  void app.whenReady().then(openApp).catch(giveUp);
} else {
  app.exit();
}
