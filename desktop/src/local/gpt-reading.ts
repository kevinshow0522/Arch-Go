// GPT 的三个读取工具：项目服务决定能不能读、读哪一版，内容从本机取。给 GPT 的只有名字、第几版、第几页和内容
import {ApiError} from '../core/errors.ts';
import type {ReadOutcome} from '../core/methods/reading.ts';
import type {Client, Connection} from '../core/service.ts';
import type {FileState, Library} from './library.ts';
import type {Reader} from './reader-process.ts';
import type {Workspace} from './workspace.ts';

const MAX_TEXT = 20_000; // read_pages 一次合计最多给多少字
const MAX_SIDE = 2048; // 页面图像长边的像素

type Allowed = {material_id: string; name: string; version: number}; // 项目服务准许读的一份
type File = Allowed & {sha256: string; rel_path: string};
type NotSearched = Allowed & {reason: string};
type GivenPage = {page: number; label: string; text: string; note: string | null};
type ReadPages = Extract<ReadOutcome, {tool: 'read_pages'}>;

const LOOK = '请用 view_page 看页面图像';
const NO_TEXT = '这一页没有取到文字';
const NOT_YET = '应用还没有读完，请过一会儿再试';
const hasPicture = (state: FileState) => state.unit === '页'; // PDF 和图片才有页面图像
const noStop = (text: string) => text.replace(/。$/, '');

// 准许读，但内容没取到。why 写进步骤经过给人看，advice 是另外告诉 GPT 的
class NotGiven extends ApiError {
  readonly why: string;
  constructor(why: string, advice: string, {name, version}: Allowed) {
    super('blocked', `${why}，没有读。${advice}`, {name, version});
    this.why = why;
  }
}

function whyFailed(error: unknown): string {
  if (error instanceof NotGiven) return error.why;
  return error instanceof ApiError ? noStop(error.message) : '这次没有读成';
}

// 意外错误的原文可能带本机路径，只说没读成
async function plain<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw error instanceof ApiError ? error : new ApiError('invalid', '这次没有读成，请再试一次。');
  }
}

// 从第 begin 个字起，最多 room 个字，不从 😀 这样的字中间切开
const isLow = (text: string, at: number) => at > 0 && at < text.length && text.charCodeAt(at) >= 0xdc00 && text.charCodeAt(at) <= 0xdfff;
function part(text: string, start: number, room: number): {begin: number; end: number} {
  const begin = isLow(text, start) ? start - 1 : start;
  const end = Math.min(begin + room, text.length);
  return {begin, end: isLow(text, end) ? end - 1 : end};
}

// 给了文字的页才算读到；没有文字的写明没读到。连着的、一样的合成一条
function outcomesOf(wanted: ReadPages, pages: {page: number; empty: boolean}[]): ReadPages[] {
  const outcomes: ReadPages[] = [];
  for (const {page, empty} of pages) {
    const failure = empty ? NO_TEXT : null;
    const last = outcomes.at(-1);
    if (last?.failure === failure) last.to = page;
    else outcomes.push({...wanted, from: page, to: page, failure});
  }
  return outcomes;
}

