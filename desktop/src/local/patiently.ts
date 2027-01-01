// Windows 上文件可能正被杀毒软件看着，等一下再试
import {setTimeout as sleep} from 'node:timers/promises';

const WAITS = [50, 200, 500];
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';

export async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (const wait of WAITS) {
    try {
      return await work();
    } catch (error) {
      if (missing(error)) throw error;
      await sleep(wait);
    }
  }
  return work();
}

// 只用在很小的文件上：等的时候整个应用都停着
export function patientlySync<T>(work: () => T): T {
  for (const wait of WAITS) {
    try {
      return work();
    } catch (error) {
      if (missing(error)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
  return work();
}
