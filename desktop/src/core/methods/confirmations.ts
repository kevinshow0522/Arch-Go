import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {acknowledgedMaterials, conclusionState, currentRef, definitionOf, describeRef, describeStale, staleRefsOf, statusOf,
  versionAt} from '../basis.ts';
import type {Ref, Task} from '../basis.ts';
import {allCards, cardRow, cardState, decisionOf, fingerprintOf, itemsOf, latestMainline, mainlineOf, openCards, openItems,
  pointOf, reviewOf, showCard, titleOf, whyNotReady} from '../cards.ts';
import type {CardRow, Column, Point, ReviewItem} from '../cards.ts';
import {liveClaim} from '../claims.ts';
import type {Claim} from '../claims.ts';
import {ApiError} from '../errors.ts';
import type {Json} from '../errors.ts';
import {versionsBehind} from '../pages.ts';
import {hideMaterials} from '../result-schema.ts';
import type {Ctx, MethodDef} from '../service.ts';
import {checklistAnswers, refuseConfirmed, refuseMarks} from './results.ts';
import {claimTasks, endRun} from './runs.ts';

const text = z.string().trim().min(1);
const pointInput = z.strictObject({project_id: text, point_id: text});
const projectOfInput = (_: Ctx, input: {project_id: string}) => input.project_id;

const projectOfCard = (ctx: Ctx, input: {confirmation_id: string}) => {
  const row = ctx.db.prepare('SELECT project_id FROM confirmations WHERE id = ?').get(input.confirmation_id);
  return row ? String(row.project_id) : null;
};

function findPoint(ctx: Ctx, projectId: string, pointId: string): Point {
  const point = pointOf(ctx, projectId, pointId);
  if (!point) throw new ApiError('not_found', '这个项目里没有这个确认点。');
  return point;
}

const busy = (message: string, {name, run_id, expires_at}: Claim) => new ApiError('busy', message, {name, run_id, expires_at});

function refuseDecided(card: CardRow): void {
  if (card.status === 'open') return;
  if (card.status === 'outdated') throw new ApiError('blocked', '这张确认卡已经换成新的一张，请看新的那张。');
  throw new ApiError('blocked', '这张确认卡已经处理过，不用再点。', {status: card.status, decided_name: card.decided_by_name});
}

// 能决定的卡：没人处理过，内容和依据也没变。返回还拦着确认的原因
function decidable(ctx: Ctx, card: CardRow): string[] {
  refuseDecided(card);
  const {status, blockers} = cardState(ctx, card);
  if (status === 'outdated') throw new ApiError('changed', '卡片发出后，内容或依据又变了，请重新看过再决定。');
  return blockers;
}

// 复核的轮次绑的是确认点。已经退回的步骤没有交回的内容，不用复核
function reviewedPoint(ctx: Ctx): Point & {run_id: string} {
  const {db, actor} = ctx;
  if (actor.kind !== 'gpt' || actor.run_kind !== 'review') throw new ApiError('forbidden', '这个操作只能在复核时用。');
  const {point_id} = db.prepare('SELECT point_id FROM runs WHERE id = ?').get(actor.run_id)!;
  const point = findPoint(ctx, actor.project_id, String(point_id));
  return {...point, run_id: actor.run_id, steps: point.steps.filter(({task}) => task.submitted_version !== null)};
}

export function reviewCard(ctx: Ctx): Json {
  const {db} = ctx;
  const {project_id, point, steps} = reviewedPoint(ctx);
  return {
    project_name: String(db.prepare('SELECT name FROM projects WHERE id = ?').get(project_id)!.name),
    point: {id: point.id, title: point.title},
    steps: steps.map(({step, task}) => ({id: step.id, title: step.title, checklist: step.checklist,
      answers: checklistAnswers(db, task.id, task.submitted_version!)})),
  };
}

