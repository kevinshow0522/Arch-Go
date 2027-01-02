// 不属于项目的：单独做的一件事、资料库。底下都是小项目，只是不在项目列表里。
// 还有软件自己算的结果怎么存、怎么看，项目里的步骤也能用
import type {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {availableRefs, isUpstream} from '../basis.ts';
import type {Ref} from '../basis.ts';
import {ApiError} from '../errors.ts';
import type {Json} from '../errors.ts';
import {pagesBeyond} from '../pages.ts';
import {computedMarks, missingParts, resultSchema} from '../result-schema.ts';
import type {Result} from '../result-schema.ts';
import type {Ctx, MethodDef} from '../service.ts';
import {addProject} from './projects.ts';
import {addVersion, markSubmitted, openToSave, refuseAbsent, refuseWrong, wrongContent} from './results.ts';
import {findTask, latestAuthorization} from './runs.ts';

const MAX_VIEW = 4 * 2 ** 20; // 要画的图，写成 JSON 最多多少字节

const text = z.string().trim().min(1);
const anything = z.unknown().refine(value => value !== undefined);
const onlyProject = z.strictObject({project_id: text});
const projectOfInput = (_: Ctx, input: {project_id: string}) => input.project_id;
const materialVersion = z.strictObject({material_id: text, version: z.int().positive()});
const slotFiles = z.record(text, z.array(materialVersion)); // 哪一格放了哪几份
const verbatim = z.string().min(1); // 问题的编号和选项照原样：里面可能是图层名，两头的空格也算
// 一个回答，和看着问题时各格放的是哪几份。换了文件还算不算数，由用它的人看
const given = z.strictObject({value: verbatim, slots: slotFiles});

export type Slots = z.infer<typeof slotFiles>;
export type Given = z.infer<typeof given>;
export type Setup = {slots: Slots; answers: Record<string, Given[]>}; // 一个问题对着不同的文件答过几次，后答的在后

function requireAlone(db: DatabaseSync, projectId: string): void {
  const {use} = db.prepare('SELECT use FROM projects WHERE id = ?').get(projectId)!;
  if (use !== '单独做') throw new ApiError('invalid', '这不是单独做的一件事。');
}

// 放进去算的资料，照用的那一版记：算的时候可能又导入了新的一版
function usedRefs(db: DatabaseSync, projectId: string, used: z.infer<typeof materialVersion>[]): Ref[] {
  const find = db.prepare(`SELECT v.sha256 FROM material_versions v JOIN materials m ON m.id = v.material_id
    WHERE m.project_id = ? AND v.material_id = ? AND v.version = ?`);
  const refs = new Map(used.map(({material_id, version}): [string, Ref] => {
    const row = find.get(projectId, material_id, version);
    if (!row) throw new ApiError('not_found', '用到的资料不在这里，或者没有这一版。', {material_id, version});
    return [`${material_id} ${version}`, {kind: 'material', id: material_id, project_id: projectId, version, digest: String(row.sha256)}];
  }));
  return [...refs.values()];
}

type Computed = {project_id: string; step_id: string; expected_version: number; result: Result; used: z.infer<typeof materialVersion>[];
  engine: {name: string; version: string; setup: Json}; headline: string; view: Json};

export const aloneMethods: MethodDef[] = [
  {
    name: 'startAlone', who: 'user', write: true, minRole: null,
    input: z.strictObject({project_id: z.uuid().optional(), module_id: text, name: text}), // 先建好文件夹的，编号已经定了
    projectOf: () => null,
    run(ctx, {project_id, module_id, name}) {
      const definition = ctx.modules.resolve(module_id, null);
      if (!definition.alone) throw new ApiError('invalid', '这件事不能单独做，要在项目里做。');
      return {project_id: addProject(ctx, {id: project_id, name, definition, use: '单独做'})};
    },
  },
  {
    // 最近做过的在前；还没有结果的，看什么时候开始的
    name: 'listAlone', who: 'user', write: false, minRole: null,
    input: z.strictObject({module_id: text.optional()}),
    projectOf: () => null,
    run({db, actor}, {module_id = null}) {
      return db.prepare(`
        SELECT p.id AS project_id, p.module_id, p.name, p.created_at AS made_at,
          r.version, r.created_at AS latest_at, r.payload ->> 'title' AS title
        FROM projects p JOIN members m ON m.project_id = p.id
        LEFT JOIN result_versions r ON r.rowid =
          (SELECT max(v.rowid) FROM result_versions v JOIN tasks t ON t.id = v.task_id WHERE t.project_id = p.id)
        WHERE m.user_id = :user AND p.use = '单独做' AND p.module_id = coalesce(:module, p.module_id)
        ORDER BY coalesce(r.created_at, p.created_at) DESC, p.rowid DESC`).all({user: actor.user_id, module: module_id})
        .map(({version, latest_at, title, ...thing}) =>
          ({...thing, latest: version === null ? null : {version, made_at: latest_at, title}})) as any;
    },
  },
  {
    name: 'renameAlone', who: 'user', write: true, minRole: '负责人',
    input: z.strictObject({project_id: text, name: text}),
    projectOf: projectOfInput,
    run({db}, {project_id, name}) {
      requireAlone(db, project_id);
      db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(name, project_id);
      return null;
    },
  },
  {
    // 每个用户一个，没有就建
    name: 'ensureLibrary', who: 'user', write: true, minRole: null,
    input: z.strictObject({module_id: text}),
    projectOf: () => null,
    run(ctx, {module_id}) {
      const known = ctx.db.prepare("SELECT id FROM projects WHERE created_by = ? AND use = '资料库'").get(ctx.actor.user_id);
      if (known) return {project_id: String(known.id)};
      const definition = ctx.modules.resolve(module_id, null);
      if (definition.kind !== '专业' || definition.alone) throw new ApiError('invalid', '这个模块不能当资料库。');
      return {project_id: addProject(ctx, {name: definition.name, definition, use: '资料库'})};
    },
  },
  {
    // 现在放了什么、答了什么。每件事只有一份，新的盖掉旧的；算过的那几版，各自记着当时的
    name: 'saveSetup', who: 'user', write: true, minRole: '成员',
    input: z.strictObject({project_id: text, slots: slotFiles, answers: z.record(verbatim, z.array(given))}),
    projectOf: projectOfInput,
    run({db, actor, now}, {project_id, slots, answers}) {
      requireAlone(db, project_id);
      db.prepare(`INSERT INTO alone_setups (project_id, slots, answers, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (project_id) DO UPDATE SET slots = excluded.slots, answers = excluded.answers, updated_by = excluded.updated_by,
          updated_at = excluded.updated_at`)
        .run(project_id, JSON.stringify(slots), JSON.stringify(answers), actor.user_id, now.toISOString());
      return null;
    },
  },
  {
    name: 'readSetup', who: 'user', write: false, minRole: '只读',
    input: onlyProject,
    projectOf: projectOfInput,
    run({db}, {project_id}) {
      requireAlone(db, project_id);
      const row = db.prepare('SELECT slots, answers FROM alone_setups WHERE project_id = ?').get(project_id);
      return {slots: JSON.parse(String(row?.slots ?? '{}')), answers: JSON.parse(String(row?.answers ?? '{}'))};
    },
  },
  {
    // 软件算出来的一版。used 是放进去算的全部资料，引用没引用都算依据。headline 是整句的结论，标题放不下时可以截短
    name: 'saveComputed', who: 'user', write: true, minRole: '成员',
    input: z.strictObject({project_id: text, step_id: text, expected_version: z.int().nonnegative(), result: resultSchema,
      used: z.array(materialVersion), engine: z.strictObject({name: text, version: text, setup: anything}), headline: text, view: anything}),
    projectOf: projectOfInput,
    run(ctx, {project_id, step_id, expected_version, result, used, engine, headline, view}: Computed) {
      const {db} = ctx;
      const {task, def, step} = openToSave(ctx, {project_id, step_id, expected_version});
      if (step.engine !== '本机') throw new ApiError('invalid', '这一步不是软件自己算的，不能存成算出来的。');
      const shown = JSON.stringify(view);
      if (Buffer.byteLength(shown) > MAX_VIEW) throw new ApiError('invalid', '结果里要显示的内容太多，存不下。请把资料拆成几份，分开算。');
      const waived = latestAuthorization(db, project_id, step_id)?.waived ?? [];
      refuseAbsent(ctx, project_id, step, waived);
      const basis = [...availableRefs(ctx, project_id, step, waived, []).filter(isUpstream), ...usedRefs(db, project_id, used)];
      refuseWrong([...wrongContent(ctx, project_id, step, def, result, basis), ...computedMarks(result),
        ...missingParts(result, step, def.confirm_points), ...pagesBeyond(ctx, result, basis)]);
      const version = addVersion(ctx, task.id, 'user', {result, basis, waived, computed_by: engine});
      db.prepare('INSERT INTO computed_views (task_id, version, headline, view) VALUES (?, ?, ?, ?)').run(task.id, version, headline, shown);
      markSubmitted(ctx, task.id, version);
      return {version};
    },
  },
  {
    // 软件算的那一版：哪个算法、当时的设置、整句的结论、要画的图。成果正文用 readResult 看
    name: 'readComputed', who: 'user', write: false, minRole: '只读',
    input: z.strictObject({project_id: text, step_id: text, version: z.int().positive()}),
    projectOf: projectOfInput,
    run({db}, {project_id, step_id, version}) {
      const row = db.prepare(`SELECT r.computed_by, v.headline, v.view FROM result_versions r JOIN computed_views v USING (task_id, version)
        WHERE task_id = ? AND version = ?`).get(findTask(db, project_id, step_id).id, version);
      if (!row) throw new ApiError('not_found', '没有这一版，或者它不是软件算出来的。');
      const {setup, ...engine} = JSON.parse(String(row.computed_by));
      return {engine, setup, headline: String(row.headline), view: JSON.parse(String(row.view))};
    },
  },
];
