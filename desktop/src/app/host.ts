// 本机方法：把项目服务、项目文件夹、文字库、读文件的程序和登录合在一起，给窗口用。
// 要 Electron 做的事由 desktop 传进来，所以不开窗口也能测。给窗口的回答里没有哈希和本机位置
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {z} from 'zod';
import {ApiError} from '../core/errors.ts';
import type {Json} from '../core/errors.ts';
import type {Client, Service} from '../core/service.ts';
import {openImporter} from '../local/import.ts';
import type {Preview} from '../local/import.ts';
import {openLibrary} from '../local/library.ts';
import type {Library} from '../local/library.ts';
import type {Reader} from '../local/reader-process.ts';
import {openWorkspace} from '../local/workspace.ts';
import type {Change} from './channel.ts';
import type {Log} from './log.ts';
import type {Account} from './login.ts';
import type {SettingsFile} from './settings.ts';

const WAIT_MS = 10_000; // 关应用时，正在做的最多等这么久
const MAX_SIDE = 2048; // 页面图长边的像素
const MAX_TEXT = 200_000; // 一次最多给窗口多少字：一张大工作表是一页，可能有几百万字

// 用本机程序打开的只有资料常见的格式。别的可能是程序，打开就会运行，只在文件夹里指给人看
const OPENABLE = new Set(['.pdf', '.doc', '.docx', '.docm', '.xls', '.xlsx', '.xlsm', '.ppt', '.pptx', '.pptm', '.ppsx', '.txt', '.md', '.csv',
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff', '.heic', '.psd', '.ai', '.dwg', '.dxf', '.dwf', '.skp', '.3dm', '.rvt',
  '.rfa', '.ifc', '.mp4', '.mov']);

export type Desktop = {
  chooseFolder(): Promise<string | null>;
  chooseFiles(what: '文件' | '文件夹'): Promise<string[]>;
  open(file: string): Promise<boolean>; // 用本机程序打开，返回打开了没有
  showInFolder(file: string): void;
};
export type HostOptions = {dataDir: string; service: Service; settings: SettingsFile; account: Account; reader: Reader; desktop: Desktop;
  log: Log; changed(change: Change): void; waitMs?: number};

// 用户写过名字、看过说明以后才有
type Desk = {userId: string; client: Client; library: Library; importer: ReturnType<typeof openImporter>};
type File = {material_id: string; version: number; name: string; sha256: string; rel_path: string};

const text = z.string().trim().min(1);
const project = {project_id: text};
const onePage = {...project, material_id: text, version: z.int().positive()};
const personName = z.string().trim().max(40, '名字太长，请写在 40 个字以内。');

type Def = {input: z.ZodType; early: boolean; holds: boolean; run(input: any): Promise<unknown> | unknown};
// early：还没写名字也能用。holds：做的时候开着用户的原文，关应用要等它
const method = <T extends z.ZodRawShape>(shape: T, run: (input: z.infer<z.ZodObject<T, z.core.$strict>>) => Promise<unknown> | unknown,
  {early = false, holds = false} = {}): Def => ({input: z.strictObject(shape), run, early, holds});

function readInput(def: Def, input: unknown): unknown {
  const parsed = def.input.safeParse(input);
  if (parsed.success) return parsed.data;
  const own = parsed.error.issues.find(issue => /^[\u4e00-\u9fff].*。$/.test(issue.message)); // 自己写的说明，不是默认的英文
  throw new ApiError('invalid', own?.message ?? '填写的内容不对，请检查后再试。',
    {fields: [...new Set(parsed.error.issues.map(issue => issue.path.join('.')))].filter(Boolean)});
}

const plainly = ({material_id, version, name}: File) => ({material_id, version, name});
const noStop = (message: string) => message.replace(/。$/, '');

export type LocalMethod = 'getSettings' | 'setUp' | 'saveSettings' | 'chooseFolder' | 'bindFolder' | 'folderState' | 'chooseFiles'
  | 'previewImport' | 'runImport' | 'readState' | 'searchPages' | 'readPages' | 'pageImage' | 'openOriginal' | 'loginState' | 'login' | 'logout';

export type Host = {
  start(): void; // 上次已经写过名字、看过说明的，接着用
  client(): Client;
  has(name: unknown): name is LocalMethod;
  local(name: LocalMethod, input: unknown): Promise<Json>;
  // 第 3 步接上 GPT 以后，它读资料（read_pages、view_page）也要用这个包起来，关应用时才会等
  track<T>(work: Promise<T>): Promise<T>;
  close(): Promise<void>; // 先等正在做的，再一个一个关
};

