// 开一个真的应用窗口来测。先要 npm run build；Linux 上要有显示器，没有就用 xvfb-run -a
import {mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import type {TestContext} from 'node:test';
import {_electron} from 'playwright';
import type {ElectronApplication, Page} from 'playwright';
import {openSettings} from '../../src/app/settings.ts';
import {openService} from '../../src/core/service.ts';
import {openWorkspace} from '../../src/local/workspace.ts';
import {closersOf, send, tempDir, testModules} from '../helpers.ts';

export const ELECTRON = createRequire(import.meta.url)('electron') as unknown as string;
export const DESKTOP = path.resolve(import.meta.dirname, '../..');
// 自动检查的机器上，Linux 不让 Electron 用它自己的沙箱。只有测试这样启动，应用里没有这个开关
export const ARGS = [...process.platform === 'linux' ? ['--no-sandbox'] : [], DESKTOP];

export type Running = {app: ElectronApplication; page: Page; close(): Promise<void>};

// Linux 上没设语言环境时，Electron 认不出中文文件名
export const envFor = (dataDir: string) =>
  ({...process.env, ...process.platform === 'linux' ? {LC_ALL: 'C.UTF-8'} : {}, KI_DATA_DIR: dataDir}) as Record<string, string>;

export async function openApp(t: TestContext, dataDir: string, args: string[] = []): Promise<Running> {
  const app = await _electron.launch({executablePath: ELECTRON, args: [...args, ...ARGS], env: envFor(dataDir)});
  let closing: Promise<void> | undefined;
  const close = () => closing ??= app.close();
  closersOf(t).push({close});
  return {app, page: await app.firstWindow(), close};
}

// 像用过一次那样：写过名字，有一个项目，选好了文件夹。应用里还没有模块，所以项目由测试来建
export async function usedBefore(t: TestContext) {
  const {dir} = tempDir(t);
  const dataDir = path.join(dir, '应用 数据');
  const folder = path.join(dir, '沿河 步道');
  mkdirSync(folder);
  const service = openService({dbPath: path.join(dataDir, 'project.db'), modules: testModules});
  const user_id = service.createUser('周宁');
  const {project_id} = await send(service.connect(service.issueUserCredential(user_id)), 'createProject',
    {name: '沿河步道', module_id: 'k-test', type_id: null});
  service.close();
  await openWorkspace(dataDir).bind(project_id, folder);
  openSettings(dataDir).write({user_id, notice_seen: true});
  return {dir, dataDir, folder, user_id, project_id: String(project_id)};
}
