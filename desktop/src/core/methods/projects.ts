import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../errors.ts';
import type {MethodDef} from '../service.ts';
import {endRun} from './runs.ts';

const text = z.string().trim().min(1);

export const projectMethods: MethodDef[] = [
  {
    name: 'listModules', who: 'user', write: false, minRole: null,
    input: z.strictObject({}),
    projectOf: () => null,
    run: ctx => ctx.modules.list(),
  },
  {
    name: 'createProject', who: 'user', write: true, minRole: null,
    input: z.strictObject({name: text, module_id: text, type_id: text.nullable()}),
    projectOf: () => null,
    run({db, actor, now, modules}, {name, module_id, type_id}) {
      // 整份存下来，以后只读这一份：模块升级不影响已有的项目
      const definition = modules.resolve(module_id, type_id);
      const id = randomUUID();
      db.prepare(`INSERT INTO projects (id, name, module_id, type_id, definition, parent_id, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`)
        .run(id, name, module_id, type_id, JSON.stringify(definition), actor.user_id, now.toISOString());
      db.prepare("INSERT INTO members (project_id, user_id, role) VALUES (?, ?, '负责人')").run(id, actor.user_id);
      const addTask = db.prepare('INSERT INTO tasks (id, project_id, step_id) VALUES (?, ?, ?)');
      for (const step of definition.steps) addTask.run(randomUUID(), id, step.id);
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
    run({db}, {project_id}) {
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
          : {project_id: String(project.parent_id), name: String(project.parent_name)},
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
