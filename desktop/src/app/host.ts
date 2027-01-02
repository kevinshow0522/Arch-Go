// 把项目服务、项目文件夹、文字库、读文件的程序和登录合在一起，给窗口用；关应用时按顺序关。
// 本机方法里，导入在 importing.ts，看资料在 viewing.ts，单独做一件事在 things.ts；第一次打开、设置、项目文件夹和登录在这里
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {z} from 'zod';
import {ApiError} from '../core/errors.ts';
import type {Json} from '../core/errors.ts';
import type {Client, Service} from '../core/service.ts';
import type {Calculator} from '../local/calculator.ts';
import {openImporter} from '../local/import.ts';
import {openLibrary} from '../local/library.ts';
import type {Library} from '../local/library.ts';
import type {Reader} from '../local/reader-process.ts';
import {openUnfinished} from '../local/unfinished.ts';
import {openWorkspace} from '../local/workspace.ts';
import {THINGS} from '../things/index.ts';
import type {Thing} from '../things/thing.ts';
import type {Change} from './channel.ts';
import {importMethods} from './importing.ts';
import {method, project, readInput, text} from './local-method.ts';
import type {Def, Desk, Desktop} from './local-method.ts';
import type {Log} from './log.ts';
import type {Account} from './login.ts';
import type {SettingsFile} from './settings.ts';
import {thingMethods} from './things.ts';
import {viewMethods} from './viewing.ts';

const WAIT_MS = 10_000; // 关应用时，正在做的最多等这么久

export type HostOptions = {dataDir: string; service: Service; settings: SettingsFile; account: Account; reader: Reader; calculator: Calculator;
  things?: Thing<any, any>[]; desktop: Desktop; log: Log; changed(change: Change): void; waitMs?: number};

const personName = z.string().trim().max(40, '名字太长，请写在 40 个字以内。');

export type LocalMethod = 'getSettings' | 'setUp' | 'saveSettings' | 'chooseFolder' | 'bindFolder' | 'folderState' | 'chooseFiles'
  | 'previewImport' | 'runImport' | 'unfinishedImports' | 'resumeImport' | 'readState' | 'searchPages' | 'readPages' | 'pageImage' | 'openOriginal'
  | 'listThings' | 'openThing' | 'setThing' | 'runThing' | 'stopThing' | 'readThing' | 'exportThing' | 'loginState' | 'login' | 'logout';

export type Host = {
  start(): void; // 上次已经写过名字、看过说明的，接着用
  client(): Client;
  has(name: unknown): name is LocalMethod;
  local(name: LocalMethod, input: unknown): Promise<Json>;
  dropped(id: unknown, file: unknown): void; // 拖进窗口的文件，和它在窗口里的编号
  // 第 3 步接上 GPT 以后，它读资料（read_pages、view_page）也要用这个包起来，关应用时才会等
  track<T>(work: Promise<T>): Promise<T>;
  close(): Promise<void>; // 先等正在做的，再一个一个关
};

