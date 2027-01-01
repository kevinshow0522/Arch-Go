// 开一个真的应用窗口来测。先要 npm run build；Linux 上要有显示器，没有就用 xvfb-run -a
import {createRequire} from 'node:module';
import path from 'node:path';
import type {TestContext} from 'node:test';
import {_electron} from 'playwright';
import type {ElectronApplication, Page} from 'playwright';
import {closersOf} from '../helpers.ts';

export const ELECTRON = createRequire(import.meta.url)('electron') as unknown as string;
export const DESKTOP = path.resolve(import.meta.dirname, '../..');
// 自动检查的机器上，Linux 不让 Electron 用它自己的沙箱。只有测试这样启动，应用里没有这个开关
export const ARGS = [...process.platform === 'linux' ? ['--no-sandbox'] : [], DESKTOP];

export type Running = {app: ElectronApplication; page: Page; close(): Promise<void>};

export async function openApp(t: TestContext, dataDir: string): Promise<Running> {
  const app = await _electron.launch({executablePath: ELECTRON, args: ARGS, env: {...process.env, KI_DATA_DIR: dataDir} as Record<string, string>});
  let closing: Promise<void> | undefined;
  const close = () => closing ??= app.close();
  closersOf(t).push({close});
  return {app, page: await app.firstWindow(), close};
}
