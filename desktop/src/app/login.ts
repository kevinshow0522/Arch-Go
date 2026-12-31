// ChatGPT 登录：令牌加密存在这台电脑上，只在主进程里用。界面只看得到 state()
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {listModels, LoginError, newHostId, refresh, revoke, signIn} from './openai-auth.ts';
import type {Fetch, Model, Registration, Session} from './openai-auth.ts';

const RENEW_BEFORE_MS = 5 * 60_000;
const RETRY_MS = 60_000;

const UNREADABLE = '上次的登录信息在这里打不开（可能换了 Windows 账户），请重新登录。';
const NOT_ENCRYPTED = '这台电脑不能加密保存登录信息。这次能用，关掉应用后要重新登录。';
const NOT_SAVED = '新的登录信息没能存到这台电脑上。这次能用，关掉应用后要重新登录。';
const NOT_REVOKED = '已经退出，这台电脑上的登录信息也删了，但没能通知 OpenAI。请到 ChatGPT 的设置里，把名叫 KI Arch 的应用断开。';
const NOT_DELETED = '这台电脑上的登录信息没能删掉。请重新打开应用，再退出一次。';
const NO_MODELS = '这个账号里没有能用的模型。';

export type AccountState = {status: '没登录' | '已登录' | '要重新登录' | '连不上'; models: Model[]; message: string | null};

// 用系统账户加密。一直用不了的电脑也有，所以先问 available
export type Crypt = {
  available(): Promise<boolean>;
  encrypt(text: string): Promise<Uint8Array>;
  decrypt(data: Uint8Array): Promise<string>;
};

export type AccountOptions = {
  dataDir: string;
  crypt: Crypt;
  openBrowser: (url: string) => unknown;
  fetch: Fetch;
  issuer?: string;
  apiBase?: string;
  onChange?: () => void; // state() 变了
  timeoutMs?: number;
  retryMs?: number;
};

export type Account = {
  state(): Promise<AccountState>; // 知道什么就返回什么，不等网络
  login(): Promise<void>;
  cancel(): void;
  logout(): Promise<void>;
  session(): Promise<{accessToken: string; expiresAt: number}>; // 令牌不能交给界面
};

// OpenAI 明确说不认这个令牌了
const rejected = (error: LoginError) => error.code === 'invalid';

