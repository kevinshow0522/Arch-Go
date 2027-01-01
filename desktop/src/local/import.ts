// 导入：先核对每份文件是新的、新版、已有还是同名，用户看过再复制、登记、排队去读
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {ApiError} from '../core/errors.ts';
import {sameName} from '../core/names.ts';
import type {Client} from '../core/service.ts';
import type {Item, Library} from './library.ts';
import type {Batch, Copy, Unfinished} from './unfinished.ts';
import {guard, hashFile, isLeftover} from './workspace.ts';
import type {Workspace} from './workspace.ts';

const MANY = 2000; // 一次选中超过这么多，先停下问
const MAX_NAME = 240; // 文件名最长多少字节。再长，有的磁盘存不下
const HAND_OVER_MS = 2000; // 导入时隔这么久交一批去读。一份一份交，每份都要重新查一遍资料列表，几千份就很慢

// from 是文件所在文件夹的名字，不是完整位置；existing_from 是项目里那份当时所在文件夹的名字，不知道就是 null
// other_name 是选“另一份”时的名字
// repair 是“已有”的再导入一次会做什么，例如把丢了的那份补回来；不用再导入的是 null
// modified 是文件最后改的时间，和 size 一起用来认出核对以后又改过的
export type Preview = {path: string; name: string; from: string; size: number; modified: number;
  kind: '新的' | '新版' | '已有' | '同名'; existing: string | null; existing_from: string | null; other_name: string; repair: string | null};
export type Skipped = {name: string; reason: string};
// 看过核对表以后定下来的。existing 是核对时看到的那份，“新版”只能是它的新版
export type ImportItem = Pick<Preview, 'path' | 'size' | 'modified' | 'existing'> & {as: '新的' | '新版' | '另一份'};
export type ImportResult = {name: string; result: '已导入' | '已有' | '没导入'; reason: string | null};

// 用户没选的，照核对时标的：只有标了“新版”的才当新版
export const decide = ({path, size, modified, existing, kind}: Preview, choice?: '新版' | '另一份'): ImportItem =>
  ({path, size, modified, existing, as: choice ?? (kind === '新版' ? '新版' : '新的')});

type Picked = {path: string; name: string; folder: string; size: number; modified: number; sha256?: string};
// 用来比的：项目里每份资料的最新版。核对时还包括这一批里排在前面的，它们有 path，还没有登记
// key 是比名字用的写法，先算好，几千份两两比也不慢
type Known = {name: string; key: string; folder: string | null; size: number; sha256?: string; path?: string;
  registered?: {material_id: string; version: number; rel_path: string}};

