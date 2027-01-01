// 看资料用的本机方法：读到哪了、搜索、按页看、看页面图、打开原文。给窗口的回答里没有哈希和本机位置
import path from 'node:path';
import {z} from 'zod';
import {ApiError} from '../core/errors.ts';
import type {Reader} from '../local/reader-process.ts';
import type {Workspace} from '../local/workspace.ts';
import {method, project, text} from './local-method.ts';
import type {Desk, Desktop} from './local-method.ts';

const MAX_SIDE = 2048; // 页面图长边的像素
const MAX_TEXT = 200_000; // 一次最多给窗口多少字：一张大工作表是一页，可能有几百万字

// 用本机程序打开的只有资料常见的格式。别的可能是程序，打开就会运行，只在文件夹里指给人看
const OPENABLE = new Set(['.pdf', '.doc', '.docx', '.docm', '.xls', '.xlsx', '.xlsm', '.ppt', '.pptx', '.pptm', '.ppsx', '.txt', '.md', '.csv',
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff', '.heic', '.psd', '.ai', '.dwg', '.dxf', '.dwf', '.skp', '.3dm', '.rvt',
  '.rfa', '.ifc', '.mp4', '.mov']);

type File = {material_id: string; version: number; name: string; sha256: string; rel_path: string};

const onePage = {...project, material_id: text, version: z.int().positive()};
const plainly = ({material_id, version, name}: File) => ({material_id, version, name});
const noStop = (message: string) => message.replace(/。$/, '');

export function viewMethods({current, workspace, reader, desktop}:
  {current: () => Desk; workspace: Workspace; reader: Reader; desktop: Desktop}) {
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

  return {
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
  };
}
