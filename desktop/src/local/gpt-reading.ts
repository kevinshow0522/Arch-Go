// GPT 的三个读取工具：项目服务决定能不能读、读哪一版，内容从本机取。给 GPT 的只有名字、第几版、第几页和内容
import {ApiError} from '../core/errors.ts';
import type {Client} from '../core/service.ts';
import type {FileState, Library} from './library.ts';
import type {Reader} from './reader-process.ts';
import type {Workspace} from './workspace.ts';

const MAX_TEXT = 20_000; // read_pages 一次合计最多给多少字
const MAX_SIDE = 2048; // 页面图像长边的像素

type Allowed = {material_id: string; name: string; version: number}; // 项目服务准许读的一份
type File = Allowed & {sha256: string; rel_path: string};
type NotSearched = {name: string; version: number; reason: string};

const LOOK = '请用 view_page 看页面图像';
const NOT_YET = '应用还没有读完，请过一会儿再试';
const hasPicture = (state: FileState) => state.unit === '页'; // PDF 和图片才有页面图像

// 意外错误的原文可能带本机路径，只说没读成
async function plain<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw error instanceof ApiError ? error : new ApiError('invalid', '这次没有读成，请再试一次。');
  }
}

function whyNotSearched(state: FileState | null): string {
  if (!state) return NOT_YET;
  const reason = state.reason ?? '搜不到文字';
  return state.state === '扫描件' && hasPicture(state) ? `${reason}，${LOOK}` : reason;
}

export function gptReading({gpt, user, projectId, library, workspace, reader}:
  {gpt: Client; user: Client; projectId: string; library: Library; workspace: Workspace; reader: Reader}) {
  // 准许读的那几版在本机是哪份文件。只照项目服务的回答找，不多找
  async function filesOf(allowed: Allowed[]): Promise<File[]> {
    const materials = await user.call('listMaterials', {project_id: projectId}) as any[];
    return allowed.map(({material_id, name, version}) => {
      const found = materials.find(item => item.material_id === material_id)?.versions.find((item: any) => item.version === version);
      if (!found) throw new ApiError('blocked', '在本机没有找到这份资料的这一版。', {name, version});
      return {material_id, name, version, sha256: found.sha256, rel_path: found.rel_path};
    });
  }

  // 项目文件夹里的原文，先核对内容和登记的一样
  async function original({name, version, rel_path, sha256}: File): Promise<string> {
    const refused = (message: string) => new ApiError('blocked', message, {name, version});
    const {state, path} = await workspace.locate(projectId, rel_path, sha256).catch(error => {
      throw error instanceof ApiError ? refused(error.message) : error;
    });
    if (path !== null) return path;
    throw refused(state === '找不到' ? '项目文件夹里找不到这份文件，没有读。请告诉用户重新导入它。'
      : '项目文件夹里的这份文件和登记的不一样，可能被改过，没有读。请告诉用户重新导入它。');
  }

  return {
    search_materials: (input: {query: string; material_ids?: string[]}) => plain(async () => {
      const {scope} = await gpt.call('gpt.search_materials', input) as {scope: Allowed[]};
      const files = await filesOf(scope);
      const {hits, more, unread} = library.search(input.query, files.map(file => file.sha256));
      const why = (from: File[], reason: (state: FileState | null) => string | null): NotSearched[] => from.flatMap(({name, version, sha256}) => {
        const text = reason(library.about(sha256));
        return text === null ? [] : [{name, version, reason: text}];
      });
      return {
        // 几份资料的内容可能一样，每份都列
        results: hits.flatMap(({sha256, page, label, snippet}) => files.filter(file => file.sha256 === sha256)
          .map(({material_id, name, version}) => ({material_id, name, version, page, label, snippet}))),
        more,
        not_searched: why(files.filter(file => unread.includes(file.sha256)), whyNotSearched),
        partly_searched: why(files.filter(file => !unread.includes(file.sha256)), state => state?.reason ?? null),
      };
    }),

    read_pages: (input: {material_id: string; version?: number; from: number; to: number}) => plain(async () => {
      const {from, to, ...allowed} = await gpt.call('gpt.read_pages', input) as Allowed & {from: number; to: number};
      const {name, version} = allowed;
      const [file] = await filesOf([allowed]);
      await original(file!);
      const state = library.about(file!.sha256);
      const found = library.pages(file!.sha256, from, to);
      if (!state || !found.length) throw new ApiError('blocked', `${NOT_YET}。`, {name, version});

      const pages: {page: number; label: string; text: string; note: string | null}[] = [];
      let room = MAX_TEXT;
      let next: number | null = null; // 装不下的第一页
      for (const {n, label, text, scanned} of found) {
        if (text.length > room && pages.length) {
          next = n;
          break;
        }
        // 只有第一页自己就超过时才切开
        const given = text.length > room ? text.slice(0, room).replace(/[\ud800-\udbff]$/, '') : text;
        const note = given !== text ? `这一页一共 ${text.length} 字，只给了前面 ${given.length} 字，后面的请用 search_materials 搜`
          : scanned ? `这一页没有取到文字，${hasPicture(state) ? LOOK : '也没有页面图像，请问用户'}` : null;
        pages.push({page: n, label, text: given, note});
        room -= given.length;
      }
      const cut = next !== null || pages[0]!.text !== found[0]!.text;
      const notes = [state.reason, next === null ? null : `一次最多给 2 万字，请从第 ${next} 页接着读`].filter(note => note !== null);
      return {name, version, pages, cut, note: notes.length ? notes.join('；') : null};
    }),

    view_page: (input: {material_id: string; version?: number; page: number}) => plain(async () => {
      const {page, ...allowed} = await gpt.call('gpt.view_page', input) as Allowed & {page: number};
      const [file] = await filesOf([allowed]);
      const {png} = await reader.render(await original(file!), allowed.name, page, MAX_SIDE);
      return {name: allowed.name, version: allowed.version, page, png};
    }),
  };
}
