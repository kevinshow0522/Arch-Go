import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {safeRecordFile} from '../../../../workflow/kigaga-workflow-v0.3/src/workflow-records.mjs';
import {ApiError} from '../errors.ts';
import {sameName} from '../names.ts';
import type {MethodDef} from '../service.ts';
import {addEvent} from './history.ts';
import {pagesOf} from './reading.ts';

const id = z.string().min(1);
const fileName = z.string().min(1).refine(name => !/[\/\\\p{Cc}]/u.test(name) && name !== '.' && name !== '..');
const materialPath = z.string()
  .refine(value => safeRecordFile(value))
  .transform(value => value.replaceAll('\\', '/'))
  .refine(value => value.startsWith('项目资料/') && !value.split('/').includes(''));

export const materialMethods: MethodDef[] = [
  {
    name: 'registerMaterial', who: 'user', write: true, minRole: '成员',
    input: z.strictObject({
      project_id: id,
      name: fileName,
      rel_path: materialPath,
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      size: z.int().nonnegative(),
    }),
    projectOf: (_, input) => input.project_id,
    run({db, actor, now}, {project_id, name, rel_path, sha256, size}) {
      const latest = db.prepare(`
        SELECT m.id, m.latest, v.name, v.sha256 FROM materials m
        JOIN material_versions v ON v.material_id = m.id AND v.version = m.latest
        WHERE m.project_id = ? ORDER BY m.rowid`).all(project_id);
      const named = latest.find(row => sameName(String(row.name)) === sameName(name));
      // 只和每份资料的最新版比：改回旧内容是一次真的改动
      const same = named?.sha256 === sha256 ? named : latest.find(row => row.sha256 === sha256);
      if (same) return {material_id: String(same.id), version: Number(same.latest), duplicate: true};

      const materialId = named ? String(named.id) : randomUUID();
      const version = named ? Number(named.latest) + 1 : 1;
      // 大小以第一次记的为准：为对不上而拒绝，等于让一个项目能挡住或试探别的项目
      db.prepare('INSERT INTO files (sha256, size) VALUES (?, ?) ON CONFLICT (sha256) DO NOTHING').run(sha256, size);
      db.prepare(`INSERT INTO materials (id, project_id, latest) VALUES (?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET latest = excluded.latest`).run(materialId, project_id, version);
      db.prepare(`INSERT INTO material_versions (material_id, version, sha256, name, rel_path, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(materialId, version, sha256, name, rel_path, actor.user_id, now.toISOString());
      return {material_id: materialId, version, duplicate: false};
    },
  },
  {
    name: 'setMaterialHidden', who: 'user', write: true, minRole: '成员',
    input: z.strictObject({project_id: id, material_id: id, hidden: z.boolean()}),
    projectOf: (_, input) => input.project_id,
    // 负责人标的只有负责人能取消；成员标的，哪个成员都能取消。负责人再标一次，就归负责人
    run(ctx, {project_id, material_id, hidden}) {
      const {db, role} = ctx;
      const material = db.prepare(`
        SELECT m.hidden, m.hidden_by, v.name FROM materials m
        JOIN material_versions v ON v.material_id = m.id AND v.version = m.latest
        WHERE m.id = ? AND m.project_id = ?`).get(material_id, project_id);
      if (!material) throw new ApiError('not_found', '这个项目里没有这份资料。');
      const byOwner = material.hidden === 1 && material.hidden_by === '负责人';
      if (!hidden && byOwner && role !== '负责人') {
        throw new ApiError('forbidden', '这份资料是负责人标的“不给 GPT 看”，只有负责人能取消。');
      }
      if (hidden ? byOwner || (material.hidden === 1 && role !== '负责人') : material.hidden === 0) return null; // 没有变化
      if (hidden) db.prepare('UPDATE materials SET hidden = 1, hidden_by = ? WHERE id = ?').run(role, material_id);
      else db.prepare('UPDATE materials SET hidden = 0 WHERE id = ?').run(material_id);
      addEvent(ctx, project_id, {kind: 'material', material_id, name: String(material.name), hidden});
      return null;
    },
  },
  {
    name: 'listMaterials', who: 'user', write: false, minRole: '只读',
    input: z.strictObject({project_id: id}),
    projectOf: (_, input) => input.project_id,
    run({db}, {project_id}) {
      const versions = db.prepare(`
        SELECT v.version, v.name, v.sha256, f.size, v.rel_path, v.created_by, v.created_at
        FROM material_versions v JOIN files f ON f.sha256 = v.sha256 WHERE v.material_id = ? ORDER BY v.version`);
      return db.prepare('SELECT id, hidden, hidden_by FROM materials WHERE project_id = ? ORDER BY rowid').all(project_id)
        .map(material => {
          const all = (versions.all(material.id) as any[])
            .map(item => ({...item, pages: pagesOf(db, String(material.id), item.version)}));
          const {name, version, sha256, rel_path} = all.at(-1)!;
          return {material_id: String(material.id), name, version, sha256, rel_path,
            hidden: material.hidden === 1,
            hidden_by_owner: material.hidden === 1 && material.hidden_by === '负责人', // 只有负责人能取消
            versions: all};
        });
    },
  },
];