// 做这一版时授权的资料。GPT 做的，看那一轮用的授权；用户自己交的没有哪一轮，看那时最近的一份，那时还没有的看以后最近的一份。
// 用户改的，还算上原来那一版能用、改完仍然引用的：换过授权以后只改个错字，不该让复核看不到来源
function authorizedMaterials(db: DatabaseSync, task: Task, version: number): string[] {
  const key = {task: task.id, version};
  const idsIn = (row?: Record<string, unknown>): string[] => row ? JSON.parse(String(row.material_ids)) : [];
  const round = db.prepare(`
    SELECT a.material_ids FROM result_versions v JOIN runs r ON r.id = v.run_id JOIN authorizations a ON a.id = r.authorization_id
    WHERE v.task_id = :task AND v.version = :version`).get(key);
  if (round) return idsIn(round);
  const own = idsIn(db.prepare(`
    SELECT a.material_ids FROM result_versions v JOIN authorizations a ON a.project_id = :project
    WHERE v.task_id = :task AND v.version = :version AND EXISTS (SELECT 1 FROM json_each(a.step_ids) WHERE value = :step)
    ORDER BY a.created_at <= v.created_at DESC, a.rowid DESC LIMIT 1`).get({...key, project: task.project_id, step: task.step_id}));
  const {basis, edited_from} = versionAt(db, task.id, version);
  if (edited_from === null) return own;
  const earlier = authorizedMaterials(db, task, edited_from);
  return [...own, ...basis.filter(ref => ref.kind === 'material' && earlier.includes(ref.id)).map(ref => ref.id)];
}

// 复核能看到的资料和做交回的这一版时一样，去掉现在隐藏的
function visibleMaterials(db: DatabaseSync, task: Task): Set<string> {
  const ids = authorizedMaterials(db, task, task.submitted_version!);
  return new Set(ids.filter(id => db.prepare('SELECT 1 FROM materials WHERE id = ? AND hidden = 0').get(id)));
}

// 复核时能读的资料，同一份的几版挨着，新的在前。被复核的步骤里，有一步能用就能读；
// 能读的是这些步骤和它们改自的各版成果依据的、有人看过说不用改的各版，都没有的才读最新版
export function reviewMaterials(ctx: Ctx): Ref[] {
  const {project_id, steps} = reviewedPoint(ctx);
  const allowed = new Map<string, Map<number, Ref>>();
  for (const {task} of steps) {
    const mentioned = versionsBehind(ctx.db, task.id, task.submitted_version!);
    for (const id of visibleMaterials(ctx.db, task)) {
      const versions = allowed.get(id) ?? new Map();
      for (const ref of mentioned.filter(item => item.id === id)) versions.set(ref.version, ref);
      allowed.set(id, versions);
    }
  }
  return [...allowed].flatMap(([id, versions]) => versions.size ? [...versions.values()].sort((a, b) => b.version - a.version)
    : [currentRef(ctx, {kind: 'material', id, project_id})!]);
}

// 这一轮复核看的是哪个样子，用来在保存时发现中途变过
const rememberRead = (ctx: Ctx, runId: string, fingerprint: string) =>
  ctx.db.prepare('UPDATE runs SET basis = ? WHERE id = ?').run(JSON.stringify({fingerprint}), runId);

