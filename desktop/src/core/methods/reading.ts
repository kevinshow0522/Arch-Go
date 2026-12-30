import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {describeRef, freezeBasis, refKey} from '../basis.ts';
import type {Ref, RefChange} from '../basis.ts';
import {ApiError} from '../errors.ts';
import {howMany, wrongPages} from '../result-schema.ts';
import type {PageCount, Problem, Result, Unit} from '../result-schema.ts';
import type {Ctx, MethodDef} from '../service.ts';
import {reviewMaterials} from './confirmations.ts';
import {describeChanges, roundOf} from './gpt-work.ts';
import {refuseMarks} from './results.ts';

const text = z.string().trim().min(1);
const page = z.int().positive();
const MAX_PAGES = 10; // 一次最多读几页

type Pages = {state: '已读' | '扫描件' | '未读' | '读不了'; unit: Unit | null; count: number | null};

// 这一版有多少页。按资料和版本记，不按文件内容记，不然一个项目能试出别的项目有没有同一份文件
export function pagesOf(db: DatabaseSync, materialId: string, version: number): Pages | null {
  const row = db.prepare('SELECT state, unit, count FROM material_pages WHERE material_id = ? AND version = ?').get(materialId, version);
  return row ? {...row} as Pages : null;
}

// 读出了内容才有单位和页数；空的文件是“已读”、0 页
const fits = ({state, unit, count}: Pages) => state === '已读' || state === '扫描件'
  ? unit !== null && count !== null && (state === '已读' || count > 0)
  : unit === null && count === null;

// 成果引用的页有没有超出页数。refs 是引用的资料记的是哪一版；同一份有两版时，有一版对得上就行
export function pagesBeyond(ctx: Ctx, result: Result, refs: Ref[]): Problem[] {
  return wrongPages(result, id => refs.filter(ref => ref.kind === 'material' && ref.id === id).map((ref): PageCount | null => {
    const pages = pagesOf(ctx.db, id, ref.version);
    return pages?.unit && pages.count !== null ? {name: describeRef(ctx, ref).name, unit: pages.unit, count: pages.count} : null;
  }));
}

// 这一轮最近看的是哪份资料的哪一页。看过以后又存了草稿或提了问，就不算正在看了
export function readingIn(db: DatabaseSync, runId: string): {name: string; page: number | null; at: string} | null {
  const row = db.prepare(`
    SELECT v.name, l.last_page AS page, l.created_at AS at
    FROM read_log l JOIN material_versions v ON v.material_id = l.material_id AND v.version = l.version
    WHERE l.run_id = :run
      AND NOT EXISTS (SELECT 1 FROM result_versions WHERE run_id = :run AND created_at >= l.created_at)
      AND NOT EXISTS (SELECT 1 FROM questions WHERE run_id = :run AND created_at >= l.created_at)
    ORDER BY l.rowid DESC LIMIT 1`).get({run: runId});
  return row ? {...row} as any : null;
}

type Material = {material_id: string; name: string; version: number};

// 点名要的，有一份不能用就整个拒绝。不存在、别的项目的、没授权的、隐藏的，说法都一样，GPT 分不出是哪一种
function pick(usable: Ref[], wanted?: string[]): Ref[] {
  if (!wanted) return usable;
  if (wanted.some(id => !usable.some(ref => ref.id === id))) throw new ApiError('not_found', '没有这份资料，或者这一轮不能用它。');
  return usable.filter(ref => wanted.includes(ref.id));
}

// 做包时读工作卡里的那一版。之后有了新版，就和存草稿一样，要先重新读工作卡：
// 不然 GPT 读的是旧版，草稿记的、list_materials 列的却是新版
function workMaterials(ctx: Ctx, wanted?: string[]): Ref[] {
  const {task, authorization, basis} = roundOf(ctx);
  const now = freezeBasis(ctx, task.id, authorization.id).filter(ref => ref.kind === 'material');
  const chosen = pick(now, wanted);
  const onCard = new Map(basis.map(ref => [refKey(ref), ref.version]));
  const changes = chosen.filter(ref => onCard.get(refKey(ref)) !== ref.version)
    .map((ref): RefChange => ({ref, change: onCard.has(refKey(ref)) ? '有新版' : '新增'}));
  if (changes.length) {
    throw new ApiError('changed', '这一轮能用的资料变了，请先重新读工作卡，再接着查资料。', {changes: describeChanges(ctx, changes, now)});
  }
  return chosen;
}

// 这一轮能读的资料，各读哪一版。不写 wanted 就是全部
function readable(ctx: Ctx, wanted?: string[]): Material[] {
  const {actor} = ctx;
  const refs = actor.kind === 'gpt' && actor.run_kind === 'review' ? pick(reviewMaterials(ctx), wanted) : workMaterials(ctx, wanted);
  return refs.map(ref => {
    const {id, name, version} = describeRef(ctx, ref);
    return {material_id: id, name, version};
  });
}

