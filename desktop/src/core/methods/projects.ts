import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {conclusionState, conclusionTrouble, definitionOf, staleRefs, submittedContent, TROUBLE} from '../basis.ts';
import type {Read, StaleRef} from '../basis.ts';
import {ApiError} from '../errors.ts';
import type {ResolvedDef} from '../module-definition.ts';
import {restsOnConfirmed} from '../needed.ts';
import type {Ctx, MethodDef, Role} from '../service.ts';
import {addEvent} from './history.ts';
import {endRun} from './runs.ts';

const text = z.string().trim().min(1);
const parentInput = z.strictObject({project_id: text, conclusions: z.array(text)});

const RANK: Record<Role, number> = {只读: 1, 成员: 2, 负责人: 3};

export function roleIn(db: DatabaseSync, projectId: string, userId: string): Role | null {
  const row = db.prepare('SELECT role FROM members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
  return (row?.role ?? null) as Role | null;
}

export function requireRole(db: DatabaseSync, projectId: string | null, userId: string, need: Role): Role {
  const role = projectId === null ? null : roleIn(db, projectId, userId);
  // 项目不存在和不是成员必须是同一个回答，否则外人能试出有没有这个项目
  if (role === null) throw new ApiError('not_found', '找不到这个项目，或者你不在这个项目里。');
  if (RANK[role] < RANK[need]) throw new ApiError('forbidden', '你在这个项目里的角色不能做这个操作。', {role, need});
  return role;
}

// 这条结论现在不能带给下级的原因；能带是 null
function whyNotCarried(ctx: Read, projectId: string, id: string, known: Map<string, boolean>): string | null {
  const trouble = conclusionTrouble(ctx, projectId, id);
  if (trouble) return TROUBLE[trouble];
  return restsOnConfirmed(ctx, projectId, id, known) ? null : '依据的内容还没有确认';
}

// 只有上级的负责人能转出；带下去的要都已确认、不用重看，依据的内容也都已确认
function checkCarried(ctx: Ctx, definition: ResolvedDef, {project_id, conclusions}: z.infer<typeof parentInput>): void {
  requireRole(ctx.db, project_id, ctx.actor.user_id, '负责人');
  if (!definition.steps.some(step => step.inputs.from_parent)) {
    throw new ApiError('invalid', '这种项目没有接收上级结论的步骤，不能从上级项目转出。');
  }
  if (!conclusions.length) throw new ApiError('invalid', '请至少选一条要带给下级项目的结论。');
  if (new Set(conclusions).size < conclusions.length) throw new ApiError('invalid', '同一条结论选了两次，请每条只选一次。');
  const {steps} = definitionOf(ctx, project_id);
  const unknown: string[] = [];
  const known = new Map<string, boolean>();
  const reasons = conclusions.flatMap(id => {
    if (!steps.some(step => step.concludes.includes(id))) {
      unknown.push(id);
      return [`上级项目里没有结论「${id}」。`];
    }
    const why = whyNotCarried(ctx, project_id, id, known);
    return why ? [`上级项目的结论「${id}」${why}。`] : [];
  });
  if (unknown.length) throw new ApiError('invalid', '有些结论上级项目里没有，请重新选。', {ids: unknown, reasons});
  if (reasons.length) throw new ApiError('blocked', '有些结论现在还不能转给下级项目。', {reasons});
}

// 带下来的结论现在的样子，按带下来的顺序。changed 是其中有变化的：现在不能放心用（开工会被拦下），
// 或者本项目还有步骤没看过它的变化
function carriedFrom(ctx: Read, projectId: string) {
  const {db} = ctx;
  const known = new Map<string, StaleRef[]>();
  const stale = new Set(db.prepare('SELECT id FROM tasks WHERE project_id = ?').all(projectId)
    .flatMap(task => staleRefs(ctx, String(task.id), known))
    .filter(({ref}) => ref.kind === 'parent').map(({ref}) => ref.id));
  const inputs = db.prepare('SELECT conclusion, parent_id FROM project_inputs WHERE project_id = ? ORDER BY rowid').all(projectId)
    .map(row => ({id: String(row.conclusion), parent: String(row.parent_id)}));
  return {
    changed: inputs.filter(({id, parent}) => stale.has(id) || conclusionTrouble(ctx, parent, id) !== null).map(({id}) => id),
    // 只给结论本身，不带资料、来源和任务编号
    conclusions: inputs.map(({id, parent}) => {
      const content = submittedContent(ctx, {kind: 'parent', id, project_id: parent})?.content as
        {summary: string; mainline?: Record<string, string>} | undefined;
      return {id, state: conclusionState(ctx, parent, id), summary: content?.summary ?? null, mainline: content?.mainline ?? null};
    }),
  };
}

export type Use = '项目' | '单独做' | '资料库';
type NewProject = {id?: string; name: string; definition: ResolvedDef; use: Use; parent_id?: string | null};

// 定义整份存下来，以后只读这一份：模块升级不影响已有的项目。建的人是负责人
export function addProject({db, actor, now}: Ctx, {id = randomUUID(), name, definition, use, parent_id = null}: NewProject): string {
  db.prepare(`INSERT INTO projects (id, name, module_id, type_id, definition, parent_id, created_by, created_at, use)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, name, definition.id, definition.type_id, JSON.stringify(definition), parent_id, actor.user_id, now.toISOString(), use);
  db.prepare("INSERT INTO members (project_id, user_id, role) VALUES (?, ?, '负责人')").run(id, actor.user_id);
  const addTask = db.prepare('INSERT INTO tasks (id, project_id, step_id) VALUES (?, ?, ?)');
  for (const step of definition.steps) addTask.run(randomUUID(), id, step.id);
  return id;
}

export const projectMethods: MethodDef[] = [
  {
    name: 'listModules', who: 'user', write: false, minRole: null,
    input: z.strictObject({}),
    projectOf: () => null,
    run: ctx => ctx.modules.list(),
  },
  {
    name: 'createProject', who: 'user', write: true, minRole: null,
    input: z.strictObject({name: text, module_id: text, type_id: text.nullable(), parent: parentInput.optional()}),
    projectOf: () => null,
    run(ctx, {name, module_id, type_id, parent}) {
      const definition = ctx.modules.resolve(module_id, type_id);
      if (parent) checkCarried(ctx, definition, parent);
      const id = addProject(ctx, {name, definition, use: '项目', parent_id: parent?.project_id});
      // 只记编号；内容和摘要以后从上级现查
      const addInput = ctx.db.prepare('INSERT INTO project_inputs (project_id, conclusion, parent_id) VALUES (?, ?, ?)');
      for (const conclusion of parent?.conclusions ?? []) addInput.run(id, conclusion, parent!.project_id);
      return {project_id: id};
    },
  },
  {
    name: 'listProjects', who: 'user', write: false, minRole: null,
    input: z.strictObject({}),
    projectOf: () => null,
    run: ({db, actor}) => db.prepare(`
      SELECT p.id AS project_id, p.name, p.module_id, p.type_id, m.role
      FROM projects p JOIN members m ON m.project_id = p.id
      WHERE m.user_id = ? AND p.use = '项目' ORDER BY p.rowid`).all(actor.user_id) as any,
  },
  {
    // 连单独做的和资料库也在里面。读文字、导入要把每一处都照顾到
    name: 'listAllProjects', who: 'user', write: false, minRole: null,
    input: z.strictObject({}),
    projectOf: () => null,
    run: ({db, actor}) => db.prepare(`
      SELECT p.id AS project_id, p.name, p.module_id, p.use, m.role
      FROM projects p JOIN members m ON m.project_id = p.id
      WHERE m.user_id = ? ORDER BY p.rowid`).all(actor.user_id) as any,
  },
  {
    name: 'getProject', who: 'user', write: false, minRole: '只读',
    input: z.strictObject({project_id: text}),
    projectOf: (_, input) => input.project_id,
    run(ctx, {project_id}) {
      const {db} = ctx;
      const project = db.prepare(`
        SELECT p.name, p.definition, up.id AS parent_id, up.name AS parent_name
        FROM projects p LEFT JOIN projects up ON up.id = p.parent_id WHERE p.id = ?`).get(project_id)!;
      const members = db.prepare(`
        SELECT u.id AS user_id, u.name, m.role FROM members m JOIN users u ON u.id = m.user_id
        WHERE m.project_id = ? ORDER BY m.rowid`).all(project_id) as any;
      return {
        project_id,
        name: String(project.name),
        definition: JSON.parse(String(project.definition)),
        members,
        parent: project.parent_id === null ? null
          : {project_id: String(project.parent_id), name: String(project.parent_name), ...carriedFrom(ctx, project_id)},
        children: db.prepare('SELECT id, name FROM projects WHERE parent_id = ? ORDER BY rowid').all(project_id)
          .map(row => ({project_id: String(row.id), name: String(row.name)})),
      };
    },
  },
  {
    name: 'setMember', who: 'user', write: true, minRole: '负责人',
    input: z.strictObject({project_id: text, user_id: text, role: z.enum(['负责人', '成员', '只读']).nullable()}),
    projectOf: (_, input) => input.project_id,
    run(ctx, {project_id, user_id, role}) {
      const {db} = ctx;
      const {use} = db.prepare('SELECT use FROM projects WHERE id = ?').get(project_id)!;
      if (use !== '项目') throw new ApiError('invalid', `${use === '资料库' ? use : '单独做的事'}现在只有自己能看，不能加人。`);
      const user = db.prepare('SELECT name FROM users WHERE id = ?').get(user_id);
      if (!user) throw new ApiError('not_found', '没有这个用户。');
      const before = roleIn(db, project_id, user_id);
      const others = db.prepare("SELECT 1 FROM members WHERE project_id = ? AND role = '负责人' AND user_id <> ?");
      if (role !== '负责人' && !others.get(project_id, user_id)) {
        throw new ApiError('blocked', '项目至少要有一个负责人，请先把别人设为负责人。');
      }
      if (role === null) {
        if (before === null) throw new ApiError('not_found', '这个人不在项目里。');
        db.prepare('DELETE FROM members WHERE project_id = ? AND user_id = ?').run(project_id, user_id);
      } else {
        db.prepare(`INSERT INTO members (project_id, user_id, role) VALUES (?, ?, ?)
          ON CONFLICT (project_id, user_id) DO UPDATE SET role = excluded.role`).run(project_id, user_id, role);
      }
      if (role !== before) addEvent(ctx, project_id, {kind: 'member', user_id, name: String(user.name), from: before, to: role});
      // 不能再写的人不该占着任务
      if (role === null || role === '只读') {
        const runs = db.prepare('SELECT id FROM runs WHERE project_id = ? AND user_id = ? AND ended_at IS NULL')
          .all(project_id, user_id);
        for (const run of runs) endRun(ctx, String(run.id), role === null ? '移出项目' : '改为只读');
      }
      return null;
    },
  },
  {
    // 用来挑人加进项目，所以列的是应用里的全部用户，不只是项目成员
    name: 'listPeople', who: 'user', write: false, minRole: '负责人',
    input: z.strictObject({project_id: text}),
    projectOf: (_, input) => input.project_id,
    run: ({db}) => db.prepare('SELECT id AS user_id, name FROM users ORDER BY rowid').all() as any,
  },
];
