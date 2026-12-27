import {createHash} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import type {Json} from './errors.ts';
import type {ResolvedDef, StepDef} from './module-definition.ts';
import type {Ctx} from './service.ts';

export type Ref = {
  kind: 'material' | 'result' | 'conclusion' | 'answer' | 'parent';
  id: string; // 资料、任务、问题的编号；结论和上级结论用结论编号
  project_id: string; // parent 类记的是上级项目
  version: number;
  digest: string;
};
type RefKey = Pick<Ref, 'kind' | 'id' | 'project_id'>;
export type StaleRef = {ref: Ref; reason: '有新版' | '已撤回确认' | '上游已退回' | '上游要重看'; cited_at: string[]};
export type ConclusionState = '没有' | '已交回' | '已确认' | '已撤回确认';
export type Task = {id: string; project_id: string; step_id: string; status: string; submitted_version: number | null};

// 键排好序的 JSON，内容相同就得到同样的文字
function canonical(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}

export function digest(value: Json): string {
  return createHash('sha256').update(canonical(value)).digest('hex');
}

export function definitionOf(db: DatabaseSync, projectId: string): ResolvedDef {
  return JSON.parse(String(db.prepare('SELECT definition FROM projects WHERE id = ?').get(projectId)!.definition));
}

const TASK = 'SELECT id, project_id, step_id, status, submitted_version FROM tasks';

export function taskOf(db: DatabaseSync, projectId: string, stepId: string): Task | null {
  return (db.prepare(`${TASK} WHERE project_id = ? AND step_id = ?`).get(projectId, stepId) ?? null) as Task | null;
}

function writerOf(db: DatabaseSync, projectId: string, conclusion: string): Task | null {
  const step = definitionOf(db, projectId).steps.find(item => item.concludes.includes(conclusion));
  return step ? taskOf(db, projectId, step.id) : null;
}

// 这条依据是哪个任务做出来的；资料和回答不是任务做的
function producerOf(db: DatabaseSync, ref: RefKey): Task | null {
  if (ref.kind === 'result') return (db.prepare(`${TASK} WHERE id = ?`).get(ref.id) ?? null) as Task | null;
  if (ref.kind === 'conclusion' || ref.kind === 'parent') return writerOf(db, ref.project_id, ref.id);
  return null;
}

function submittedPayload(db: DatabaseSync, task: Task): any {
  if (task.submitted_version === null) return null;
  return JSON.parse(String(db.prepare('SELECT payload FROM result_versions WHERE task_id = ? AND version = ?')
    .get(task.id, task.submitted_version)!.payload));
}

const conclusionIn = (payload: any, id: string): Json =>
  payload?.conclusions && Object.hasOwn(payload.conclusions, id) ? payload.conclusions[id] : null;

// 同一条依据现在是哪一版；现在没有就是 null
export function currentRef(ctx: Pick<Ctx, 'db'>, ref: RefKey): Ref | null {
  const {db} = ctx;
  const at = (version: unknown, sha256: string): Ref =>
    ({kind: ref.kind, id: ref.id, project_id: ref.project_id, version: Number(version), digest: sha256});
  if (ref.kind === 'material') {
    const row = db.prepare(`
      SELECT v.version, v.sha256 FROM materials m
      JOIN material_versions v ON v.material_id = m.id AND v.version = m.latest
      WHERE m.id = ? AND m.project_id = ?`).get(ref.id, ref.project_id);
    return row ? at(row.version, String(row.sha256)) : null;
  }
  if (ref.kind === 'answer') {
    const row = db.prepare(`
      SELECT a.version, a.payload FROM answer_versions a JOIN questions q ON q.id = a.question_id
      WHERE q.id = ? AND q.project_id = ? ORDER BY a.version DESC LIMIT 1`).get(ref.id, ref.project_id);
    return row ? at(row.version, digest(JSON.parse(String(row.payload)))) : null;
  }
  const task = producerOf(db, ref);
  const payload = task && submittedPayload(db, task);
  const content = ref.kind === 'result' ? payload : conclusionIn(payload, ref.id);
  return content === null ? null : at(task!.submitted_version, digest(content));
}

export function conclusionState(ctx: Pick<Ctx, 'db'>, projectId: string, id: string): ConclusionState {
  const {db} = ctx;
  const task = writerOf(db, projectId, id);
  if (!task || conclusionIn(submittedPayload(db, task), id) === null) return '没有';
  // 只看有了决定的：撤回后又发了新卡、还没点确认，仍然是已撤回
  const decided = db.prepare(`
    SELECT c.status FROM confirmations c, json_each(c.items) item
    WHERE c.project_id = ? AND c.status IN ('confirmed', 'withdrawn') AND item.value ->> 'conclusion' = ?
      AND item.value ->> 'task_id' = ? AND item.value ->> 'version' = ?
    ORDER BY c.rowid DESC LIMIT 1`).get(projectId, id, task.id, task.submitted_version);
  if (!decided) return '已交回';
  return decided.status === 'confirmed' ? '已确认' : '已撤回确认';
}

export type Authorization = {id: string; material_ids: string[]; waived: string[]};