export const confirmationMethods: MethodDef[] = [
  {
    name: 'startReview', who: 'user', write: true, minRole: '成员',
    input: pointInput,
    projectOf: projectOfInput,
    run(ctx, {project_id, point_id}) {
      const {db, actor, now} = ctx;
      const point = findPoint(ctx, project_id, point_id);
      const tasks = point.steps.map(({task}) => task);
      const claim = tasks.map(task => liveClaim(ctx, task.id)).find(item => item !== null);
      if (claim) throw busy('要复核的步骤正有人在做或复核，请等这一轮结束。', claim);
      const missing = point.steps.filter(({task}) => statusOf(ctx, task) !== 'submitted').map(({step}) => `「${step.title}」还没有交回。`);
      if (missing.length || !tasks.length) {
        throw new ApiError('blocked', '还有步骤没有交回，现在不能复核。', {reasons: missing.length ? missing : whyNotReady(ctx, point)});
      }

      const runId = randomUUID();
      db.prepare(`INSERT INTO runs (id, project_id, task_id, point_id, kind, basis, user_id, started_at)
        VALUES (?, ?, ?, ?, 'review', '{}', ?, ?)`)
        .run(runId, project_id, tasks.at(-1)!.id, point_id, actor.user_id, now.toISOString());
      rememberRead(ctx, runId, fingerprintOf(ctx, point));
      return {run_id: runId, expires_at: claimTasks(ctx, runId, tasks.map(task => task.id))};
    },
  },
  {
    // 会记下这次读到的是哪个样子。和读工作卡一样不登记成写方法：重复调用不会出错
    name: 'gpt.read_results', who: 'gpt', write: false, minRole: null,
    input: z.strictObject({}),
    projectOf: () => null,
    run(ctx) {
      const {db} = ctx;
      const point = reviewedPoint(ctx);
      rememberRead(ctx, point.run_id, fingerprintOf(ctx, point));
      return point.steps.map(({step, task}) => {
        const version = task.submitted_version!;
        const row = db.prepare('SELECT origin, payload, basis FROM result_versions WHERE task_id = ? AND version = ?')
          .get(task.id, version)!;
        const allowed = visibleMaterials(db, task);
        const basis: Ref[] = JSON.parse(String(row.basis));
        const acknowledged = new Map(acknowledgedMaterials(db, task.id, version).map(ref => [ref.id, ref.version]));
        // 看过说不用改的资料，写明看的是哪一版，复核时才知道该翻哪几版
        const describe = (ref: Ref) => {
          const seen = ref.kind === 'material' ? acknowledged.get(ref.id) : undefined;
          return {...describeRef(ctx, ref), ...seen === undefined || seen === ref.version ? {} : {acknowledged_version: seen}};
        };
        return {
          step_id: step.id, title: step.title, version, origin: String(row.origin),
          result: hideMaterials(JSON.parse(String(row.payload)), allowed),
          basis: basis.map(ref => ref.kind === 'material' && !allowed.has(ref.id) ? {kind: ref.kind} : describe(ref)),
          stale: describeStale(ctx, staleRefsOf(ctx, task.id, version), allowed),
        };
      });
    },
  },
  {
    name: 'gpt.save_review', who: 'gpt', write: true, minRole: null,
    input: z.strictObject({items: z.array(z.strictObject({
      severity: z.enum(['必须改', '建议改', '提醒']), text, step_id: text.nullable()}))}),
    projectOf: () => null,
    run(ctx, {items}: {items: ReviewItem[]}) {
      const {db, actor, now} = ctx;
      refuseMarks({items});
      const point = reviewedPoint(ctx);
      const known = point.steps.map(({step}) => step.id);
      const problems = items.flatMap(({step_id}, index) =>
        step_id === null || known.includes(step_id) ? [] : [{at: `items[${index}].step_id`, reason: '这次复核里没有这一步'}]);
      if (problems.length) throw new ApiError('invalid', '复核意见里有写得不对的地方，没有保存。', {problems});

      const fingerprint = fingerprintOf(ctx, point);
      const read = JSON.parse(String(db.prepare('SELECT basis FROM runs WHERE id = ?').get(point.run_id)!.basis));
      if (read.fingerprint !== fingerprint) {
        throw new ApiError('changed', '复核时，成果用到的内容变了。请重新读成果，再保存意见。');
      }
      const steps = point.steps.map(({step, task}) => ({step_id: step.id, version: task.submitted_version}));
      db.prepare(`INSERT INTO run_notes (id, run_id, task_id, kind, payload, created_by, created_at)
        VALUES (?, ?, NULL, 'review', ?, ?, ?)`)
        .run(randomUUID(), point.run_id, JSON.stringify({fingerprint, steps, items}), actor.user_id, now.toISOString());
      endRun(ctx, point.run_id, '复核完了');
      return null;
    },
  },
  {
    name: 'requestConfirmation', who: 'user', write: true, minRole: '成员',
    input: pointInput,
    projectOf: projectOfInput,
    run(ctx, {project_id, point_id}) {
      const {db, actor, now} = ctx;
      const point = findPoint(ctx, project_id, point_id);
      const reasons = whyNotReady(ctx, point);
      if (reasons.length) throw new ApiError('blocked', '还有内容没准备好，现在不能请人确认。', {reasons});
      const items = itemsOf(point);
      if (items.every(item => conclusionState(ctx, project_id, item.conclusion) === '已确认')) {
        throw new ApiError('blocked', '这些内容已经确认过，没有要再确认的。');
      }

      const fingerprint = fingerprintOf(ctx, point);
      const earlier = openCards(db, project_id).find(card => card.point_id === point_id);
      if (earlier?.fingerprint === fingerprint) return {confirmation_id: earlier.id};
      if (earlier) db.prepare("UPDATE confirmations SET status = 'outdated' WHERE id = ?").run(earlier.id);
      const id = randomUUID();
      db.prepare(`INSERT INTO confirmations (id, project_id, point_id, fingerprint, items, status, requested_by, requested_at)
        VALUES (?, ?, ?, ?, ?, 'open', ?, ?)`)
        .run(id, project_id, point_id, fingerprint, JSON.stringify(items), actor.user_id, now.toISOString());
      return {confirmation_id: id};
    },
  },
  {
    name: 'getConfirmation', who: 'user', write: false, minRole: '只读',
    input: z.strictObject({confirmation_id: text}),
    projectOf: projectOfCard,
    run: (ctx, {confirmation_id}) => showCard(ctx, cardRow(ctx.db, confirmation_id)),
  },
  {
    name: 'listConfirmations', who: 'user', write: false, minRole: '只读',
    input: z.strictObject({project_id: text}),
    projectOf: projectOfInput,
    run(ctx, {project_id}) {
      const def = definitionOf(ctx, project_id);
      const known = new Map<string, boolean>();
      return allCards(ctx.db, project_id).map(card => ({
        confirmation_id: card.id, point_id: card.point_id, title: titleOf(def, card), status: cardState(ctx, card, known).status,
        conclusions: card.items.map(item => item.conclusion),
        ...decisionOf(card),
      }));
    },
  },
  {
    name: 'confirm', who: 'user', write: true, minRole: '负责人',
    input: z.strictObject({confirmation_id: text, review_id: text.nullable()}), // review_id 照抄看到的卡片
    projectOf: projectOfCard,
    run(ctx, {confirmation_id, review_id}) {
      const {db, actor, now} = ctx;
      const card = cardRow(db, confirmation_id);
      const reasons = decidable(ctx, card);
      if (reviewOf(db, card).review_id !== review_id) {
        throw new ApiError('changed', '卡片打开后又有了新的复核意见，请看过再确认。');
      }
      if (reasons.length) throw new ApiError('blocked', '现在还不能确认，请先处理列出的问题。', {reasons});
      const at = now.toISOString();
      db.prepare(`UPDATE confirmations SET status = 'confirmed', decided_by = ?, decided_name = ?, decided_at = ?, review_id = ?,
        open_items = ? WHERE id = ?`)
        .run(actor.user_id, actor.name, at, review_id, JSON.stringify(openItems(ctx, card)), card.id);

      const {def} = pointOf(ctx, card.project_id, card.point_id)!;
      const written = Object.entries(mainlineOf(db, def, card.items))
        .map(([column, value]) => [column, {...value, confirmation_id: card.id}]);
      if (!written.length) return {mainline_version: null};
      const before = latestMainline(db, card.project_id);
      db.prepare(`INSERT INTO mainline_versions (project_id, version, columns, confirmation_id, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`)
        .run(card.project_id, before.version + 1, JSON.stringify({...before.columns, ...Object.fromEntries(written)}), card.id,
          actor.user_id, at);
      return {mainline_version: before.version + 1};
    },
  },
  {
    name: 'returnConfirmation', who: 'user', write: true, minRole: '负责人',
    input: z.strictObject({confirmation_id: text, reason: text,
      step_ids: z.array(text).min(1).transform(list => [...new Set(list)])}),
    projectOf: projectOfCard,
    run(ctx, {confirmation_id, reason, step_ids}: {confirmation_id: string; reason: string; step_ids: string[]}) {
      const {db, actor, now} = ctx;
      const card = cardRow(db, confirmation_id);
      decidable(ctx, card); // 不能确认的卡，照样可以退回
      const openNow = JSON.stringify(openItems(ctx, card)); // 要在改步骤之前算
      const point = pointOf(ctx, card.project_id, card.point_id)!;
      const unknown = step_ids.filter(id => !point.steps.some(({step}) => step.id === id));
      if (unknown.length) throw new ApiError('invalid', '只能退回这张卡上的步骤。', {step_ids: unknown});
      for (const {step, task} of point.steps.filter(item => step_ids.includes(item.step.id))) {
        refuseConfirmed(ctx, card.project_id, step); // 同一步的别的结论可能在另一张卡上确认过
        const claim = liveClaim(ctx, task.id);
        if (claim?.kind === 'work') throw busy('这一步正有人在重做，请等这一轮结束，或者先停下再退回。', claim);
        const left = db.prepare('SELECT run_id FROM claims WHERE task_id = ?').get(task.id);
        if (left) endRun(ctx, String(left.run_id), '已退回'); // 正在复核的也不用再看了
        db.prepare("UPDATE tasks SET status = 'returned', submitted_version = NULL, returned_reason = ? WHERE id = ?")
          .run(reason, task.id);
      }
      db.prepare(`UPDATE confirmations SET status = 'returned', decided_by = ?, decided_name = ?, decided_at = ?, reason = ?,
        review_id = ?, open_items = ?, returned_steps = ? WHERE id = ?`)
        .run(actor.user_id, actor.name, now.toISOString(), reason, reviewOf(db, card).review_id, openNow, JSON.stringify(step_ids),
          card.id);
      return null;
    },
  },
  {
    name: 'withdrawConfirmation', who: 'user', write: true, minRole: '负责人',
    input: z.strictObject({confirmation_id: text, reason: text}),
    projectOf: projectOfCard,
    run(ctx, {confirmation_id, reason}) {
      const {db, actor, now} = ctx;
      const card = cardRow(db, confirmation_id);
      if (card.status === 'open') throw new ApiError('blocked', '这张确认卡还没有确认，不用撤回。');
      if (card.status !== 'confirmed') refuseDecided(card);
      // 后来补做了按需的步骤，会再确认一次；这时撤回旧的不会有任何变化
      const later = db.prepare(`SELECT id FROM confirmations WHERE project_id = ? AND point_id = ? AND status = 'confirmed'
        AND rowid > (SELECT rowid FROM confirmations WHERE id = ?) ORDER BY rowid DESC LIMIT 1`)
        .get(card.project_id, card.point_id, card.id);
      if (later) throw new ApiError('blocked', '这些内容后来又确认过一次，请撤回最近那一次。', {confirmation_id: String(later.id)});
      db.prepare("UPDATE confirmations SET status = 'withdrawn', withdrawn_by = ?, withdrawn_at = ?, withdrawn_reason = ? WHERE id = ?")
        .run(actor.user_id, now.toISOString(), reason, card.id);
      return null;
    },
  },
  {
    name: 'getMainline', who: 'user', write: false, minRole: '只读',
    input: z.strictObject({project_id: text, version: z.int().positive().optional()}),
    projectOf: projectOfInput,
    run({db}, {project_id, version}) {
      const wanted = version ?? latestMainline(db, project_id).version;
      if (wanted === 0) return {version: null, columns: {}};
      const row = db.prepare('SELECT columns FROM mainline_versions WHERE project_id = ? AND version = ?').get(project_id, wanted);
      if (!row) throw new ApiError('not_found', '没有这一版主线卡。');
      const columns: Record<string, Column> = JSON.parse(String(row.columns));
      const statusOf = (id: string) => db.prepare('SELECT status FROM confirmations WHERE id = ?').get(id)!.status;
      return {version: wanted, columns: Object.fromEntries(Object.entries(columns).map(([column, value]) =>
        [column, {...value, withdrawn: statusOf(value.confirmation_id) === 'withdrawn'}]))};
    },
  },
];
