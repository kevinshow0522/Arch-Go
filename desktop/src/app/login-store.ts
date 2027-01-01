// login.bin：登录信息加密后存在这台电脑上。先写临时文件再改名，不会留下半份。
// 写和删排队做，删掉以后不会又被前一次写回来
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import type {Registration, Session} from './openai-auth.ts';

const OTHER_ACCOUNT = '上次的登录信息在这里打不开（可能换了 Windows 账户），请重新登录。';
const UNREADABLE = '上次的登录信息现在读不出来，可能被别的程序占着。请重新打开应用；还不行就重新登录。';
const NOT_ENCRYPTED = '这台电脑不能加密保存登录信息。这次能用，关掉应用后要重新登录。';
const NOT_SAVED = '新的登录信息没能存到这台电脑上。这次能用，关掉应用后要重新登录。';
const NOT_REPLACED = '新的登录信息没能存到这台电脑上，以前的也没能删掉。这次能用；下次打开可能还是上一个账号，那时请先退出登录，再重新登录。';

// 用系统账户加密。一直用不了的电脑也有，所以先问 available
export type Crypt = {
  available(): Promise<boolean>;
  encrypt(text: string): Promise<Uint8Array>;
  decrypt(data: Uint8Array): Promise<{result: string; shouldReEncrypt: boolean}>; // 系统换了钥匙时，请应用重新存一遍
};

export type Saved = Session | Registration;
export type Store = ReturnType<typeof openStore>;

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';

export function openStore(dataDir: string, crypt: Crypt) {
  const file = path.join(dataDir, 'login.bin');
  const draft = `${file}.tmp`;
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const turn = last.then(work);
    last = turn;
    return turn;
  };

  async function put(value: Saved): Promise<string | null> {
    try {
      if (!await crypt.available()) return NOT_ENCRYPTED;
      const data = await crypt.encrypt(JSON.stringify(value));
      await mkdir(dataDir, {recursive: true});
      await writeFile(draft, data, {mode: 0o600, flush: true});
      await patiently(() => rename(draft, file));
      return null;
    } catch {
      return NOT_SAVED;
    }
  }

  // 返回 login.bin 和没写完的那份各自删掉了没有
  const erase = (): Promise<boolean[]> =>
    Promise.all([file, draft].map(item => patiently(() => rm(item, {force: true})).then(() => true, () => false)));

  return {
    // 没有存过时，两样都是 null
    async read(): Promise<{saved: Saved | null; problem: string | null}> {
      let data: Buffer;
      try {
        data = await patiently(() => readFile(file));
      } catch (error) {
        return {saved: null, problem: missing(error) ? null : UNREADABLE};
      }
      try {
        const {result, shouldReEncrypt} = await crypt.decrypt(data);
        const saved: Saved = JSON.parse(result);
        if (shouldReEncrypt) void inTurn(() => put(saved)); // 存不下也不要紧，旧的还能用
        return {saved, problem: null};
      } catch {
        return {saved: null, problem: OTHER_ACCOUNT};
      }
    },
    // 返回没存下的原因。outdated：文件里还是上一次登录的，存不下就删掉，免得下次打开变回旧账号
    write: (value: Saved, outdated: boolean) => inTurn(async () => {
      const problem = await put(value);
      if (!problem || !outdated) return problem;
      const [oldGone] = await erase();
      return oldGone ? problem : NOT_REPLACED;
    }),
    // 返回有没有删掉
    remove: () => inTurn(async () => (await erase()).every(Boolean)),
    // 等排着的都做完
    idle: () => inTurn(async () => {}),
  };
}

// Windows 上文件可能正被杀毒软件看着，等一下再试
async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (const wait of [50, 200, 500]) {
    try {
      return await work();
    } catch (error) {
      if (missing(error)) throw error;
      await sleep(wait);
    }
  }
  return work();
}
