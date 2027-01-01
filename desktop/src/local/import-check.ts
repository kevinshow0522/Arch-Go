// 导入以前的核对：找出选中的文件，和项目里的比，看每份是新的、新版、已有还是同名
import fs from 'node:fs/promises';
import path from 'node:path';
import {ApiError} from '../core/errors.ts';
import {sameName} from '../core/names.ts';
import type {Client} from '../core/service.ts';
import type {Library} from './library.ts';
import {hashFile, isLeftover} from './workspace.ts';
import type {Workspace} from './workspace.ts';

const MANY = 2000; // 一次选中超过这么多，先停下问
const MAX_NAME = 240; // 文件名最长多少字节。再长，有的磁盘存不下

// from 是文件所在文件夹的名字，不是完整位置；existing_from 是项目里那份当时所在文件夹的名字，不知道就是 null
// other_name 是选“另一份”时的名字
// repair 是“已有”的再导入一次会做什么，例如把丢了的那份补回来；不用再导入的是 null
// modified 是文件最后改的时间，和 size 一起用来认出核对以后又改过的
export type Preview = {path: string; name: string; from: string; size: number; modified: number;
  kind: '新的' | '新版' | '已有' | '同名'; existing: string | null; existing_from: string | null; other_name: string; repair: string | null};
export type Skipped = {name: string; reason: string};

export type Picked = {path: string; name: string; folder: string; size: number; modified: number; sha256?: string};
// 用来比的：项目里每份资料的最新版。核对时还包括这一批里排在前面的，它们有 path，还没有登记
// key 是比名字用的写法，先算好，几千份两两比也不慢
export type Known = {name: string; key: string; folder: string | null; size: number; sha256?: string; path?: string;
  registered?: {material_id: string; version: number; rel_path: string; versions: {version: number; sha256: string}[]}};

const HIDDEN = ['thumbs.db', 'desktop.ini', '$recycle.bin', 'system volume information'];

function whySkip(name: string, isFolder: boolean): string | null {
  const lower = name.toLowerCase();
  if (name.startsWith('~$')) return 'Office 打开文件时留下的临时文件';
  if (name.startsWith('.') || HIDDEN.includes(lower)) return isFolder ? '隐藏的文件夹' : '隐藏文件';
  if (isLeftover(name)) return '上次没有导完留下的临时文件';
  const ext = path.extname(lower);
  if (['.dwl', '.dwl2'].includes(ext)) return 'AutoCAD 打开图纸时留下的临时文件';
  return ['.lnk', '.url'].includes(ext) ? '快捷方式' : null;
}

// 选中的文件，加上选中的文件夹里往下所有的文件。isOutput 的文件夹不往里找，除非选的就是它
export async function findFiles(paths: string[], many: boolean, isOutput = (_folder: string) => false): Promise<{files: Picked[]; skipped: Skipped[]}> {
  const files: Picked[] = [];
  const skipped: Skipped[] = [];
  const seen = new Set<string>();

  async function visit(file: string, chosen: boolean): Promise<void> {
    if (seen.has(file)) return;
    seen.add(file);
    const name = path.basename(file);
    const skip = (reason: string) => { skipped.push({name, reason}); };
    try {
      const stat = await fs.lstat(file);
      const why = stat.isSymbolicLink() ? '快捷方式' : whySkip(name, stat.isDirectory());
      if (why) skip(why);
      else if (stat.isDirectory() && !chosen && isOutput(file)) skip('项目自己的文件夹，不是资料');
      else if (stat.isDirectory()) for (const child of (await fs.readdir(file)).sort()) await visit(path.join(file, child), false);
      else if (stat.isFile()) files.push({path: file, name, folder: path.dirname(file), size: stat.size, modified: stat.mtimeMs});
      else skip('不是普通文件');
    } catch (error) {
      if (error instanceof ApiError) throw error;
      skip((error as NodeJS.ErrnoException).code === 'ENOENT' ? '找不到这个文件' : '打不开');
    }
    if (!many && files.length + skipped.length > MANY) {
      throw new ApiError('blocked', `选中的文件超过 ${MANY} 个。确定要一次导入这么多吗？`);
    }
  }

  for (const file of paths) await visit(path.resolve(file), true);
  return {files, skipped};
}

const folderName = (folder: string) => path.basename(folder) || '磁盘根目录';
const sameFolder = (a: string | null, b: string) => a !== null && sameName(a) === sameName(b);

