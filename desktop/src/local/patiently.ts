// Windows 上文件可能正被杀毒软件看着，等一下再试。只用在很小的文件上：等的时候整个应用都停着
export function patientlySync<T>(work: () => T): T {
  for (const wait of [50, 200, 500]) {
    try {
      return work();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
  return work();
}