export function openHost(options: HostOptions): Host {
  const {service, settings, account, reader, calculator, things = THINGS, desktop, log, changed, waitMs = WAIT_MS} = options;
  const workspace = openWorkspace(options.dataDir);
  let desk: Desk | null = null;

  function current(): Desk {
    if (!desk) throw new ApiError('blocked', '请先写下你的名字，看过说明，再开始使用。');
    return desk;
  }

  function enter(userId: string): void {
    const client = service.connect(service.issueUserCredential(userId));
    const library: Library = openLibrary({path: path.join(options.dataDir, 'text.db'), workspace, client, reader,
      onChange: project_id => changed({project_id, what: '资料'}),
      onStop() {
        log.note('读资料停下了');
        changed({project_id: null, what: '资料'});
      }});
    const note = (text: string) => log.note(text);
    const importer = openImporter({workspace, client, library, unfinished: openUnfinished(options.dataDir, note), note});
    desk = {userId, client, library, importer};
    void track(noteLeft('上次'));
    catchUp(desk);
  }

  // 接着读没读完的；导入到一半留下的半份清掉。剩下的要不要接着导，由用户说
  function catchUp({library, importer}: Desk): void {
    library.resume();
    void track(importer.tidyUp());
  }

  async function noteLeft(when: string): Promise<void> {
    const left = await desk?.importer.left();
    if (left) log.note(`${when}还有 ${left} 份没有导完`);
  }

  // 第一个用户就是第一次打开时写名字的人。设置丢了也要找回这个编号，不然他的项目就都看不到了
  const owner = () => service.listUsers().find(user => user.id === (desk?.userId ?? settings.read().user_id)) ?? service.listUsers()[0];

  // 上次看时不能用、或者这次打开后第一次看到能用的，再接着做没做完的：硬盘可能刚插上
  const usable = new Map<string, boolean>();
  async function folderState(project_id: string): Promise<{usable: boolean; reason: string | null}> {
    await current().client.call('getProject', {project_id}); // 不在这个项目里的，不告诉
    const reason = await workspace.check(project_id).then(() => null, (error: ApiError) => error.message);
    if (reason === null && !usable.get(project_id)) catchUp(current());
    usable.set(project_id, reason === null);
    return {usable: reason === null, reason};
  }

  const chosenFolders = new Set<string>(); // 只有用户在系统的窗口里选过的，才能当项目文件夹
  const importing = importMethods({current, workspace, desktop, changed});
  const methods: Record<LocalMethod, Def> = {
    getSettings: method({}, () => ({ready: desk !== null, name: owner()?.name ?? null}), {early: true}),

    setUp: method({name: personName, notice_seen: z.literal(true, '请先看过哪些内容会发给 OpenAI，再开始使用。')}, ({name}) => {
      if (desk) return null; // 连点了两下
      const known = owner();
      if (known && known.name !== name) service.renameUser(known.id, name);
      const user_id = known?.id ?? service.createUser(name);
      settings.write({user_id, notice_seen: true});
      enter(user_id);
      return null;
    }, {early: true}),

    saveSettings: method({name: personName}, ({name}) => {
      service.renameUser(current().userId, name);
      changed({project_id: null, what: '项目'});
      return null;
    }),

    chooseFolder: method({}, async () => {
      const folder = await desktop.chooseFolder();
      if (folder !== null) chosenFolders.add(folder);
      return {folder};
    }),

    bindFolder: method({...project, folder: text}, async ({project_id, folder}) => {
      if (!chosenFolders.has(folder)) throw new ApiError('invalid', '没有认出这个文件夹，请重新选一次。');
      await current().client.call('getProject', {project_id});
      await workspace.bind(project_id, folder);
      usable.delete(project_id);
      await folderState(project_id);
      changed({project_id, what: '资料'});
      return null;
    }),

    folderState: method(project, ({project_id}) => folderState(project_id)),

    ...importing.methods,
    ...viewMethods({current, workspace, reader, desktop}),
    ...thingMethods({dataDir: options.dataDir, current, workspace, calculator, things, desktop, changed}),

    loginState: method({}, () => account.state(), {early: true}),
    login: method({}, () => account.login().then(() => null), {early: true}),
    logout: method({}, () => account.logout().then(() => null), {early: true}),
  };

  const running = new Set<Promise<unknown>>();
  function track<T>(work: Promise<T>): Promise<T> {
    running.add(work);
    const done = () => { running.delete(work); };
    work.then(done, done);
    return work;
  }

  async function run(def: Def, input: unknown): Promise<Json> {
    if (!def.early) current();
    return await def.run(readInput(def, input)) as Json;
  }

  async function atMost(work: Promise<unknown>): Promise<void> {
    const limit = new AbortController();
    await Promise.race([work, sleep(waitMs, undefined, {signal: limit.signal})]).finally(() => limit.abort());
  }

  return {
    start() {
      const {user_id, notice_seen} = settings.read();
      if (notice_seen && service.listUsers().some(user => user.id === user_id)) enter(user_id!);
    },
    client: () => current().client,
    has: (name): name is LocalMethod => typeof name === 'string' && Object.hasOwn(methods, name),
    local(name, input) {
      const def = methods[name];
      return def.holds ? track(run(def, input)) : run(def, input);
    },
    dropped: importing.dropped,
    track,
    // 哪一步出错、太久，都接着关下一个
    async close() {
      const steps: [string, () => unknown][] = [
        ['停下导入', () => desk?.importer.stop()], // 做完手上那份就停，没做的下次问用户
        ['停下计算', () => atMost(calculator.close())], // 算到一半的不存，下次再算
        ['等正在做的', () => atMost(Promise.allSettled(running))],
        ['记下没导完的', () => noteLeft('关应用时')],
        ['关文字库', () => atMost(desk?.library.close() ?? Promise.resolve())],
        ['关读文件的程序', () => atMost(reader.close())],
        ['关项目服务', () => service.close()],
        ['关登录', () => atMost(account.close())],
      ];
      for (const [what, step] of steps) {
        try {
          await step();
        } catch (error) {
          log.error(`${what}时出错`, error);
        }
      }
    },
  };
}
