// ChatGPT 登录：令牌加密存在这台电脑上，只在主进程里用。界面只看得到 state()
import {setTimeout as sleep} from 'node:timers/promises';
import {openStore} from './login-store.ts';
import type {Crypt} from './login-store.ts';
import {listModels, LoginError, newHostId, refresh, revoke, signIn} from './openai-auth.ts';
import type {Fetch, Model, Registration, Session} from './openai-auth.ts';

const RENEW_BEFORE_MS = 5 * 60_000;
const RETRY_MS = 60_000;
const CLOSE_MS = 5_000;

const NOT_REVOKED = '已经退出，这台电脑上的登录信息也删了，但没能通知 OpenAI。请到 ChatGPT 的设置里，把名叫 KI Arch 的应用断开。';
const NOT_DELETED = '这台电脑上的登录信息没能删掉。请重新打开应用，再退出一次。';
const NO_MODELS = '这个账号里没有能用的模型。';
const CLOSING = '应用正在关闭。';

export type AccountState = {status: '没登录' | '已登录' | '要重新登录' | '连不上'; models: Model[]; message: string | null};

export type {Crypt};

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
  closeMs?: number;
};

export type Account = {
  state(): Promise<AccountState>; // 知道什么就返回什么，不等网络
  login(): Promise<void>;
  cancel(): void;
  logout(): Promise<void>;
  session(): Promise<{accessToken: string; expiresAt: number}>; // 令牌不能交给界面
  close(): Promise<void>; // 关应用前等它：正在换的令牌要存好，不然下次就登录不上了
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
  let outdated = false; // 文件里还是上一次登录的
  let retry: NodeJS.Timeout | undefined;
  let saveAgain: NodeJS.Timeout | undefined;
  let closed = false;

  const view = (): AccountState => ({status, models, message: [problem, session && unsaved].filter(Boolean).join('') || null});
  let shown = JSON.stringify(view());

  function show(change: Partial<{status: AccountState['status']; models: Model[]; problem: string | null}> = {}): void {
    ({status, models, problem} = {status, models, problem, ...change});
    const next = JSON.stringify(view());
    if (next === shown) return;
    shown = next;
    if (!closed) options.onChange?.();
  }

  async function save(): Promise<void> {
    clearTimeout(saveAgain);
    unsaved = await store.write(session ?? registration, outdated);
    if (!unsaved) outdated = false;
    else if (session) saveAgain = later(retrySave);
  }

  async function retrySave(): Promise<void> {
    if (!session || !unsaved) return;
    await save();
    show();
  }

  function later(work: () => Promise<void>): NodeJS.Timeout | undefined {
    return closed ? undefined : setTimeout(work, options.retryMs ?? RETRY_MS).unref();
  }

  const loaded = (async () => {
    const {saved, problem: unreadable} = await store.read();
    if (!saved) return show({problem: unreadable});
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
    retry = later(checkModels);
  }

  async function renew(): Promise<Session> {
    if (closed && !renewing) throw new LoginError('cancelled', CLOSING); // 现在换来的可能存不下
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
    if (!session || closed) return;
    clearTimeout(retry);
    const own = loginCount;
    try {
      const found = await listModels(await usable(), {fetch, apiBase}).catch(async (error: LoginError) => {
        if (!rejected(error) || own !== loginCount) throw error;
        return listModels(await renew(), {fetch, apiBase}); // 没到期也可能被作废，换一个再试
      });
      if (own === loginCount) show({status: '已登录', models: found, problem: found.length ? null : NO_MODELS});
    } catch (error) {
      if (own !== loginCount || closed) return;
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
      outdated = true;
      askConsent = false;
      await save();
      show({status: '已登录', models: [], problem: null});
      void checkModels();
    } catch (error) {
      const {code} = error as LoginError;
      askConsent ||= code === 'no_plan';
      // 在 ChatGPT 设置里断开过，存着的编号可能就失效了，浏览器里只会报错、等不到结果。下次重新登记
      // 关应用时停下的不算
      if (!closed && saved.clientId && ['timeout', 'cancelled', 'invalid'].includes(code)) registration = {hostId: saved.hostId};
      if (!session && registration !== saved) await save();
      throw error;
    }
  }

  function cancel(): void {
    waiting?.cancel.abort();
  }

  async function settle(): Promise<void> {
    await waiting?.promise.catch(() => {});
    await loaded;
    await renewing?.catch(() => {});
    await retrySave();
    await store.idle();
  }

  return {
    async state() {
      await loaded;
      return view();
    },
    login() {
      if (!waiting) {
        const controller = new AbortController();
        if (closed) controller.abort();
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
      clearTimeout(saveAgain);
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
    async close() {
      closed = true;
      cancel();
      clearTimeout(retry);
      clearTimeout(saveAgain);
      const limit = new AbortController();
      await Promise.race([settle(), sleep(options.closeMs ?? CLOSE_MS, undefined, {signal: limit.signal})]);
      limit.abort();
    },
  };
}