export function openAccount(options: AccountOptions): Account {
  const {crypt, fetch, issuer, apiBase} = options;
  const store = openStore(options.dataDir, crypt);
  let session: Session | null = null;
  let registration: Registration = {hostId: newHostId()};
  let status: AccountState['status'] = '没登录';
  let models: Model[] = [];
  let problem: string | null = null;
  let unsaved: string | null = null; // 最新的令牌没存下的原因
  let askConsent = false;
  let loginCount = 0; // 第几次登录；等网络的时候换了，等来的结果就作废
  let waiting: {promise: Promise<void>; cancel: AbortController} | null = null;
  let refreshing: Promise<Session> | null = null; // OpenAI 的回答
  let renewing: Promise<Session> | null = null; // 回答来了，也存好了
  let retry: NodeJS.Timeout | undefined;

  const view = (): AccountState => ({status, models, message: [problem, session && unsaved].filter(Boolean).join('') || null});
  let shown = JSON.stringify(view());

  function show(change: Partial<{status: AccountState['status']; models: Model[]; problem: string | null}> = {}): void {
    ({status, models, problem} = {status, models, problem, ...change});
    const next = JSON.stringify(view());
    if (next === shown) return;
    shown = next;
    options.onChange?.();
  }

  async function save(): Promise<void> {
    unsaved = await store.write(session ?? registration);
  }

  const loaded = (async () => {
    const saved = await store.read();
    if (saved === null) return;
    if (saved === '打不开') return show({problem: UNREADABLE});
    registration = {clientId: saved.clientId, hostId: saved.hostId};
    if (!('accessToken' in saved)) return;
    session = saved;
    show({status: '已登录'});
    void checkModels();
  })();

  // 登录没用了：只留登记的编号
  async function drop(message: string): Promise<void> {
    loginCount += 1;
    session = null;
    show({status: '要重新登录', models: [], problem: message});
    await save();
  }

  // 登录还在，只是现在用不了：过一会儿再试
  function trouble(error: LoginError): void {
    show({status: error.code === 'network' ? '连不上' : '已登录', problem: error.message});
    clearTimeout(retry);
    retry = setTimeout(checkModels, options.retryMs ?? RETRY_MS);
    retry.unref();
  }

  function renew(): Promise<Session> {
    renewing ??= doRenew().finally(() => { renewing = null; });
    return renewing;
  }

  async function doRenew(): Promise<Session> {
    if (!session) throw new LoginError('signed_out');
    const own = loginCount;
    try {
      refreshing = refresh(session, {fetch, issuer});
      const next = await refreshing;
      if (own === loginCount) {
        session = next;
        await save();
        show();
      }
    } catch (error) {
      if (own === loginCount) {
        if (rejected(error as LoginError)) await drop((error as LoginError).message);
        else trouble(error as LoginError);
        throw error;
      }
    } finally {
      refreshing = null;
    }
    if (!session) throw new LoginError('signed_out'); // 等的时候退出了
    return session;
  }

  async function usable(): Promise<Session> {
    return session && session.expiresAt - Date.now() > RENEW_BEFORE_MS ? session : renew();
  }

  async function checkModels(): Promise<void> {
    if (!session) return;
    clearTimeout(retry);
    const own = loginCount;
    try {
      const found = await listModels(await usable(), {fetch, apiBase}).catch(async (error: LoginError) => {
        if (!rejected(error) || own !== loginCount) throw error;
        return listModels(await renew(), {fetch, apiBase}); // 没到期也可能被作废，换一个再试
      });
      if (own === loginCount) show({status: '已登录', models: found, problem: found.length ? null : NO_MODELS});
    } catch (error) {
      if (own !== loginCount) return;
      if (rejected(error as LoginError)) await drop((error as LoginError).message);
      else trouble(error as LoginError);
    }
  }

  async function doLogin(signal: AbortSignal): Promise<void> {
    await loaded;
    const saved = registration;
    try {
      const next = await signIn({
        saved, askConsent, signal, fetch, issuer, openBrowser: options.openBrowser, timeoutMs: options.timeoutMs,
        onRegistered: clientId => { registration = {...saved, clientId}; },
      });
      loginCount += 1;
      session = next;
      askConsent = false;
      await save();
      show({status: '已登录', models: [], problem: null});
      void checkModels();
    } catch (error) {
      const {code} = error as LoginError;
      askConsent ||= code === 'no_plan';
      // 在 ChatGPT 设置里断开过，存着的编号可能就失效了，浏览器里只会报错、等不到结果。下次重新登记
      if (saved.clientId && ['timeout', 'cancelled', 'invalid'].includes(code)) registration = {hostId: saved.hostId};
      if (!session && registration !== saved) await save();
      throw error;
    }
  }

  function cancel(): void {
    waiting?.cancel.abort();
  }

  return {
    async state() {
      await loaded;
      return view();
    },
    login() {
      if (!waiting) {
        const controller = new AbortController();
        const promise = doLogin(controller.signal).finally(() => { waiting = null; });
        waiting = {promise, cancel: controller};
      }
      return waiting.promise;
    },
    cancel,
    async logout() {
      cancel();
      await waiting?.promise.catch(() => {}); // 登录停稳了再删，免得又写回来
      await loaded;
      const own = session;
      const pending = refreshing;
      loginCount += 1;
      session = null;
      registration = {hostId: newHostId()};
      clearTimeout(retry);
      const deleted = store.remove();
      show({status: '没登录', models: [], problem: null});
      if (!await deleted && !session) show({problem: NOT_DELETED});
      if (!own) return;
      const latest = await pending?.catch(() => own) ?? own; // 正在续期的，要断开新换来的
      if (!await revoke(latest, {fetch, issuer}) && !session && !problem) show({problem: NOT_REVOKED});
    },
    async session() {
      await loaded;
      const {accessToken, expiresAt} = await usable();
      if (status === '连不上') void checkModels();
      return {accessToken, expiresAt};
    },
  };
}

// login.bin：先写临时文件再改名，不会留下半份。读写排队，删掉以后不会又被前一次写回来
function openStore(dataDir: string, crypt: Crypt) {
  const file = path.join(dataDir, 'login.bin');
  const draft = `${file}.tmp`;
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const turn = last.then(work);
    last = turn;
    return turn;
  };

  return {
    async read(): Promise<Session | Registration | '打不开' | null> {
      try {
        return JSON.parse(await crypt.decrypt(await readFile(file)));
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : '打不开';
      }
    },
    // 返回没存下的原因
    write: (value: Session | Registration) => inTurn(async () => {
      try {
        if (!await crypt.available()) return NOT_ENCRYPTED;
        const data = await crypt.encrypt(JSON.stringify(value));
        await mkdir(dataDir, {recursive: true});
        await writeFile(draft, data, {mode: 0o600, flush: true});
        await replace(draft, file);
        return null;
      } catch {
        return NOT_SAVED;
      }
    }),
    remove: () => inTurn(async () => {
      const results = await Promise.allSettled([file, draft].map(item => rm(item, {force: true, maxRetries: 5, retryDelay: 100})));
      return results.every(result => result.status === 'fulfilled');
    }),
  };
}

// Windows 上刚写好的文件可能正被杀毒软件看着，等一下再试
async function replace(from: string, to: string): Promise<void> {
  for (const wait of [50, 200, 500]) {
    try {
      return await rename(from, to);
    } catch {
      await sleep(wait);
    }
  }
  await rename(from, to);
}