type Read = {material_id: string; version: number; first_page: number; last_page: number} | {query: string; scope: string};

function addRead({db, actor, now}: Ctx, tool: 'search_materials' | 'read_pages' | 'view_page', read: Read): void {
  if (actor.kind !== 'gpt') return;
  db.prepare(`INSERT INTO read_log (id, run_id, tool, material_id, version, first_page, last_page, query, scope, created_by, created_at)
    VALUES (:id, :run_id, :tool, :material_id, :version, :first_page, :last_page, :query, :scope, :user_id, :at)`)
    .run({id: randomUUID(), run_id: actor.run_id, tool, material_id: null, version: null, first_page: null, last_page: null,
      query: null, scope: null, ...read, user_id: actor.user_id, at: now.toISOString()});
}

// 查能不能读这几页，能读就记一笔
function openPages(ctx: Ctx, tool: 'read_pages' | 'view_page', materialId: string, from: number, to: number): Material {
  const [material] = readable(ctx, [materialId]);
  const {name, version} = material;
  const pages = pagesOf(ctx.db, materialId, version);
  if (!pages) throw new ApiError('blocked', '这份资料应用还没有读完，请过一会儿再看。', {name, state: null});
  const {state, unit, count} = pages;
  if (unit === null || count === null) {
    throw new ApiError('blocked', `这份资料的状态是“${state}”，应用没有读出内容，不能看。`, {name, state});
  }
  if (to > count) throw new ApiError('invalid', `这份资料${howMany({unit, count})}。`, {name, unit, count});
  addRead(ctx, tool, {material_id: materialId, version, first_page: from, last_page: to});
  return material;
}

// 三个读取工具只回答“能不能读、读哪一版”，内容由本机那部分去取。
// 会往 read_log 里记一笔，但和读工作卡一样不登记成写方法：重复调用不会出错，只是多记一笔，不需要请求编号
const readTool = (def: Pick<MethodDef, 'name' | 'input' | 'run'>): MethodDef =>
  ({who: 'gpt', write: false, minRole: null, projectOf: () => null, ...def});

export const readingMethods: MethodDef[] = [
  {
    // 应用读完一份资料后来登记；同一版再登记，以后一次为准
    name: 'setMaterialPages', who: 'user', write: true, minRole: '成员',
    input: z.strictObject({
      project_id: text, material_id: text, version: z.int().positive(),
      state: z.enum(['已读', '扫描件', '未读', '读不了']),
      unit: z.enum(['页', '张', '工作表', '段']).nullable(),
      count: z.int().nonnegative().nullable(),
    }).refine(fits, {path: ['count']}),
    projectOf: (_, input) => input.project_id,
    run({db, actor, now}, {project_id, material_id, version, state, unit, count}) {
      const known = db.prepare(`
        SELECT 1 FROM material_versions v JOIN materials m ON m.id = v.material_id
        WHERE m.id = ? AND m.project_id = ? AND v.version = ?`).get(material_id, project_id, version);
      if (!known) throw new ApiError('not_found', '这个项目里没有这份资料的这一版。');
      db.prepare(`INSERT INTO material_pages (material_id, version, state, unit, count, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (material_id, version) DO UPDATE SET state = excluded.state, unit = excluded.unit,
        count = excluded.count, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
        .run(material_id, version, state, unit, count, actor.user_id, now.toISOString());
      return null;
    },
  },
  readTool({
    // 读不了的、还没读完的也在范围里，由本机那部分说明没搜到它们
    name: 'gpt.search_materials',
    input: z.strictObject({query: text.max(200), material_ids: z.array(text).min(1).optional()}),
    run(ctx, {query, material_ids}) {
      refuseMarks({query}); // 搜的词会显示在步骤经过里
      const scope = readable(ctx, material_ids);
      const versions = scope.map(({material_id, version}) => ({material_id, version}));
      addRead(ctx, 'search_materials', {query, scope: JSON.stringify(versions)});
      return {scope};
    },
  }),
  readTool({
    name: 'gpt.read_pages',
    input: z.strictObject({material_id: text, from: page, to: page}),
    run(ctx, {material_id, from, to}) {
      if (to < from) throw new ApiError('invalid', '结束的页不能在开始的页前面。');
      if (to - from >= MAX_PAGES) throw new ApiError('invalid', `一次最多读 ${MAX_PAGES} 页，请分几次读。`);
      return {...openPages(ctx, 'read_pages', material_id, from, to), from, to};
    },
  }),
  readTool({
    name: 'gpt.view_page',
    input: z.strictObject({material_id: text, page}),
    run: (ctx, {material_id, page}) => ({...openPages(ctx, 'view_page', material_id, page, page), page}),
  }),
];
