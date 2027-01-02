// 导入：先核对（在 import-check.ts），用户看过再复制、登记、排队去读；中途停下的，问过再接着导
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {ApiError} from '../core/errors.ts';
import {sameName} from '../core/names.ts';
import type {Client} from '../core/service.ts';
import {findFiles, freeName, match, named, openChecker, sameContent} from './import-check.ts';
import type {Known, Picked, Preview} from './import-check.ts';
import type {Item, Library} from './library.ts';
import type {Batch, Copy, Placed, Unfinished} from './unfinished.ts';
import {guard} from './workspace.ts';
import type {Workspace} from './workspace.ts';

const HAND_OVER_MS = 2000; // 导入时隔这么久交一批去读。一份一份交，每份都要重新查一遍资料列表，几千份就很慢

// 看过核对表以后定下来的。existing 是核对时看到的那份，“新版”只能是它的新版
export type ImportItem = Pick<Preview, 'path' | 'size' | 'modified' | 'existing'> & {as: '新的' | '新版' | '另一份'};
// material 是导成了哪份资料的第几版，没导入的是 null
export type ImportResult = {name: string; result: '已导入' | '已有' | '没导入'; reason: string | null; material: {material_id: string; version: number} | null};

// 用户没选的，照核对时标的：只有标了“新版”的才当新版
export const decide = ({path, size, modified, existing, kind}: Preview, choice?: '新版' | '另一份'): ImportItem =>
  ({path, size, modified, existing, as: choice ?? (kind === '新版' ? '新版' : '新的')});

type ToRead = {item: Item; name: string}; // name 是选的那个文件的名字

export type Importer = ReturnType<typeof openImporter>;

// note 写进日志
export function openImporter({workspace, client, library, unfinished, note}:
  {workspace: Workspace; client: Client; library: Library; unfinished: Unfinished; note(text: string): void}) {
  const {registered, isIntact, previewImport} = openChecker({workspace, client, library});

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
    return {name: file.name, result: '已有', reason: same.key === sameName(file.name) ? null : `内容和“${same.name}”一样`, material: {material_id, version}};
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

  // 上次放进“项目资料”的那份，还在、内容也没变的，返回它在哪里
  const findPlaced = async (projectId: string, {rel_path, sha256}: Copy) => (await workspace.locate(projectId, rel_path, sha256)).path;

  // 已经放进去的直接登记，不再复制，原来的文件还在不在都行
  async function pickPlaced(projectId: string, item: ImportItem, copy: Copy | undefined): Promise<Picked | null> {
    const found = copy && await findPlaced(projectId, copy);
    if (!found) return null;
    return {path: found, name: path.basename(item.path), folder: path.dirname(item.path), size: item.size, modified: item.modified, sha256: copy.sha256};
  }

  // 放进去的那份登记过没有：它要加的那一版在，内容也是它
  const isAdded = ({registered}: Known, {version, sha256}: Placed) =>
    registered!.versions.some(item => item.version === version + 1 && item.sha256 === sha256);

  // 关应用以后，这份资料有没有别人加的新版。开始时就有的、这一批自己加的都不算
  function hasNewer({versions, puts}: Batch, target: Known): boolean {
    const own = puts.filter(put => isAdded(target, put) && sameName(put.name) === target.key).map(({version}) => version + 1);
    return target.registered!.version > Math.max(versions[target.key] ?? 0, ...own);
  }

  async function importOne(batch: Batch, index: number, known: Known[], toRead: ToRead[]): Promise<ImportResult> {
    const projectId = batch.project_id;
    const item = batch.left.get(index)!;
    const copyingTo = (name: string) => (copy: Copy) =>
      batch.copying(index, {...copy, name, version: named(known, name)?.registered!.version ?? 0});

    const placed = batch.placed.get(index); // 上次放进去过的才有
    const before = placed && named(known, placed.name);
    // 上次登记过了，只是没来得及记下，后来又有了更新的：已经做完，再登记一次就成了最新的
    if (before && before.registered!.version > placed.version + 1 && isAdded(before, placed)) {
      return {name: path.basename(item.path), result: '已有', reason: null,
        material: {material_id: before.registered!.material_id, version: placed.version + 1}};
    }

    const file = await pickPlaced(projectId, item, placed) ?? await pick(item);
    const same = await sameContent(file, known);
    if (same) return already(projectId, file, same, toRead, copyingTo(same.name));

    const name = placed?.name ?? nameOf(file, item, known);
    const target = named(known, name);
    if (batch.resumed && target && hasNewer(batch, target)) {
      throw new ApiError('changed', '这份资料现在的最新版，和开始导入时的不一样了，所以没有再导。请看一下哪一份更新，需要的话重新选一次。');
    }
    const copied = await workspace.importFile(projectId, file.path, name, copyingTo(name));
    const {material_id, version, duplicate} = await client.call('registerMaterial',
      {request_id: randomUUID(), project_id: projectId, ...copied}) as {material_id: string; version: number; duplicate: boolean};
    library.setOrigin(projectId, material_id, file.folder);
    toRead.push({item: {project_id: projectId, material_id, version}, name: file.name});

    const entry: Known = {name, key: sameName(name), folder: file.folder, size: copied.size, sha256: copied.sha256,
      registered: {material_id, version, rel_path: copied.rel_path, versions: [...target?.registered!.versions ?? [], {version, sha256: copied.sha256}]}};
    const at = known.findIndex(item => item.registered!.material_id === material_id);
    if (at < 0) known.push(entry);
    else known[at] = entry;
    return {name, result: duplicate ? '已有' : '已导入', reason: null, material: {material_id, version}};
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
    for (const copy of placed.values()) if (!kept.has(copy.sha256) && await findPlaced(projectId, copy)) count++;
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
    const projects = await client.call('listAllProjects', {}) as {project_id: string; role: string}[];
    // 先查，不然文件复制进去了却登记不上
    if (projects.find(item => item.project_id === projectId)?.role === '只读') {
      throw new ApiError('forbidden', '你在这个项目里只能看，不能导入资料。');
    }
    const results: ImportResult[] = [];
    const toRead: ToRead[] = [];
    const handOver = () => { for (const {item, name} of toRead.splice(0)) library.enqueue(item, name); };
    let at = Date.now();
    for (const [index, {path: source}] of [...left]) {
      const failed = (reason: string) => results.push({name: path.basename(source), result: '没导入', reason, material: null});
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
    const targets = new Set(items.flatMap(({existing}) => existing === null ? [] : sameName(existing)));
    const now = (await registered(projectId)).filter(({key}) => targets.has(key));
    const batch = unfinished.start(projectId, items, Object.fromEntries(now.map(({key, registered}) => [key, registered!.version])));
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
