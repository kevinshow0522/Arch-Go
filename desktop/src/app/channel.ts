// 窗口和主进程之间只有这一条通道，能叫的就两张名单：项目服务的用户方法，和本机方法
import {ApiError} from '../core/errors.ts';
import type {Json} from '../core/errors.ts';
import type {Host, LocalMethod} from './host.ts';
import type {Log} from './log.ts';
import {LoginError} from './openai-auth.ts';

const MERGE_MS = 200;

export type Reply<T> = {ok: true; value: T} | {ok: false; error: {code: string; message: string; details: Json}};
export type Change = {project_id: string | null; what: '项目' | '资料' | '登录'};
// 界面里的 window.ki
export type Ki = {
  call(method: string, input: Json): Promise<Reply<Json>>; // 项目服务的用户方法
  local(method: LocalMethod, input: Json): Promise<Reply<Json>>; // 本机方法，名单固定
  onChange(listen: (event: Change) => void): () => void;
  pathOf(file: File): string; // 拖进来的文件，换成编号交给 previewImport。在本机的位置不给界面
};

// 窗口能用的项目服务方法，和做成以后是哪里变了（只是读的写 null）。新加的方法不写进来，窗口就用不了。
// 特意不给的：openRunToken 的回答里有 GPT 凭证；registerMaterial 和 setMaterialPages 由导入和读取来做；
// startAlone、ensureLibrary、saveSetup、readSetup、saveComputed 由本机方法来叫，listAllProjects 只有主进程用得到
const CALLS = new Map<unknown, Change['what'] | null>(Object.entries({
  listModules: null, listProjects: null, getProject: null, listPeople: null, listMaterials: null, readResult: null, getProgress: null,
  getConfirmation: null, listConfirmations: null, getMainline: null,
  listQuestions: null, getStepHistory: null, getAuthorization: null, listActivity: null,
  createProject: '项目', setMember: '项目', setMaterialHidden: '资料',
  authorizeWork: '项目', startRun: '项目', renewRun: '项目', stopRun: '项目', releaseTask: '项目',
  answerQuestion: '项目', saveUserResult: '项目', dropStep: '项目', acknowledgeChanges: '项目',
  listAlone: null, readComputed: null, renameAlone: '项目',
  startReview: '项目', requestConfirmation: '项目', confirm: '项目', returnConfirmation: '项目', withdrawConfirmation: '项目',
}));

// 短时间里同样的变化合成一次告诉窗口：导入几百份时，每份都会变一两次
export function gatherChanges(tell: (change: Change) => void) {
  const waiting = new Map<string, Change>();
  let timer: NodeJS.Timeout | undefined;

  function send(): void {
    timer = undefined;
    if (!waiting.size) return;
    const changes = [...waiting.values()];
    waiting.clear();
    timer = setTimeout(send, MERGE_MS).unref();
    changes.forEach(tell);
  }

  return {
    add(change: Change): void {
      waiting.set(`${change.what} ${change.project_id}`, change);
      if (!timer) send();
    },
    stop(): void {
      clearTimeout(timer);
      timer = undefined;
      waiting.clear();
    },
  };
}

const refused = () => new ApiError('forbidden', '窗口里不能做这个操作。');

const projectIn = (value: any): string | null => typeof value?.project_id === 'string' ? value.project_id : null;

// host：应用没有打开成功时，它会报出原因，问什么都是这个回答
export function openChannel({host, changed, log}: {host: () => Host; changed: (change: Change) => void; log: Log}) {
  let closed = false;

  async function call(method: unknown, input: unknown): Promise<Json> {
    const what = CALLS.get(method);
    if (what === undefined) throw refused();
    const value = await host().client().call(method as string, input as Json);
    if (what) changed({project_id: projectIn(input) ?? projectIn(value), what});
    return value;
  }

  // 意外错误的原文可能带本机路径或内容，只说没完成
  function explain(method: unknown, error: unknown): Extract<Reply<never>, {ok: false}>['error'] {
    if (error instanceof ApiError || error instanceof LoginError) {
      const {code, message, details} = error;
      return {code, message, details};
    }
    log.error(`${method} 出了意外的错`, error);
    return {code: 'invalid', message: '操作没有完成，请再试一次。', details: null};
  }

  return {
    async answer(fromMainWindow: boolean, kind: unknown, method: unknown, input: unknown): Promise<Reply<Json>> {
      try {
        if (!fromMainWindow) throw refused();
        if (closed) throw new ApiError('blocked', '应用正在关闭。');
        if (kind === 'call') return {ok: true, value: await call(method, input)};
        if (kind === 'local' && host().has(method)) return {ok: true, value: await host().local(method, input)};
        throw refused();
      } catch (error) {
        return {ok: false, error: explain(method, error)};
      }
    },
    close(): void {
      closed = true;
    },
  };
}
