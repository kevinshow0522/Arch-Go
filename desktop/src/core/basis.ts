import {createHash} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {liveClaim} from './claims.ts';
import type {Json} from './errors.ts';
import {upstream} from './module-definition.ts';
import type {ResolvedDef, StepDef} from './module-definition.ts';
import {citedPlaces} from './result-schema.ts';
import type {Result, Source} from './result-schema.ts';
import type {Ctx} from './service.ts';

// 有没有人在做要看时间，所以现状都按 now 来算
export type Read = Pick<Ctx, 'db' | 'now' | 'definitions'>;
export type Ref = {
  kind: 'material' | 'result' | 'conclusion' | 'answer' | 'parent';
  id: string; // 资料、任务、问题的编号；结论和上级结论用结论编号
  project_id: string; // parent 类记的是上级项目
  version: number;
  digest: string;
};
type RefKey = Pick<Ref, 'kind' | 'id' | 'project_id'>;
export type StaleRef = {ref: Ref; reason: '有新版' | '已撤回确认' | '上游已退回' | '上游不做了' | '上游还没交回' | '上游要重看';
  cited_at: string[]};
export type ConclusionState = '没有' | '已交回' | '已确认' | '已撤回确认';
export type Task = {id: string; project_id: string; step_id: string; submitted_version: number | null;
  status: 'todo' | 'running' | 'waiting' | 'paused' | 'submitted' | 'returned'; // 要看现在的状态，用 statusOf
  returned_reason: string | null}; // 退回后一直留着，交回时才清掉

// 键排好序的 JSON，内容相同就得到同样的文字
function canonical(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}

export function digest(value: Json): string {
  return createHash('sha256').update(canonical(value)).digest('hex');
}

// 查一次进度要用几十遍，所以同一次调用里只读一遍
export function definitionOf({db, definitions}: Pick<Ctx, 'db' | 'definitions'>, projectId: string): ResolvedDef {
  const known = definitions?.get(projectId);
  if (known) return known;
  const definition = JSON.parse(String(db.prepare('SELECT definition FROM projects WHERE id = ?').get(projectId)!.definition));
  definitions?.set(projectId, definition);
  return definition;
}

const TASK = 'SELECT id, project_id, step_id, status, submitted_version, returned_reason FROM tasks';

export function taskOf(db: DatabaseSync, projectId: string, stepId: string): Task | null {
  return (db.prepare(`${TASK} WHERE project_id = ? AND step_id = ?`).get(projectId, stepId) ?? null) as Task | null;
}

function writerOf(ctx: Read, projectId: string, conclusion: string): Task | null {
  const step = definitionOf(ctx, projectId).steps.find(item => item.concludes.includes(conclusion));
  return step ? taskOf(ctx.db, projectId, step.id) : null;
}

// 这条依据是哪个任务做出来的；资料和回答不是任务做的
function producerOf(ctx: Read, ref: RefKey): Task | null {
  if (ref.kind === 'result') return (ctx.db.prepare(`${TASK} WHERE id = ?`).get(ref.id) ?? null) as Task | null;
  if (ref.kind === 'conclusion' || ref.kind === 'parent') return writerOf(ctx, ref.project_id, ref.id);
  return null;
}

// 一版成果，和它记下的依据、写明跳过的内容。edited_from 是用户改的哪一版，不是改出来的就是 null
export function versionAt(db: DatabaseSync, taskId: string, version: number):
  {result: Result; basis: Ref[]; waived: string[]; edited_from: number | null} {
  const row = db.prepare('SELECT payload, basis, waived, edited_from FROM result_versions WHERE task_id = ? AND version = ?')
    .get(taskId, version)!;
  return {result: JSON.parse(String(row.payload)), basis: JSON.parse(String(row.basis)), waived: JSON.parse(String(row.waived)),
    edited_from: row.edited_from as number | null};
}

function submittedPayload(db: DatabaseSync, task: Task): any {
  if (task.submitted_version === null) return null;
  return versionAt(db, task.id, task.submitted_version).result;
}