// 另存一份时的名字：说明（合同）.docx、说明（合同 2）.docx……
// 太长就先缩短文件夹的名字，再省掉原名中间的字：同一批文件的长名字，往往最后几个字才不一样
// cut 是省掉了字：不同的名字省掉以后可能一样，不能拿来认是不是同一份
function otherName({name, folder}: Picked, n: number): {name: string; cut: boolean} {
  const {name: stem, ext} = path.parse(name);
  const from = [...folderName(folder)].slice(0, 30);
  const head = [...stem];
  const tail = head.splice(-12);
  let gap = '';
  for (;;) {
    const other = `${head.join('')}${gap}${tail.join('')}（${from.join('')}${n === 1 ? '' : ` ${n}`}）${ext}`;
    if (Buffer.byteLength(other) <= MAX_NAME || (from.length <= 8 && !head.length)) return {name: other, cut: gap !== ''};
    if (from.length > 8) from.pop();
    else {
      head.pop();
      gap = '…';
    }
  }
}

export const named = (known: Known[], name: string, folder?: string) => {
  const key = sameName(name);
  return known.find(item => item.key === key && (folder === undefined || sameFolder(item.folder, folder)));
};

export function freeName(file: Picked, known: Known[]): string {
  for (let n = 1; ; n++) {
    const {name} = otherName(file, n);
    if (!named(known, name)) return name;
  }
}

// 同一个文件夹来的才算新版。以前从这个文件夹另存过一份的，对上的是那一份
export function match(file: Picked, known: Known[]): {kind: '新的' | '新版' | '同名'; existing: Known | null} {
  let own = named(known, file.name, file.folder);
  for (let n = 1; !own; n++) {
    const {name, cut} = otherName(file, n);
    if (cut || !named(known, name)) break;
    own = named(known, name, file.folder);
  }
  if (own) return {kind: '新版', existing: own};
  const other = named(known, file.name);
  return other ? {kind: '同名', existing: other} : {kind: '新的', existing: null};
}

const contentOf = async (item: {path?: string; sha256?: string}) => item.sha256 ??= (await hashFile(item.path!)).sha256;

// 内容一样的那份，先看同名的，和登记时一样。大小一样的才去比内容，几百份大文件也不用等
export async function sameContent(file: Picked, known: Known[]): Promise<Known | null> {
  const key = sameName(file.name);
  const sameSize = known.filter(item => item.size === file.size).sort((a, b) => Number(b.key === key) - Number(a.key === key));
  for (const item of sameSize) if (await contentOf(item) === await contentOf(file)) return item;
  return null;
}

export function openChecker({workspace, client, library}: {workspace: Workspace; client: Client; library: Library}) {
  async function registered(projectId: string): Promise<Known[]> {
    const materials = await client.call('listMaterials', {project_id: projectId}) as any[];
    return materials.map(({material_id, name, version, sha256, rel_path, versions}) => ({name, key: sameName(name), sha256, size: versions.at(-1).size,
      folder: library.origin(projectId, material_id), registered: {material_id, version, rel_path, versions}}));
  }

  const isIntact = async (projectId: string, {sha256, registered}: Known) =>
    (await workspace.locate(projectId, registered!.rel_path, sha256!)).state === '正常';

  async function repairOf(projectId: string, file: Picked, same: Known): Promise<string | null> {
    if (!same.registered) return null; // 和这一批里前面的一样
    return await isIntact(projectId, same) ? library.whyReread(same.sha256!, file.name) : '项目里的那份不见了或被改过，会补回来';
  }

  async function previewImport(projectId: string, paths: string[], {many = false} = {}): Promise<{files: Preview[]; skipped: Skipped[]}> {
    const known = await registered(projectId);
    const {files, skipped} = await findFiles(paths, many, folder => workspace.isOutput(projectId, folder));
    const previews: Preview[] = [];
    for (const file of files) {
      const same = await sameContent(file, known).catch(() => null); // 现在打不开的，导入时会说原因
      const {kind, existing} = same ? {kind: '已有' as const, existing: same} : match(file, known);
      const other_name = named(known, file.name) ? freeName(file, known) : file.name;
      const {name, folder, size, modified} = file;
      previews.push({path: file.path, name, from: folderName(folder), size, modified, kind, existing: existing?.name ?? null,
        existing_from: existing?.folder ? folderName(existing.folder) : null, other_name,
        repair: same ? await repairOf(projectId, file, same).catch(() => null) : null});
      // 后面的也要和这一份比。同名的先当成另存一份
      const next = {path: file.path, folder, size, sha256: file.sha256};
      if (kind === '新版') Object.assign(existing!, next, {registered: undefined}); // 登记的还是原来那版
      else if (kind !== '已有') known.push({...next, name: other_name, key: sameName(other_name)});
    }
    return {files: previews, skipped};
  }

  return {registered, isIntact, previewImport};
}
