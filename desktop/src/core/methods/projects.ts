import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {conclusionState, conclusionTrouble, definitionOf, staleRefs} from '../basis.ts';
import type {Read, StaleRef} from '../basis.ts';
import {ApiError} from '../errors.ts';
import type {ResolvedDef} from '../module-definition.ts';
import type {Ctx, MethodDef, Role} from '../service.ts';
import {endRun} from './runs.ts';

const text = z.string().trim().min(1);
const parentInput = z.strictObject({
  project_id: text,
  conclusions: z.array(text).min(1).refine(list => new Set(list).size === list.length),
});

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

const NOT_READY = {没有: '还没有交回', 已交回: '还没有确认', 已撤回确认: '的确认已撤回', 需要重看: '需要重看'};

// 只有上级的负责人能转出；带下去的要都已确认、不用重看
function checkCarried(ctx: Ctx, definition: ResolvedDef, {project_id, conclusions}: z.infer<typeof parentInput>): void {
  requireRole(ctx.db, project_id, ctx.actor.user_id, '负责人');
  if (!definition.steps.some(step => step.inputs.from_parent)) {
    throw new ApiError('invalid', '这种项目没有接收上级结论的步骤，不能从上级项目转出。');
  }
  const {steps} = definitionOf(ctx.db, project_id);
  const unknown = conclusions.filter(id => !steps.some(step => step.concludes.includes(id)));
  if (unknown.length) throw new ApiError('invalid', '上级项目里没有其中的结论。', {ids: unknown});
  const reasons = conclusions.flatMap(id => {
    const trouble = conclusionTrouble(ctx, project_id, id);
    return trouble ? [`结论「${id}」${NOT_READY[trouble]}。`] : [];
  });
  if (reasons.length) throw new ApiError('blocked', '有些结论现在还不能转给下级项目。', {reasons});
}

// 带下来的结论里有变化的：上级现在不是已确认，或者本项目还有步骤没看过它的变化
function changedInputs(ctx: Read, projectId: string): string[] {
  const {db} = ctx;
  const known = new Map<string, StaleRef[]>();
  const stale = new Set(db.prepare('SELECT id FROM tasks WHERE project_id = ?').all(projectId)
    .flatMap(task => staleRefs(ctx, String(task.id), known))
    .filter(({ref}) => ref.kind === 'parent').map(({ref}) => ref.id));
  return db.prepare('SELECT conclusion, parent_id FROM project_inputs WHERE project_id = ? ORDER BY rowid').all(projectId)
    .filter(row => stale.has(String(row.conclusion))
      || conclusionState(ctx, String(row.parent_id), String(row.conclusion)) !== '已确认')
    .map(row => String(row.conclusion));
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
      const {db, actor, now, modules} = ctx;
      // 整份存下来，以后只读这一份：模块升级不影响已有的项目
      const definition = modules.resolve(module_id, type_id);
      if (parent) checkCarried(ctx, definition, parent);
      const id = randomUUID();
      db.prepare(`INSERT INTO projects (id, name, module_id, type_id, definition, parent_id, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, name, module_id, type_id, JSON.stringify(definition), parent?.project_id ?? null, actor.user_id,
          now.toISOString());
      db.prepare("INSERT INTO members (project_id, user_id, role) VALUES (?, ?, '负责人')").run(id, actor.user_id);
      const addTask = db.prepare('INSERT INTO tasks (id, project_id, step_id) VALUES (?, ?, ?)');
      for (const step of definition.steps) addTask.run(randomUUID(), id, step.id);
      // 只记编号；内容和摘要以后从上级现查
      const addInput = db.prepare('INSERT INTO project_inputs (project_id, conclusion, parent_id) VALUES (?, ?, ?)');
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
          : {project_id: String(project.parent_id), name: String(project.parent_name), changed: changedInputs(ctx, project_id)},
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
      if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(user_id)) throw new ApiError('not_found', '没有这个用户。');
      const others = db.prepare("SELECT 1 FROM members WHERE project_id = ? AND role = '负责人' AND user_id <> ?");
      if (role !== '负责人' && !others.get(project_id, user_id)) {
        throw new ApiError('blocked', '项目至少要有一个负责人，请先把别人设为负责人。');
      }
      if (role === null) {
        const removed = db.prepare('DELETE FROM members WHERE project_id = ? AND user_id = ?').run(project_id, user_id);
        if (!removed.changes) throw new ApiError('not_found', '这个人不在项目里。');
      } else {
        db.prepare(`INSERT INTO members (project_id, user_id, role) VALUES (?, ?, ?)
          ON CONFLICT (project_id, user_id) DO UPDATE SET role = excluded.role`).run(project_id, user_id, role);
      }
      // 不能再写的人不该占着任务
      if (role === null || role === '只读') {
        const runs = db.prepare('SELECT id FROM runs WHERE project_id = ? AND user_id = ? AND ended_at IS NULL')
          .all(project_id, user_id);
        for (const run of runs) endRun(ctx, String(run.id), role === null ? '移出项目' : '改为只读');
      }
      return null;
    },
  },
];
