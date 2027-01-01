import type {DatabaseSync} from 'node:sqlite';
import {describeRef, materialVersions, versionAt} from './basis.ts';
import type {Read, Ref} from './basis.ts';
import {citedPlaces} from './result-schema.ts';
import type {Problem, Result} from './result-schema.ts';

export type Unit = '页' | '张' | '工作表' | '段';
export type Pages = {state: '已读' | '扫描件' | '未读' | '读不了'; unit: Unit | null; count: number | null};

// 这一版有多少页。按资料和版本记，不按文件内容记，不然一个项目能试出别的项目有没有同一份文件
export function pagesOf(db: DatabaseSync, materialId: string, version: number): Pages | null {
  const row = db.prepare('SELECT state, unit, count FROM material_pages WHERE material_id = ? AND version = ?').get(materialId, version);
  return row ? {...row} as Pages : null;
}

export const unitWord = (unit: Unit) => unit === '工作表' ? '张工作表' : unit;

// 接在资料名或“第几版”后面
export const howMany = (unit: Unit, count: number) => count === 0 ? '里没有可以看的内容' : `只有 ${count} ${unitWord(unit)}`;

// 成果引用的页有没有超出页数。refs 是它提到的资料的各版，有一版有这一页、或者还不知道页数，就不算错
export function pagesBeyond(ctx: Read, result: Result, refs: Ref[]): Problem[] {
  const {db} = ctx;
  return citedPlaces(result).flatMap(({at, source}) => {
    if (!source || !('material_id' in source) || source.page === null) return [];
    const {material_id: id, page} = source;
    const cited = new Map(refs.filter(ref => ref.kind === 'material' && ref.id === id).map(ref => [ref.version, ref]));
    const versions = [...cited.keys()].sort((a, b) => a - b);
    const short = versions.flatMap(version => {
      const pages = pagesOf(db, id, version);
      return pages?.unit && pages.count !== null && page > pages.count ? [{version, text: howMany(pages.unit, pages.count)}] : [];
    });
    if (!short.length || short.length < versions.length) return [];
    const {name} = describeRef(ctx, cited.get(versions.at(-1)!)!);
    const onlyOne = db.prepare('SELECT latest FROM materials WHERE id = ?').get(id)!.latest === 1; // 只有一版的，不用说是第几版
    return [{at, reason: `「${name}」${short.map(({version, text}) => `${onlyOne ? '' : `第 ${version} 版`}${text}`).join('，')}`}];
  });
}

// 这一步的成果可能引用了资料的哪几版：从 shown 最初改自的那一版到最新一版，各版提到的都算。
// 用户改成果时查页码、复核时翻原文，都看这几版
export function versionsBehind(db: DatabaseSync, taskId: string, shown: number): Ref[] {
  const {edited_from} = versionAt(db, taskId, shown);
  if (edited_from !== null) return versionsBehind(db, taskId, edited_from);
  return db.prepare('SELECT version FROM result_versions WHERE task_id = ? AND version >= ?').all(taskId, shown)
    .flatMap(row => materialVersions(db, taskId, Number(row.version)));
}

// 这一轮最近看的是哪份资料的哪一页，没读到的不算。看过以后又存了草稿或提了问，就不算正在看了
export function readingIn(db: DatabaseSync, runId: string): {name: string; page: number | null; at: string} | null {
  const row = db.prepare(`
    SELECT v.name, l.last_page AS page, l.created_at AS at
    FROM read_log l JOIN material_versions v ON v.material_id = l.material_id AND v.version = l.version
    WHERE l.run_id = :run AND l.failure IS NULL
      AND NOT EXISTS (SELECT 1 FROM result_versions WHERE run_id = :run AND created_at >= l.created_at)
      AND NOT EXISTS (SELECT 1 FROM questions WHERE run_id = :run AND created_at >= l.created_at)
    ORDER BY l.rowid DESC LIMIT 1`).get({run: runId});
  return row ? {...row} as any : null;
}