const conclusionIn = (payload: any, id: string): Json =>
  payload?.conclusions && Object.hasOwn(payload.conclusions, id) ? payload.conclusions[id] : null;

// 上游的成果或结论现在交回的内容；资料和回答不归这里管
export function submittedContent(ctx: Read, ref: RefKey): {version: number; content: Json} | null {
  const task = producerOf(ctx, ref);
  const payload = task && submittedPayload(ctx.db, task);
  const content = ref.kind === 'result' ? payload : conclusionIn(payload, ref.id);
  return content === null ? null : {version: task!.submitted_version!, content};
}

// 同一条依据现在是哪一版；现在没有就是 null
export function currentRef(ctx: Read, ref: RefKey): Ref | null {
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
  const submitted = submittedContent(ctx, ref);
  return submitted && at(submitted.version, digest(submitted.content));
}

export function conclusionState(ctx: Read, projectId: string, id: string): ConclusionState {
  const {db} = ctx;
  const task = writerOf(ctx, projectId, id);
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

// 别的项目要用这条结论时，它现在有什么不行；已确认又不用重看才是 null
export function conclusionTrouble(ctx: Read, projectId: string, id: string): Exclude<ConclusionState, '已确认'> | '需要重看' | null {
  const state = conclusionState(ctx, projectId, id);
  if (state !== '已确认') return state;
  return staleRefs(ctx, writerOf(ctx, projectId, id)!.id).length ? '需要重看' : null;
}

export type Authorization = {id: string; material_ids: string[]; waived: string[]};

export function readAuthorization(row: Record<string, unknown>): Authorization {
  return {id: String(row.id), material_ids: JSON.parse(String(row.material_ids)), waived: JSON.parse(String(row.waived))};
}

// 还要用户回答的问题，q 是 questions
const OPEN_QUESTION = `q.closed_at IS NULL AND NOT EXISTS (SELECT 1 FROM answer_versions a WHERE a.question_id = q.id)`;

export const hasOpenQuestion = (db: DatabaseSync, taskId: string) =>
  !!db.prepare(`SELECT 1 FROM questions q WHERE q.task_id = ? AND ${OPEN_QUESTION}`).get(taskId);

// 没做的按需步骤：没存过成果，没有没回答的问题，现在也没人在做。写明不做以前存的成果不算。
// 写明不做以后又问过的，只要问题没关掉就算又开始了，答没答都一样；什么时候关掉见 endRun。
// 不看任务状态：过期的一轮还没清掉时，状态还是“正在做”
export function neverStarted(ctx: Read, taskId: string, step: StepDef): boolean {
  return !step.required && !ctx.db.prepare(`
    SELECT 1 FROM result_versions WHERE task_id = :task
      AND version > (SELECT coalesce(max(version), 0) FROM step_drops WHERE task_id = :task)
    UNION ALL SELECT 1 FROM questions q WHERE q.task_id = :task AND (${OPEN_QUESTION}
      OR q.closed_at IS NULL AND EXISTS (SELECT 1 FROM step_drops WHERE task_id = :task))
    UNION ALL SELECT 1 FROM claims c JOIN runs r ON r.id = c.run_id
      WHERE c.task_id = :task AND c.expires_at > :now AND r.ended_at IS NULL`).get({task: taskId, now: ctx.now.toISOString()});
}

// 写明过不做，之后没有再存过成果
export const emptySinceDrop = (db: DatabaseSync, taskId: string) =>
  !!db.prepare('SELECT 1 FROM step_drops WHERE task_id = ? AND version = ?').get(taskId, latestVersion(db, taskId));

export type Drop = {user_id: string; name: string; at: string; reason: string};

// 负责人写明不做这一步的记录。又开始做或又存了成果，就不算了
export function dropOf(ctx: Read, task: Task): Drop | null {
  const row = ctx.db.prepare(`
    SELECT d.created_by AS user_id, u.name, d.created_at AS at, d.reason FROM step_drops d JOIN users u ON u.id = d.created_by
    WHERE d.task_id = ? ORDER BY d.rowid DESC LIMIT 1`).get(task.id);
  if (!row) return null;
  const step = definitionOf(ctx, task.project_id).steps.find(item => item.id === task.step_id)!;
  return neverStarted(ctx, task.id, step) ? {...row} as Drop : null;
}

// 没人在做的任务该是什么状态。重做时什么都没存，就还是原来交回的那一版
export function idleStatus(ctx: Read, taskId: string): Task['status'] {
  const {db} = ctx;
  const {project_id, step_id, submitted_version} = db.prepare(`${TASK} WHERE id = ?`).get(taskId) as Task;
  if (submitted_version !== null && submitted_version === latestVersion(db, taskId)) return 'submitted';
  const step = definitionOf(ctx, project_id).steps.find(item => item.id === step_id)!;
  if (neverStarted(ctx, taskId, step)) return 'todo';
  return hasOpenQuestion(db, taskId) ? 'waiting' : 'paused';
}

// 任务现在的状态。一轮过期以后不会马上改库里的状态，所以不能直接看 task.status
export function statusOf(ctx: Read, task: Task): Task['status'] {
  const inRound = task.status === 'running' || task.status === 'waiting';
  return inRound && !liveClaim(ctx, task.id) ? idleStatus(ctx, task.id) : task.status;
}

export function parentInputs(db: DatabaseSync, projectId: string, step: StepDef): {id: string; project_id: string}[] {
  if (!step.inputs.from_parent) return [];
  return db.prepare('SELECT conclusion, parent_id FROM project_inputs WHERE project_id = ? ORDER BY rowid').all(projectId)
    .map(row => ({id: String(row.conclusion), project_id: String(row.parent_id)}));
}

// 这一步要用的上游，去掉写明跳过的和没做的按需步骤。去掉一步，它写的结论也一起去掉
export function neededBy(ctx: Read, projectId: string, step: StepDef, waived: string[]) {
  const {steps} = definitionOf(ctx, projectId);
  const skipped = (id: string) => waived.includes(id)
    || neverStarted(ctx, taskOf(ctx.db, projectId, id)!.id, steps.find(item => item.id === id)!);
  const listed = step.inputs.conclusions.map(item => item.id);
  const before = upstream(new Map(steps.map(item => [item.id, item])), step.id);
  return {
    // 紧接着的上一步，和隔了几步、但用到它的表的。
    // 列了它的结论，就只用这几条，不算用了整份成果；用了它的表就算，不然表改了没人知道
    steps: steps.filter(item => before.has(item.id) && !skipped(item.id)).flatMap(item => {
      const usesTable = step.inputs.tables.some(table => Object.hasOwn(item.output.tables, table));
      if (!usesTable && !step.after.includes(item.id)) return [];
      return [{step: item, whole: usesTable || !item.concludes.some(id => listed.includes(id))}];
    }),
    conclusions: step.inputs.conclusions
      .map(item => ({...item, writer: steps.find(other => other.concludes.includes(item.id))!.id}))
      .filter(item => !waived.includes(item.id) && !skipped(item.writer)),
    parents: parentInputs(ctx.db, projectId, step).filter(item => !waived.includes(item.id)),
  };
}

// basis_acks.ref_key 的写法
export const refKey = (ref: RefKey) => `${ref.kind}:${ref.id}`;
export const isUpstream = (ref: RefKey) => ref.kind !== 'material' && ref.kind !== 'answer';

function upstreamKeys(ctx: Read, projectId: string, step: StepDef, waived: string[]): RefKey[] {
  const needed = neededBy(ctx, projectId, step, waived);
  return [
    ...needed.steps.filter(item => item.whole)
      .map(item => ({kind: 'result' as const, id: taskOf(ctx.db, projectId, item.step.id)!.id, project_id: projectId})),
    ...needed.conclusions.map(item => ({kind: 'conclusion' as const, id: item.id, project_id: projectId})),
    ...needed.parents.map(item => ({kind: 'parent' as const, ...item})),
  ];
}

// 这一步要用、现在已经交回的上游
export function currentUpstream(ctx: Read, projectId: string, step: StepDef, waived: string[]): Ref[] {
  return upstreamKeys(ctx, projectId, step, waived).map(key => currentRef(ctx, key)).filter(ref => ref !== null);
}

// 这一步现在能用的全部依据；还没交回的上游、还没回答的问题不在里面
export function availableRefs(ctx: Read, projectId: string, step: StepDef, waived: string[], materialIds: string[]): Ref[] {
  const questions = ctx.db.prepare('SELECT id FROM questions WHERE project_id = ? ORDER BY rowid').all(projectId);
  const keys: RefKey[] = [
    ...materialIds.map(id => ({kind: 'material' as const, id, project_id: projectId})),
    ...questions.map(row => ({kind: 'answer' as const, id: String(row.id), project_id: projectId})),
  ];
  return [...currentUpstream(ctx, projectId, step, waived), ...keys.map(key => currentRef(ctx, key)).filter(ref => ref !== null)];
}

export function freezeBasis(ctx: Read, taskId: string, authorizationId: string): Ref[] {
  const {db} = ctx;
  const {project_id, step_id} = db.prepare(`${TASK} WHERE id = ?`).get(taskId) as Task;
  const step = definitionOf(ctx, project_id).steps.find(item => item.id === step_id)!;
  const {material_ids, waived} = readAuthorization(db.prepare('SELECT * FROM authorizations WHERE id = ?').get(authorizationId)!);
  const visible = db.prepare('SELECT 1 FROM materials WHERE id = ? AND hidden = 0');
  return availableRefs(ctx, project_id, step, waived, material_ids.filter(id => visible.get(id)));
}

// conclusionTrouble 的几种情况怎么说，前面接“上级项目里”或“上级项目的结论「…」”
export const TROUBLE = {没有: '还没有交回', 已交回: '还没有确认', 已撤回确认: '确认已撤回', 需要重看: '需要重看'};

// 做到一半时还缺的上游。从没交回过的按需步骤不算：中途有人开做，不该拦住正在做的
export function absentUpstream(ctx: Read, projectId: string, step: StepDef, waived: string[]) {
  return upstreamKeys(ctx, projectId, step, waived).filter(key => !currentRef(ctx, key)).flatMap(key => {
    const producer = producerOf(ctx, key)!;
    const {required} = definitionOf(ctx, producer.project_id).steps.find(item => item.id === producer.step_id)!;
    if (!required && producer.returned_reason === null) return [];
    return [{id: key.kind === 'result' ? producer.step_id : key.id, reason: key.kind === 'parent' ? `上级项目里${TROUBLE.没有}` : '还没交回'}];
  });
}

export type RefChange = {ref: Ref; change: '有新版' | '没有了' | '新增'};

export function changesBetween(before: Ref[], after: Ref[]): RefChange[] {
  const old = new Map(before.map(ref => [refKey(ref), ref]));
  const left = new Set(after.map(refKey));
  return [
    ...after.flatMap((ref): RefChange[] => {
      const earlier = old.get(refKey(ref));
      if (!earlier) return [{ref, change: '新增'}];
      return earlier.digest === ref.digest ? [] : [{ref, change: '有新版'}];
    }),
    ...before.filter(ref => !left.has(refKey(ref))).map((ref): RefChange => ({ref, change: '没有了'})),
  ];
}

// 给人和 GPT 看的写法。用到整份成果时，编号写步骤的，和来源里的写法一致
export function describeRef(ctx: Read, ref: Ref): {kind: Ref['kind']; id: string; name: string; version: number} {
  const {db} = ctx;
  const {kind, id, version} = ref;
  if (kind === 'material') {
    const row = db.prepare('SELECT name FROM material_versions WHERE material_id = ? AND version = ?').get(id, version)!;
    return {kind, id, name: String(row.name), version};
  }
  if (kind === 'answer') {
    const row = db.prepare("SELECT payload ->> 'question' AS name FROM questions WHERE id = ?").get(id)!;
    return {kind, id, name: String(row.name), version};
  }
  if (kind !== 'result') return {kind, id, name: id, version};
  const {project_id, step_id} = producerOf(ctx, ref)!;
  const {title} = definitionOf(ctx, project_id).steps.find(step => step.id === step_id)!;
  return {kind, id: step_id, name: title, version};
}

// 一条来源对应哪些依据。只写了结论编号，看不出是本项目的还是上级带下来的，两种都算
function sourceKeys(db: DatabaseSync, projectId: string, source: Source): string[] {
  if ('material_id' in source) return [`material:${source.material_id}`];
  if ('question_id' in source) return [`answer:${source.question_id}`];
  if ('conclusion' in source) return [`conclusion:${source.conclusion}`, `parent:${source.conclusion}`];
  const task = taskOf(db, projectId, source.step);
  return task ? [`result:${task.id}`] : [];
}

// 成果里每个写了来源的位置，和它对应的依据
export function citations(ctx: Read, projectId: string, result: Result): {at: string; source: Source; keys: string[]}[] {
  return citedPlaces(result).flatMap(({at, source}) =>
    source ? [{at, source, keys: sourceKeys(ctx.db, projectId, source)}] : []);
}

// 用了整份成果，其中任何一条结论被撤回都算
function withdrawn(ctx: Read, ref: Ref, producer: Task): boolean {
  const ids = ref.kind !== 'result' ? [ref.id]
    : definitionOf(ctx, producer.project_id).steps.find(step => step.id === producer.step_id)!.concludes;
  return ids.some(id => conclusionState(ctx, producer.project_id, id) === '已撤回确认');
}

export function latestVersion(db: DatabaseSync, taskId: string): number {
  return Number(db.prepare('SELECT coalesce(max(version), 0) AS version FROM result_versions WHERE task_id = ?').get(taskId)!.version);
}

// 平时看的是哪一版：交回的那一版，没交回就看最新一版
export function shownVersion(ctx: Read, taskId: string): number | null {
  const row = ctx.db.prepare(`
    SELECT coalesce(submitted_version, (SELECT max(version) FROM result_versions WHERE task_id = tasks.id)) AS version
    FROM tasks WHERE id = ?`).get(taskId);
  return row?.version == null ? null : Number(row.version);
}

// 用现状和成果记下的依据比，看 shownVersion 那一版；写明不做的步骤不用看。已经算过的任务记在 known 里
export function staleRefs(ctx: Read, taskId: string, known = new Map<string, StaleRef[]>()): StaleRef[] {
  const earlier = known.get(taskId);
  if (earlier) return earlier;
  const version = shownVersion(ctx, taskId);
  const dropped = dropOf(ctx, ctx.db.prepare(`${TASK} WHERE id = ?`).get(taskId) as Task);
  const stale = version === null || dropped ? [] : staleRefsOf(ctx, taskId, version, known);
  known.set(taskId, stale);
  return stale;
}

// 有人对现在这一版点过“看过，不用改”
const isAcknowledged = (ctx: Read, taskId: string, version: number, current: Ref) => !!ctx.db.prepare(
  'SELECT 1 FROM basis_acks WHERE task_id = ? AND result_version = ? AND ref_key = ? AND digest = ?')
  .get(taskId, version, refKey(current), current.digest);

// 在成果的这一版上点过“看过，不用改”的资料，当时看的是哪一版。库里记的是内容，同样内容的取点的时候最新的
export function acknowledgedMaterials(db: DatabaseSync, taskId: string, version: number): Ref[] {
  return db.prepare(`
    SELECT 'material' AS kind, m.id, m.project_id, max(v.version) AS version, a.digest
    FROM basis_acks a JOIN material_versions v ON a.ref_key = 'material:' || v.material_id AND v.sha256 = a.digest
      AND v.created_at <= a.created_at
    JOIN materials m ON m.id = v.material_id
    WHERE a.task_id = ? AND a.result_version = ? GROUP BY a.ref_key, a.digest ORDER BY v.version`)
    .all(taskId, version).map(row => ({...row}) as Ref);
}

// 成果的这一版提到了资料的哪几版：依据里记的，和看过说不用改的
export const materialVersions = (db: DatabaseSync, taskId: string, version: number): Ref[] =>
  [...versionAt(db, taskId, version).basis.filter(ref => ref.kind === 'material'), ...acknowledgedMaterials(db, taskId, version)];

// 要用的上游在这一版存好以后才交回，所以没记进依据
function lateUpstream(ctx: Read, taskId: string, version: number): Ref[] {
  const {project_id, step_id} = ctx.db.prepare(`${TASK} WHERE id = ?`).get(taskId) as Task;
  const step = definitionOf(ctx, project_id).steps.find(item => item.id === step_id)!;
  const {basis, waived} = versionAt(ctx.db, taskId, version);
  const recorded = new Set(basis.map(refKey));
  return currentUpstream(ctx, project_id, step, waived).filter(ref => !recorded.has(refKey(ref)));
}

// 其中还没人看过的
export const unseenUpstream = (ctx: Read, taskId: string, version: number): Ref[] =>
  lateUpstream(ctx, taskId, version).filter(ref => !isAcknowledged(ctx, taskId, version, ref));

// 这一版里已经过期的依据，去掉在 seenOn 那一版上点过“看过，不用改”的。上游改过又撤回确认的也算：等它重新确认，仍然要重看
export function outdatedRefs(ctx: Read, taskId: string, version: number, seenOn = version): Ref[] {
  return versionAt(ctx.db, taskId, version).basis.filter(ref => {
    const current = currentRef(ctx, ref);
    return current !== null && current.digest !== ref.digest && !isAcknowledged(ctx, taskId, seenOn, current);
  });
}

export function staleRefsOf(ctx: Read, taskId: string, version: number, known = new Map<string, StaleRef[]>()): StaleRef[] {
  const {db} = ctx;
  const {result, basis} = versionAt(db, taskId, version);
  const late = lateUpstream(ctx, taskId, version);

  const reasonFor = (ref: Ref): StaleRef['reason'] | null => {
    const producer = producerOf(ctx, ref);
    if (producer) {
      if (producer.submitted_version === null) {
        if (producer.returned_reason !== null) return '上游已退回';
        return dropOf(ctx, producer) ? '上游不做了' : '上游还没交回';
      }
      if (withdrawn(ctx, ref, producer)) return '已撤回确认';
    }
    const current = currentRef(ctx, ref);
    if (!current) return '有新版'; // 上游重新交回时去掉了这条结论
    const differs = late.includes(ref) || current.digest !== ref.digest;
    if (differs && !isAcknowledged(ctx, taskId, version, current)) return '有新版';
    return producer && staleRefs(ctx, producer.id, known).length ? '上游要重看' : null;
  };

  const stale = [...basis, ...late].flatMap(ref => {
    const reason = reasonFor(ref);
    return reason ? [{ref, reason}] : [];
  });
  if (!stale.length) return [];
  const {project_id} = db.prepare('SELECT project_id FROM tasks WHERE id = ?').get(taskId)!;
  const cited = citations(ctx, String(project_id), result);
  return stale.map(({ref, reason}) =>
    ({ref, reason, cited_at: cited.filter(item => item.keys.includes(refKey(ref))).map(item => item.at)}));
}

// version 是成果当时用的那一版，current_version 是现在的，现在没有就是 null。
// 给 GPT 看时传 allowed，是它能看的资料；别的只说哪里过期了，不说是哪一份
export const describeStale = (ctx: Read, stale: StaleRef[], allowed?: Set<string>) =>
  stale.map(({ref, reason, cited_at}) => {
    const hidden = allowed !== undefined && ref.kind === 'material' && !allowed.has(ref.id);
    return {...hidden ? {} : {...describeRef(ctx, ref), current_version: currentRef(ctx, ref)?.version ?? null}, reason, cited_at};
  });
