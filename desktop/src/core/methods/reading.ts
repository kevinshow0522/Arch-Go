import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {describeRef, freezeBasis, refKey} from '../basis.ts';
import type {Ref, RefChange} from '../basis.ts';
import {ApiError} from '../errors.ts';
import type {Json} from '../errors.ts';
import {howMany, pagesOf} from '../pages.ts';
import type {Pages} from '../pages.ts';
import type {Ctx, MethodDef} from '../service.ts';
import {reviewMaterials} from './confirmations.ts';
import {describeChanges, roundOf} from './gpt-work.ts';
import {refuseMarks} from './results.ts';

const text = z.string().trim().min(1);
const page = z.int().positive();
const MAX_PAGES = 10; // 一次最多读几页

// 读出了内容才有单位和页数；空的文件是“已读”、0 页
const fits = ({state, unit, count}: Pages) => state === '已读' || state === '扫描件'
  ? unit !== null && count !== null && (state === '已读' || count > 0)
  : unit === null && count === null;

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

// 这一轮能读的资料的各版。做包时每份只有一版，复核时可能有几版，新的在前。不写 wanted 就是全部
function readable(ctx: Ctx, wanted?: string[]): Material[] {
  const {actor} = ctx;
  const refs = actor.kind === 'gpt' && actor.run_kind === 'review' ? pick(reviewMaterials(ctx), wanted) : workMaterials(ctx, wanted);
  return refs.map(ref => {
    const {id, name, version} = describeRef(ctx, ref);
    return {material_id: id, name, version};
  });
}

const those = (versions: number[]) => `第 ${versions.join('、')} 版`;

// 查能不能读这几页。做包只有一版能读；复核可能有几版，不写 version 就读其中最新的
type Wanted = {material_id: string; version?: number; from: number; to: number};
function openPages(ctx: Ctx, {material_id, version, from, to}: Wanted): Material {
  if (to < from) throw new ApiError('invalid', '结束的页不能在开始的页前面。');
  if (to - from >= MAX_PAGES) throw new ApiError('invalid', `一次最多读 ${MAX_PAGES} 页，请分几次读。`);
  const allowed = readable(ctx, [material_id]);
  const material = version === undefined ? allowed[0] : allowed.find(item => item.version === version);
  if (!material) {
    const versions = allowed.map(item => item.version);
    throw new ApiError('invalid', `这一轮只能读这份资料的${those(versions)}。`, {name: allowed[0].name, versions});
  }

  const pagesIn = (item: Material) => pagesOf(ctx.db, material_id, item.version);
  const refused = (code: 'blocked' | 'invalid', message: string, details: {[key: string]: Json}) => {
    const others = allowed.filter(item => item !== material && to <= (pagesIn(item)?.count ?? 0)).map(item => item.version);
    const hint = others.length ? `${those(others)}里有，要看请写明读第 ${others[0]} 版。` : '';
    return new ApiError(code, `这份资料第 ${material.version} 版${message}。${hint}`,
      {name: material.name, version: material.version, ...details, other_versions: others});
  };
  const pages = pagesIn(material);
  if (!pages) throw refused('blocked', '应用还没有读完，请过一会儿再看', {state: null});
  const {state, unit, count} = pages;
  if (unit === null || count === null) throw refused('blocked', `的状态是“${state}”，应用没有读出内容，不能看`, {state});
  if (to > count) throw refused('invalid', howMany(unit, count), {unit, count});
  return material;
}

// 搜的范围。搜的词会显示在步骤经过里
function openSearch(ctx: Ctx, query: string, materialIds?: string[]): Material[] {
  refuseMarks({query});
  return readable(ctx, materialIds);
}

const searchInput = {query: text.max(200), material_ids: z.array(text).min(1).optional()};
const readInput = {material_id: text, version: page.optional(), from: page, to: page};
const viewInput = {material_id: text, version: page.optional(), page};
const failure = text.nullable(); // 没读到的原因；读到了的是空的
const outcome = z.discriminatedUnion('tool', [
  z.strictObject({tool: z.literal('search_materials'), ...searchInput, failure}),
  z.strictObject({tool: z.literal('read_pages'), ...readInput, failure}),
  z.strictObject({tool: z.literal('view_page'), ...viewInput, failure}),
]);
export type ReadOutcome = z.infer<typeof outcome>;

function addRead(ctx: Ctx, input: ReadOutcome): void {
  const {db, actor, now} = ctx;
  if (actor.kind !== 'gpt') return;
  const pages = (wanted: Wanted) => ({material_id: wanted.material_id, version: openPages(ctx, wanted).version,
    first_page: wanted.from, last_page: wanted.to});
  const read = input.tool === 'search_materials' ? {query: input.query, scope: JSON.stringify(
    openSearch(ctx, input.query, input.material_ids).map(({material_id, version}) => ({material_id, version})))}
    : pages(input.tool === 'read_pages' ? input : {...input, from: input.page, to: input.page});
  db.prepare(`INSERT INTO read_log (id, run_id, tool, material_id, version, first_page, last_page, query, scope, failure, created_by, created_at)
    VALUES (:id, :run_id, :tool, :material_id, :version, :first_page, :last_page, :query, :scope, :failure, :user_id, :at)`)
    .run({id: randomUUID(), run_id: actor.run_id, tool: input.tool, material_id: null, version: null, first_page: null, last_page: null,
      query: null, scope: null, ...read, failure: input.failure, user_id: actor.user_id, at: now.toISOString()});
}

// 给宿主程序用的，不是工具，见 service.ts 的 recordRead。取内容要花时间，中间可能隐藏了资料、停了这一轮，
// 所以登记前照准许时再查一遍，查不过就不登记，内容也不能给 GPT。
// 一次读几页，可能有的读到、有的没读到，分几条一起登记；有一条查不过，就一条都不登记
export const recordRead: MethodDef = {
  name: 'gpt.record_read', who: 'gpt', write: false, minRole: null,
  input: z.array(outcome).min(1),
  projectOf: () => null,
  run(ctx, outcomes: ReadOutcome[]) {
    for (const item of outcomes) addRead(ctx, item);
    return null;
  },
};

// 三个读取工具只回答“能不能读、读哪一版”，内容由本机那部分去取，给了 GPT 再用 recordRead 登记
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
    // 读不了的、还没读完的也在范围里，由本机那部分说明没搜到它们。复核时能读几版的，每一版都搜
    name: 'gpt.search_materials',
    input: z.strictObject(searchInput),
    run: (ctx, {query, material_ids}) => ({scope: openSearch(ctx, query, material_ids)}),
  }),
  readTool({
    name: 'gpt.read_pages',
    // start 是从 from 那一页的第几个字读起：一页很长、一次给不完时用。这一页有多少字，本机那部分才知道
    input: z.strictObject({...readInput, start: z.int().positive().optional()}),
    run: (ctx, {start, ...input}) => ({...openPages(ctx, input), from: input.from, to: input.to, ...start ? {start} : {}}),
  }),
  readTool({
    name: 'gpt.view_page',
    input: z.strictObject(viewInput),
    run: (ctx, {page, ...input}) => ({...openPages(ctx, {...input, from: page, to: page}), page}),
  }),
];