export function readAuthorization(row: Record<string, unknown>): Authorization {
  return {id: String(row.id), material_ids: JSON.parse(String(row.material_ids)), waived: JSON.parse(String(row.waived))};
}

// 这一步要用的上游，去掉写明跳过的和没做的按需步骤。去掉一步，它写的结论也一起去掉
export function neededBy(ctx: Pick<Ctx, 'db'>, projectId: string, step: StepDef, waived: string[]) {
  const {steps} = definitionOf(ctx.db, projectId);
  const skipped = (id: string) => waived.includes(id)
    || (!steps.find(item => item.id === id)!.required && taskOf(ctx.db, projectId, id)!.status === 'todo');
  const listed = step.inputs.conclusions.map(item => item.id);
  const parents = step.inputs.from_parent
    ? ctx.db.prepare('SELECT conclusion AS id, parent_id FROM project_inputs WHERE project_id = ? ORDER BY rowid').all(projectId)
    : [];
  return {
    steps: step.after.filter(id => !skipped(id)).map(id => {
      const upstream = steps.find(item => item.id === id)!;
      // 列了它的结论，就只用这几条，不算用了整份成果
      return {step: upstream, whole: !upstream.concludes.some(item => listed.includes(item))};
    }),
    conclusions: step.inputs.conclusions
      .map(item => ({...item, writer: steps.find(other => other.concludes.includes(item.id))!.id}))
      .filter(item => !waived.includes(item.id) && !skipped(item.writer)),
    parents: parents.map(row => ({id: String(row.id), project_id: String(row.parent_id)}))
      .filter(item => !waived.includes(item.id)),
  };
}

// 现在还没交回的上游不记
export function freezeBasis(ctx: Pick<Ctx, 'db'>, taskId: string, authorizationId: string): Ref[] {
  const {db} = ctx;
  const {project_id, step_id} = db.prepare(`${TASK} WHERE id = ?`).get(taskId) as Task;
  const step = definitionOf(db, project_id).steps.find(item => item.id === step_id)!;
  const {material_ids, waived} = readAuthorization(db.prepare('SELECT * FROM authorizations WHERE id = ?').get(authorizationId)!);
  const needed = neededBy(ctx, project_id, step, waived);
  const visible = db.prepare('SELECT 1 FROM materials WHERE id = ? AND hidden = 0');
  const keys: RefKey[] = [
    ...needed.steps.filter(item => item.whole)
      .map(item => ({kind: 'result' as const, id: taskOf(db, project_id, item.step.id)!.id, project_id})),
    ...needed.conclusions.map(item => ({kind: 'conclusion' as const, id: item.id, project_id})),
    ...needed.parents.map(item => ({kind: 'parent' as const, ...item})),
    ...material_ids.filter(id => visible.get(id)).map(id => ({kind: 'material' as const, id, project_id})),
  ];
  return keys.map(key => currentRef(ctx, key)).filter(ref => ref !== null);
}

// basis_acks.ref_key 的写法
export const refKey = (ref: RefKey) => `${ref.kind}:${ref.id}`;

// 用了整份成果，其中任何一条结论被撤回都算
function withdrawn(ctx: Pick<Ctx, 'db'>, ref: Ref, producer: Task): boolean {
  const ids = ref.kind !== 'result' ? [ref.id]
    : definitionOf(ctx.db, producer.project_id).steps.find(step => step.id === producer.step_id)!.concludes;
  return ids.some(id => conclusionState(ctx, producer.project_id, id) === '已撤回确认');
}

// 用现状和成果记下的依据比；看交回的那一版，没交回就看最新一版。已经算过的任务记在 known 里
export function staleRefs(ctx: Pick<Ctx, 'db'>, taskId: string, known = new Map<string, StaleRef[]>()): StaleRef[] {
  const earlier = known.get(taskId);
  if (earlier) return earlier;
  const {db} = ctx;
  const result = db.prepare(`
    SELECT r.version, r.basis FROM result_versions r JOIN tasks t ON t.id = r.task_id
    WHERE t.id = ? AND (t.submitted_version IS NULL OR r.version = t.submitted_version)
    ORDER BY r.version DESC LIMIT 1`).get(taskId);
  const basis: Ref[] = result ? JSON.parse(String(result.basis)) : [];
  const acknowledged = db.prepare(
    'SELECT 1 FROM basis_acks WHERE task_id = ? AND result_version = ? AND ref_key = ? AND digest = ?');

  const reasonFor = (ref: Ref): StaleRef['reason'] | null => {
    const producer = producerOf(db, ref);
    if (producer) {
      if (producer.submitted_version === null) return '上游已退回';
      if (withdrawn(ctx, ref, producer)) return '已撤回确认';
    }
    const current = currentRef(ctx, ref);
    if (!current) return '有新版'; // 上游重新交回时去掉了这条结论
    if (current.digest !== ref.digest && !acknowledged.get(taskId, result!.version, refKey(ref), current.digest)) return '有新版';
    return producer && staleRefs(ctx, producer.id, known).length ? '上游要重看' : null;
  };

  const stale = basis.flatMap(ref => {
    const reason = reasonFor(ref);
    return reason ? [{ref, reason, cited_at: []}] : [];
  });
  known.set(taskId, stale);
  return stale;
}