export function openHost(options: HostOptions): Host {
  const {service, settings, account, reader, desktop, log, changed, waitMs = WAIT_MS} = options;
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
    desk = {userId, client, library, importer: openImporter({workspace, client, library})};
    library.resume();
  }

  // 第一个用户就是第一次打开时写名字的人。设置丢了也要找回这个编号，不然他的项目就都看不到了
  const owner = () => service.listUsers().find(user => user.id === (desk?.userId ?? settings.read().user_id)) ?? service.listUsers()[0];

  async function filesIn(project_id: string): Promise<File[][]> {
    const materials = await current().client.call('listMaterials', {project_id}) as any[];
    return materials.map(({material_id, versions}) => versions.map(({version, name, sha256, rel_path}: File) =>
      ({material_id, version, name, sha256, rel_path})));
  }

  async function fileOf({project_id, material_id, version}: {project_id: string; material_id: string; version: number}): Promise<File> {
    const file = (await filesIn(project_id)).flat().find(item => item.material_id === material_id && item.version === version);
    if (!file) throw new ApiError('not_found', '这个项目里没有这份资料，或者没有这一版。');
    return file;
  }

  // 项目文件夹里的原文，核对过和登记的一样
  async function original(project_id: string, {rel_path, sha256}: File): Promise<string> {
    const found = await workspace.locate(project_id, rel_path, sha256);
    if (found.path !== null) return found.path;
    throw found.state === '找不到' ? new ApiError('not_found', '项目文件夹里找不到这份文件，请重新导入。')
      : new ApiError('changed', '项目文件夹里的这份文件被改过，和登记的不一样，请重新导入原来的那份。');
  }

  function whyNotSearched(project_id: string, {sha256}: File): string {
    const {library} = current();
    const state = library.about(project_id, sha256);
    if (state) return state.reason ?? '里面没有文字';
    const {stopped} = library.status();
    return stopped === null ? '还没有读完' : `读资料的程序停下了：${noStop(stopped)}`;
  }

  // 窗口里只有编号，本机的位置留在这里。选的文件一直留着；核对过的，同一个项目再核对一次就换成新的
  let lastId = 0;
  const chosen = new Map<string, string>();
  const previews = new Map<string, Map<string, {path: string; kind: Preview['kind']}>>();

  // 上次看时不能用、或者这次打开后第一次看到能用的，再去读一遍没读的：硬盘可能刚插上
  const usable = new Map<string, boolean>();
  async function folderState(project_id: string): Promise<{usable: boolean; reason: string | null}> {
    const {client, library} = current();
    await client.call('getProject', {project_id}); // 不在这个项目里的，不告诉
    const reason = await workspace.check(project_id).then(() => null, (error: ApiError) => error.message);
    if (reason === null && !usable.get(project_id)) library.resume();
    usable.set(project_id, reason === null);
    return {usable: reason === null, reason};
  }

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

    chooseFolder: method({}, async () => ({folder: await desktop.chooseFolder()})),

    bindFolder: method({...project, folder: text}, async ({project_id, folder}) => {
      await current().client.call('getProject', {project_id});
      await workspace.bind(project_id, folder);
      usable.delete(project_id);
      await folderState(project_id);
      changed({project_id, what: '资料'});
      return null;
    }),

    folderState: method(project, ({project_id}) => folderState(project_id)),

    chooseFiles: method({what: z.enum(['文件', '文件夹'])}, async ({what}) => ({
      files: (await desktop.chooseFiles(what)).map(file => {
        const id = `选中-${++lastId}`;
        chosen.set(id, file);
        return {id, name: path.basename(file) || '磁盘根目录'};
      }),
    })),

    // files 里是 chooseFiles 给的编号，或者拖进来的文件在本机的位置
    previewImport: method({...project, files: z.array(text).min(1), many: z.boolean().default(false)}, async ({project_id, files, many}) => {
      await workspace.check(project_id);
      const paths = files.map(file => chosen.get(file) ?? file);
      if (!paths.every(file => path.isAbsolute(file))) throw new ApiError('invalid', '没有认出选的文件，请重新选一次。');
      const found = await current().importer.previewImport(project_id, paths, {many});
      const places = new Map<string, {path: string; kind: Preview['kind']}>();
      const shown = found.files.map(({path: file, ...preview}) => {
        const id = `核对-${++lastId}`;
        places.set(id, {path: file, kind: preview.kind});
        return {id, ...preview};
      });
      previews.set(project_id, places);
      return {files: shown, skipped: found.skipped};
    }, {holds: true}),

    // 只能导入核对过的。as 只有“同名”的必须写；“已有”的照样能再导入，用来补回丢了的、按新的后缀再读
    runImport: method({...project, files: z.array(z.strictObject({id: text, as: z.enum(['新版', '另一份']).optional()})).min(1)},
      async ({project_id, files}) => {
        await workspace.check(project_id);
        const items = files.map(({id, as}) => {
          const file = previews.get(project_id)?.get(id);
          if (!file) throw new ApiError('changed', '这份核对表已经旧了，请重新选一次文件。');
          if (file.kind === '同名' && !as) throw new ApiError('invalid', '有同名的文件还没有选：是新版，还是另一份。', {id});
          return {path: file.path, as: as ?? '新版' as const};
        });
        const results = await current().importer.runImport(project_id, items);
        changed({project_id, what: '资料'});
        return results.map((result, i) => ({id: files[i]!.id, ...result}));
      }, {holds: true}),

    // 每一份的每一版读成什么样了，state 是 null 就是还没轮到。current 是正在读的那份的名字
    readState: method(project, async ({project_id}) => {
      const {library} = current();
      const files = (await filesIn(project_id)).flat().map(({material_id, version, sha256}) =>
        ({material_id, version, state: library.about(project_id, sha256)}));
      return {...library.status(), files};
    }),

    // 搜每份资料的最新一版
    searchPages: method({...project, query: z.string(), material_ids: z.array(text).optional()}, async ({project_id, query, material_ids}) => {
      const {library} = current();
      const files = (await filesIn(project_id)).map(versions => versions.at(-1)!)
        .filter(file => material_ids === undefined || material_ids.includes(file.material_id));
      const {hits, more, moreIn, unread} = library.search(query, files.map(file => file.sha256));
      const searched = files.filter(file => !unread.includes(file.sha256));
      return {
        hits: hits.flatMap(({sha256, ...hit}) => files.filter(file => file.sha256 === sha256).map(file => ({...plainly(file), ...hit}))),
        more,
        more_in: files.filter(file => moreIn.includes(file.sha256)).map(plainly),
        not_searched: files.filter(file => unread.includes(file.sha256)).map(file => ({...plainly(file), reason: whyNotSearched(project_id, file)})),
        partly_searched: searched.map(file => ({...plainly(file), reason: library.about(project_id, file.sha256)?.reason ?? null}))
          .filter(file => file.reason !== null),
      };
    }),

    // start 是从 from 那一页的第几个字给起。一次给不完的，按最后一页的 end 和 length 接着要
    readPages: method({...onePage, from: z.int().positive(), to: z.int().positive(), start: z.int().positive().default(1)},
      async ({from, to, start, ...wanted}) => {
        const {library} = current();
        const file = await fileOf(wanted);
        let room = MAX_TEXT;
        const pages = library.pages(file.sha256, from, to).flatMap(({text: whole, ...page}) => {
          if (!room) return [];
          const begin = page.n === from ? start - 1 : 0;
          const part = whole.slice(begin, begin + room);
          room -= part.length;
          return [{...page, text: part, start: begin + 1, end: begin + part.length, length: whole.length}];
        });
        return {...plainly(file), state: library.about(wanted.project_id, file.sha256), pages};
      }),

    pageImage: method({...onePage, page: z.int().positive()}, async ({page, ...wanted}) => {
      const file = await fileOf(wanted);
      const source = await original(wanted.project_id, file);
      const {png, width, height} = await reader.render(source, current().library.nameFor(file.sha256, file.name), page, MAX_SIDE);
      // 出图要排队，中间文件可能被换掉了
      if (await original(wanted.project_id, file) !== source) throw new ApiError('changed', '画的时候文件被换掉了，请再试一次。');
      return {image: `data:image/png;base64,${Buffer.from(png).toString('base64')}`, width, height};
    }, {holds: true}),

    // opened 是 false：这种文件不直接打开，已经在文件夹里指出来了
    openOriginal: method(onePage, async wanted => {
      const file = await original(wanted.project_id, await fileOf(wanted));
      if (!OPENABLE.has(path.extname(file).toLowerCase())) {
        desktop.showInFolder(file);
        return {opened: false};
      }
      if (!await desktop.open(file)) throw new ApiError('invalid', '没有打开。这台电脑上可能没有能打开它的程序。');
      return {opened: true};
    }, {holds: true}),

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
    track,
    // 哪一步出错、太久，都接着关下一个
    async close() {
      const steps: [string, () => unknown][] = [
        ['等正在做的', () => atMost(Promise.allSettled(running))],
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
