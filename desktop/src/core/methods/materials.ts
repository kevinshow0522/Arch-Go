import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {safeRecordFile} from '../../../../workflow/kigaga-workflow-v0.3/src/workflow-records.mjs';
import {ApiError} from '../errors.ts';
import type {MethodDef} from '../service.ts';

const id = z.string().min(1);
const fileName = z.string().min(1).refine(name => !/[\/\\\p{Cc}]/u.test(name) && name !== '.' && name !== '..');
const materialPath = z.string()
  .refine(value => safeRecordFile(value))
  .transform(value => value.replaceAll('\\', '/'))
  .refine(value => value.startsWith('项目资料/') && !value.split('/').includes(''));
// Windows 上文件名不分大小写，同一个字还可能有两种编码写法
const sameName = (name: string) => name.normalize('NFC').toLowerCase();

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
      const file = db.prepare('SELECT size FROM files WHERE sha256 = ?').get(sha256);
      if (file && file.size !== size) throw new ApiError('invalid', '这个文件的大小和以前登记的对不上，请重新导入。');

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
      if (!file) db.prepare('INSERT INTO files (sha256, size) VALUES (?, ?)').run(sha256, size);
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
    run({db}, {project_id, material_id, hidden}) {
      const changed = db.prepare('UPDATE materials SET hidden = ? WHERE id = ? AND project_id = ?')
        .run(hidden ? 1 : 0, material_id, project_id);
      if (!changed.changes) throw new ApiError('not_found', '这个项目里没有这份资料。');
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
      return db.prepare('SELECT id, hidden FROM materials WHERE project_id = ? ORDER BY rowid').all(project_id)
        .map(material => {
          const all = versions.all(material.id) as any[];
          const {name, version, sha256, rel_path} = all.at(-1)!;
          return {material_id: String(material.id), name, version, sha256, rel_path,
            hidden: material.hidden === 1, versions: all};
        });
    },
  },
];