type ToRead = {item: Item; name: string}; // name 是选的那个文件的名字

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
async function findFiles(paths: string[], many: boolean, isOutput = (_folder: string) => false): Promise<{files: Picked[]; skipped: Skipped[]}> {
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

const named = (known: Known[], name: string, folder?: string) => {
  const key = sameName(name);
  return known.find(item => item.key === key && (folder === undefined || sameFolder(item.folder, folder)));
};

function freeName(file: Picked, known: Known[]): string {
  for (let n = 1; ; n++) {
    const {name} = otherName(file, n);
    if (!named(known, name)) return name;
  }
}

// 同一个文件夹来的才算新版。以前从这个文件夹另存过一份的，对上的是那一份
function match(file: Picked, known: Known[]): {kind: '新的' | '新版' | '同名'; existing: Known | null} {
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
async function sameContent(file: Picked, known: Known[]): Promise<Known | null> {
  const key = sameName(file.name);
  const sameSize = known.filter(item => item.size === file.size).sort((a, b) => Number(b.key === key) - Number(a.key === key));
  for (const item of sameSize) if (await contentOf(item) === await contentOf(file)) return item;
  return null;
}

export type Importer = ReturnType<typeof openImporter>;

// note 写进日志
export function openImporter({workspace, client, library, unfinished, note}:
  {workspace: Workspace; client: Client; library: Library; unfinished: Unfinished; note(text: string): void}) {
  async function registered(projectId: string): Promise<Known[]> {
    const materials = await client.call('listMaterials', {project_id: projectId}) as any[];
    return materials.map(({material_id, name, version, sha256, rel_path, versions}) => ({name, key: sameName(name), sha256, size: versions.at(-1).size,
      folder: library.origin(projectId, material_id), registered: {material_id, version, rel_path}}));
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

  // 登记过的内容不再登记。项目里的那份坏了或丢了，就补一份回去。
  // 选的可能就是用户在“项目资料”里挪走或改了名字的那份，它留在原处不动
  async function already(projectId: string, file: Picked, same: Known, toRead: ToRead[], copying: (copy: Copy) => void): Promise<ImportResult> {
    const {material_id, version, rel_path} = same.registered!;
    if (!await isIntact(projectId, same)) {
      await workspace.restore(projectId, file.path, rel_path, same.sha256!, copying).catch((error: ApiError) => {
        if (['not_found', 'changed'].includes(error.code)) throw error; // 文件夹或原文不在了，再试一次就行，不是这个位置的问题
      });
      if (!await isIntact(projectId, same)) {
        const {dir, base} = path.posix.parse(rel_path);
        throw new ApiError('blocked',
          `这份资料登记过，项目里的那份不见了或被改过，又放不回去。请自己把它放回项目文件夹的“${dir}”里，名字用“${base}”。`);
      }
    }
    if (same.folder === null) {
      library.setOrigin(projectId, material_id, file.folder);
      same.folder = file.folder;
    }
    toRead.push({item: {project_id: projectId, material_id, version}, name: file.name});
    return {name: file.name, result: '已有', reason: same.key === sameName(file.name) ? null : `内容和“${same.name}”一样`};
  }

  // 存进去叫什么。核对以后又有了同名的，是新版还是另一份要重新问，不替用户定
  function nameOf(file: Picked, {as, existing}: ImportItem, known: Known[]): string {
    if (as === '另一份') return named(known, file.name) ? freeName(file, known) : file.name;
    const now = match(file, known).existing;
    if (!now) return file.name;
    if (as === '新版' && existing !== null && sameName(existing) === now.key) return now.name;
    throw new ApiError('changed', `核对以后，项目里又有了同名的“${now.name}”。请重新选这份文件，再定它是新版还是另一份。`);
  }

  async function pick({path: source, size, modified}: ImportItem): Promise<Picked> {
    const {files: [file], skipped: [skipped]} = await findFiles([source], true);
    if (!file || file.path !== path.resolve(source)) throw new ApiError('invalid', `没有导入：${skipped?.reason ?? '不是文件'}。`);
    if (file.size !== size || file.modified !== modified) throw new ApiError('changed', '核对以后这份文件又改过。请重新选一次。');
    return file;
  }

  // 上次放进“项目资料”的那份还在原处、内容也没变，就返回它在哪里
  async function stillPlaced(projectId: string, {rel_path, sha256}: Copy): Promise<string | null> {
    const {path: found} = await workspace.locate(projectId, rel_path, sha256);
    return found !== null && path.basename(found) === path.posix.basename(rel_path) ? found : null; // 旁边内容一样的副本不算
  }

  // 已经放进去的直接登记，不再复制，原来的文件还在不在都行
  async function pickPlaced(projectId: string, item: ImportItem, copy: Copy | undefined): Promise<Picked | null> {
    const found = copy && await stillPlaced(projectId, copy);
    if (!found) return null;
    return {path: found, name: path.basename(item.path), folder: path.dirname(item.path), size: item.size, modified: item.modified, sha256: copy.sha256};
  }

  async function importOne(batch: Batch, index: number, known: Known[], toRead: ToRead[]): Promise<ImportResult> {
    const projectId = batch.project_id;
    const item = batch.left.get(index)!;
    const copying = (copy: Copy) => batch.copying(index, copy);
    const file = await pickPlaced(projectId, item, batch.placed.get(index)) ?? await pick(item);
    const same = await sameContent(file, known);
    if (same) return already(projectId, file, same, toRead, copying);

    const name = nameOf(file, item, known);
    const copied = await workspace.importFile(projectId, file.path, name, copying);
    const {material_id, version, duplicate} = await client.call('registerMaterial',
      {request_id: randomUUID(), project_id: projectId, ...copied}) as {material_id: string; version: number; duplicate: boolean};
    library.setOrigin(projectId, material_id, file.folder);
    toRead.push({item: {project_id: projectId, material_id, version}, name: file.name});

    const entry: Known = {name, key: sameName(name), folder: file.folder, size: copied.size, sha256: copied.sha256,
      registered: {material_id, version, rel_path: copied.rel_path}};
    const before = known.findIndex(item => item.registered!.material_id === material_id);
    if (before < 0) known.push(entry);
    else known[before] = entry;
    return {name, result: duplicate ? '已有' : '已导入', reason: null};
  }

  const batches = new Set<Batch>(); // 上次留下的，和这次还没有结果的
  const loaded = unfinished.read().then(found => { for (const batch of found) batches.add(batch); });
  const running = new Set<Batch>();
  const cleared = new Set<Batch>(); // 清过、也在日志里说过的，这次打开不用再来一遍
  let stopped = false;

  // 复制到一半的清掉。放进去却没有登记的不删，原来的那份可能已经不在了，只在日志里记一笔有几份
  async function clear({project_id: projectId, temps, placed}: Batch): Promise<void> {
    if (temps.size) await workspace.clearTemps(projectId, temps);
    if (!placed.size) return;
    const materials = await client.call('listMaterials', {project_id: projectId}) as any[];
    const kept = new Set(materials.flatMap(({versions}) => versions.map(({sha256}: {sha256: string}) => sha256)));
    let count = 0;
    for (const copy of placed.values()) if (!kept.has(copy.sha256) && await stillPlaced(projectId, copy)) count++;
    if (count) note(`有 ${count} 份放进了“项目资料”，还没有登记`);
  }

  // 有结果了，清单不用留。清不掉的（例如移动硬盘拔了）下次再清
  async function finish(batch: Batch): Promise<void> {
    try {
      await clear(batch);
      batch.remove();
      batches.delete(batch);
    } catch {
      batch.drop();
    }
  }

  async function runNow(batch: Batch): Promise<ImportResult[]> {
    const {project_id: projectId, left} = batch;
    const known = await registered(projectId);
    const projects = await client.call('listProjects', {}) as {project_id: string; role: string}[];
    // 先查，不然文件复制进去了却登记不上
    if (projects.find(item => item.project_id === projectId)?.role === '只读') {
      throw new ApiError('forbidden', '你在这个项目里只能看，不能导入资料。');
    }
    const results: ImportResult[] = [];
    const toRead: ToRead[] = [];
    const handOver = () => { for (const {item, name} of toRead.splice(0)) library.enqueue(item, name); };
    let at = Date.now();
    for (const [index, {path: source}] of [...left]) {
      const failed = (reason: string) => results.push({name: path.basename(source), result: '没导入', reason});
      if (stopped) {
        failed('应用正在关闭，这份还没有导入。');
        continue;
      }
      try {
        results.push(await guard(() => importOne(batch, index, known, toRead)));
        batch.done(index);
      } catch (error) {
        failed((error as ApiError).message);
      }
      if (Date.now() - at < HAND_OVER_MS) continue;
      handOver();
      at = Date.now();
    }
    handOver();
    return results;
  }

  // 关应用时没做完的、没做成的都留着：窗口已经关了，结果没有人看到
  async function run(batch: Batch): Promise<ImportResult[]> {
    running.add(batch);
    try {
      const results = await runNow(batch);
      if (!stopped || !batch.left.size) await finish(batch);
      return results;
    } finally {
      running.delete(batch);
    }
  }

  // 几批排队做，后一批才知道前一批用了哪些名字
  let last: Promise<unknown> = Promise.resolve();
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = last.then(work);
    last = result.catch(() => {});
    return result;
  }

  async function runImport(projectId: string, items: ImportItem[]): Promise<ImportResult[]> {
    await loaded; // 不然会把这一批也当成上次留下的
    const batch = unfinished.start(projectId, items);
    batches.add(batch);
    running.add(batch);
    return inTurn(() => run(batch).catch(async error => {
      if (!stopped) { // 整批都没有开始，已经说了原因
        batch.drop();
        await finish(batch);
      }
      throw error;
    }));
  }

  const waiting = () => [...batches].filter(batch => !running.has(batch));

  return {
    previewImport, runImport,

    // 上次没导完的，一个项目一条。names 是前几份的名字
    async unfinishedImports(): Promise<{project_id: string; files: number; names: string[]}[]> {
      await loaded;
      const projects = Map.groupBy(waiting().filter(({left}) => left.size), batch => batch.project_id);
      return [...projects].map(([project_id, found]) => {
        const items = found.flatMap(({left}) => [...left.values()]);
        return {project_id, files: items.length, names: items.slice(0, 3).map(item => path.basename(item.path))};
      });
    },

    // 接着导，或者扔掉清单
    resumeImport: (projectId: string, goOn: boolean): Promise<ImportResult[]> => inTurn(async () => {
      await loaded;
      const results: ImportResult[] = [];
      for (const batch of waiting().filter(({project_id, left}) => project_id === projectId && left.size)) {
        if (goOn) results.push(...await run(batch));
        else {
          batch.drop();
          await finish(batch);
        }
      }
      return results;
    }),

    // 应用上次中途没了，复制到一半的清掉。清不掉的，下次再清
    tidyUp: (): Promise<void> => inTurn(async () => {
      await loaded;
      for (const batch of waiting()) {
        if (!batch.left.size) await finish(batch);
        else if (!cleared.has(batch)) await clear(batch).then(() => cleared.add(batch), () => {});
      }
    }),

    // 关应用：做完手上这份就停
    stop(): void {
      stopped = true;
    },
    async left(): Promise<number> {
      await loaded;
      return [...batches].reduce((sum, {left}) => sum + left.size, 0);
    },
  };
}
