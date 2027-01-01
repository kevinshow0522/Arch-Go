// settings.json：只有用户编号、看没看过说明、窗口大小。丢了或坏了就当没有，不影响项目；一时读不出来的不算
import {randomUUID} from 'node:crypto';
import {mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {z} from 'zod';
import {ApiError} from '../core/errors.ts';
import {patientlySync} from '../local/patiently.ts';

const shape = z.object({
  user_id: z.string().nullable(),
  notice_seen: z.boolean(),
  window: z.object({width: z.int().positive(), height: z.int().positive()}).nullable(),
});
export type Settings = z.infer<typeof shape>;
export type SettingsFile = {read(): Settings; write(change: Partial<Settings>): void}; // 读不出来、存不下时报错，说明原因

const EMPTY: Settings = {user_id: null, notice_seen: false, window: null};

export function openSettings(dataDir: string): SettingsFile {
  const file = path.join(dataDir, 'settings.json');

  let known: Settings | null = null; // 读到过的。只有应用自己改这个文件，以后就用它

  function load(): Settings {
    let text: string;
    try {
      text = patientlySync(() => readFileSync(file, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY;
      throw new ApiError('invalid', '应用的设置现在读不出来，可能被别的程序占着。请关掉应用，过一会儿再打开。');
    }
    try {
      return shape.parse(JSON.parse(text));
    } catch {
      return EMPTY;
    }
  }
  const read = () => known ??= load();

  return {
    read,
    write(change) {
      const next = {...read(), ...change};
      const temp = `${file}.${randomUUID()}.tmp`;
      try {
        mkdirSync(dataDir, {recursive: true});
        writeFileSync(temp, JSON.stringify(next, null, 2), {flush: true});
        patientlySync(() => renameSync(temp, file));
        known = next;
      } catch {
        rmSync(temp, {force: true});
        throw new ApiError('invalid', '设置没有存下来。请检查磁盘是不是满了，再试一次。');
      }
    },
  };
}