export function gptReading({gpt, user, projectId, library, workspace, reader}:
  {gpt: Connection; user: Client; projectId: string; library: Library; workspace: Workspace; reader: Reader}) {
  // 准许读的那几版在本机是哪份文件。只照项目服务的回答找，不多找
  async function filesOf(allowed: Allowed[]): Promise<File[]> {
    const materials = await user.call('listMaterials', {project_id: projectId}) as any[];
    return allowed.map(({material_id, name, version}) => {
      const found = materials.find(item => item.material_id === material_id)?.versions.find((item: any) => item.version === version);
      if (!found) throw new ApiError('blocked', '在本机没有找到这份资料的这一版。', {name, version});
      return {material_id, name, version, sha256: found.sha256, rel_path: found.rel_path};
    });
  }

  const CHANGED = '项目文件夹里的这份文件被改过，和登记的不一样';
  const AGAIN = '请告诉用户重新导入它。';

  // 项目文件夹里的原文，先核对内容和登记的一样
  async function original(file: File): Promise<string> {
    const {state, path} = await workspace.locate(projectId, file.rel_path, file.sha256).catch(error => {
      throw error instanceof ApiError ? new ApiError('blocked', error.message, {name: file.name, version: file.version}) : error;
    });
    if (path !== null) return path;
    throw new NotGiven(state === '找不到' ? '项目文件夹里找不到这份文件' : CHANGED, AGAIN, file);
  }

  // 没有读出来、等一等也没有用的原因；只是还没轮到的是 null
  function whyUnread(file: File): string | null {
    const state = library.about(projectId, file.sha256);
    if (state) return state.unit === null ? state.reason : null;
    const {stopped} = library.status();
    return stopped === null ? null : `应用读资料的程序停下了：${noStop(stopped)}`;
  }

  function whyNotSearched(file: File): string {
    const state = library.about(projectId, file.sha256);
    const reason = state ? state.reason ?? '搜不到文字' : whyUnread(file) ?? NOT_YET;
    return state?.state === '扫描件' && hasPicture(state) ? `${reason}，${LOOK}` : reason;
  }

  // 项目服务只知道页数还没登记，叫 GPT 过一会儿再看。等也没有用的，换成真的原因
  async function allow<T extends Allowed>(method: string, input: {material_id: string}): Promise<T> {
    try {
      return await gpt.call(method, input) as T;
    } catch (error) {
      const {state, name, version, other_versions} = (error instanceof ApiError && error.code === 'blocked' ? error.details ?? {} : {}) as any;
      if (state !== null) throw error;
      const [file] = await filesOf([{material_id: input.material_id, name, version}]);
      const why = whyUnread(file!);
      if (why === null) throw error;
      const others = other_versions.length ? `第 ${other_versions.join('、')} 版能看，要看请写明读第几版。` : '';
      throw new ApiError('blocked', `这份资料第 ${version} 版没有读出来：${why}。请告诉用户。${others}`, {name, version});
    }
  }

  // 内容取到了，登记“读了”再给 GPT：登记时项目服务会再查一次能不能读，查不过就不给。
  // 没取到的，登记“没读到”和原因。given 说实际给了什么，不写就是想读的都给了
  async function deliver<T>(wanted: ReadOutcome, take: () => Promise<T>, given: (content: T) => ReadOutcome[] = () => [wanted]): Promise<T> {
    let content: T;
    try {
      content = await take();
    } catch (error) {
      await gpt.recordRead({...wanted, failure: whyFailed(error)}).catch(() => {}); // 这一轮刚好停下，就记不上了，照样说没取到的原因
      throw error;
    }
    await gpt.recordRead(...given(content));
    return content;
  }

  async function takePages(allowed: Allowed, from: number, to: number, start: number) {
    const [file] = await filesOf([allowed]);
    await original(file!);
    const state = library.about(projectId, file!.sha256);
    const found = library.pages(file!.sha256, from, to);
    if (!state || !found.length) throw new ApiError('blocked', `${whyUnread(file!) ?? NOT_YET}。`, {name: file!.name, version: file!.version});

    const pages: GivenPage[] = [];
    const given: {page: number; empty: boolean}[] = [];
    let room = MAX_TEXT;
    let cut = false;
    let next: string | null = null;
    for (const {n, label, text, scanned} of found) {
      const skip = n === from ? start - 1 : 0;
      if (skip > 0 && skip >= text.length) throw new ApiError('invalid', `这一页只有 ${text.length} 字，没有第 ${start} 字。`);
      if (text.length - skip > room && pages.length) {
        cut = true;
        next = `一次最多给 2 万字，接着读请把 from 写成 ${n}`;
        break;
      }
      // 只有给的第一页自己就超过时才切开
      const {begin, end} = part(text, skip, room);
      cut = end < text.length;
      const where = `这一页一共 ${text.length} 字，这里是第 ${begin + 1}–${end} 字${cut ? `，接着读请把 from 写成 ${n}、start 写成 ${end + 1}` : ''}`;
      // 扫描的页上可能有零星几个字，例如页码，也不算取到了；空的工作表不用看图像，也不用问
      const empty = scanned || text.trim() === '';
      const noText = scanned ? `${NO_TEXT}，${hasPicture(state) ? LOOK : '也没有页面图像，请问用户'}` : NO_TEXT;
      pages.push({page: n, label, text: text.slice(begin, end), note: cut || begin > 0 ? where : empty ? noText : null});
      given.push({page: n, empty});
      room -= end - begin;
      if (cut) break;
    }
    const notes = [state.reason, next].filter(note => note !== null);
    return {answer: {name: allowed.name, version: allowed.version, pages, cut, note: notes.length ? notes.join('；') : null}, given};
  }

  return {
    search_materials: (input: {query: string; material_ids?: string[]}) => plain(async () => {
      const {scope} = await gpt.call('gpt.search_materials', input) as {scope: Allowed[]};
      const ids = [...new Set(scope.map(item => item.material_id))]; // 写明搜了哪几份，中间隐藏了一份就登记不上
      return deliver({tool: 'search_materials', query: input.query, ...ids.length ? {material_ids: ids} : {}, failure: null}, async () => {
        const files = await filesOf(scope);
        const {hits, more, moreIn, unread} = library.search(input.query, files.map(file => file.sha256));
        const plainly = ({material_id, name, version}: File): Allowed => ({material_id, name, version});
        const partly = (file: File): NotSearched[] => {
          const reason = library.about(projectId, file.sha256)?.reason ?? null;
          return reason === null ? [] : [{...plainly(file), reason}];
        };
        return {
          // 几份资料的内容可能一样，每份都列
          results: hits.flatMap(({sha256, page, label, snippet}) => files.filter(file => file.sha256 === sha256)
            .map(file => ({...plainly(file), page, label, snippet}))),
          more, // 还有没列出来的。more_in 是哪几份没列全，可以用 material_ids 点名再搜
          more_in: files.filter(file => moreIn.includes(file.sha256)).map(plainly),
          not_searched: files.filter(file => unread.includes(file.sha256)).map((file): NotSearched => ({...plainly(file), reason: whyNotSearched(file)})),
          partly_searched: files.filter(file => !unread.includes(file.sha256)).flatMap(partly),
        };
      });
    }),

    // start 是从 from 那一页的第几个字读起
    read_pages: (input: {material_id: string; version?: number; from: number; to: number; start?: number}) => plain(async () => {
      const {from, to, start = 1, ...allowed} = await allow<Allowed & {from: number; to: number; start?: number}>('gpt.read_pages', input);
      const {material_id, version} = allowed;
      const wanted: ReadPages = {tool: 'read_pages', material_id, version, from, to, failure: null};
      const {answer} = await deliver(wanted, () => takePages(allowed, from, to, start), ({given}) => outcomesOf(wanted, given));
      return answer;
    }),

    view_page: (input: {material_id: string; version?: number; page: number}) => plain(async () => {
      const {page, material_id, name, version} = await allow<Allowed & {page: number}>('gpt.view_page', input);
      return deliver({tool: 'view_page', material_id, version, page, failure: null}, async () => {
        const [file] = await filesOf([{material_id, name, version}]);
        const source = await original(file!);
        const {png} = await reader.render(source, library.nameFor(file!.sha256, name), page, MAX_SIDE);
        // 出图要排队，中间文件可能被换掉了
        if (await original(file!) !== source) throw new NotGiven(CHANGED, AGAIN, file!);
        return {name, version, page, png};
      });
    }),
  };
}
