// settings.json：只有用户编号、看没看过说明、窗口大小。丢了或坏了就当没有，不影响项目
import {randomUUID} from 'node:crypto';
import {mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {z} from 'zod';
import {ApiError} from '../core/errors.ts';

const shape = z.object({
  user_id: z.string().nullable(),
  notice_seen: z.boolean(),
  window: z.object({width: z.int().positive(), height: z.int().positive()}).nullable(),
});
export type Settings = z.infer<typeof shape>;
export type SettingsFile = {read(): Settings; write(change: Partial<Settings>): void};

const EMPTY: Settings = {user_id: null, notice_seen: false, window: null};

export function openSettings(dataDir: string): SettingsFile {
  const file = path.join(dataDir, 'settings.json');

  function read(): Settings {
    try {
      return shape.parse(JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      return EMPTY;
    }
  }

  return {
    read,
    write(change) {
      const temp = `${file}.${randomUUID()}.tmp`;
      try {
        mkdirSync(dataDir, {recursive: true});
        writeFileSync(temp, JSON.stringify({...read(), ...change}, null, 2), {flush: true});
        renameSync(temp, file);
      } catch {
        rmSync(temp, {force: true});
        throw new ApiError('invalid', '设置没有存下来。请检查磁盘是不是满了，再试一次。');
      }
    },
  };
}
