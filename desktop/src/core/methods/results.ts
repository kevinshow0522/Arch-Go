import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {absentUpstream, availableRefs, citations, conclusionState, currentRef, definitionOf, describeRef, describeStale, dropOf,
  hasOpenQuestion, idleStatus, isUpstream, latestVersion, outdatedRefs, refKey, shownVersion, staleRefs, staleRefsOf, statusOf,
  unseenUpstream, versionAt} from '../basis.ts';
import type {Ref, StaleRef, Task} from '../basis.ts';
import {cardState, openCards, titleOf} from '../cards.ts';
import {liveClaim} from '../claims.ts';
import type {Claim} from '../claims.ts';
import {ApiError} from '../errors.ts';
import type {Json} from '../errors.ts';
import type {ResolvedDef, StepDef} from '../module-definition.ts';
import {pagesBeyond, readingIn, versionsBehind} from '../pages.ts';
import {checkMarks, missingParts, resultSchema, wrongParts} from '../result-schema.ts';
import type {Problem, Result} from '../result-schema.ts';
import type {Ctx, MethodDef} from '../service.ts';
import {endExpired, endRun, findTask, latestAuthorization} from './runs.ts';

const text = z.string().trim().min(1);
const stepInput = {project_id: text, step_id: text};

export const stepOf = (def: ResolvedDef, stepId: string): StepDef => def.steps.find(step => step.id === stepId)!;

export function addVersion(ctx: Ctx, taskId: string, origin: 'gpt' | 'user' | 'external',
  {result, basis, waived, edited_from = null, computed_by = null}:
    {result: Result; basis: Ref[]; waived: string[]; edited_from?: number | null; computed_by?: Json}): number {
  const {db, actor, now} = ctx;
  const version = latestVersion(db, taskId) + 1;
  db.prepare(`INSERT INTO result_versions (task_id, version, run_id, origin, payload, basis, waived, created_by, created_at,
    edited_from, computed_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(taskId, version, actor.kind === 'gpt' ? actor.run_id : null, origin, JSON.stringify(result), JSON.stringify(basis),
      JSON.stringify(waived), actor.user_id, now.toISOString(), edited_from, computed_by === null ? null : JSON.stringify(computed_by));
  return version;
}

// 先结束占着它的那一轮，占用也跟着放开
export function markSubmitted(ctx: Ctx, taskId: string, version: number): void {
  const claim = ctx.db.prepare('SELECT run_id FROM claims WHERE task_id = ?').get(taskId);
  if (claim) endRun(ctx, String(claim.run_id), '已交回');
  ctx.db.prepare("UPDATE tasks SET status = 'submitted', submitted_version = ?, returned_reason = NULL WHERE id = ?")
    .run(version, taskId);
}

const isConfirmed = (ctx: Ctx, projectId: string, step: StepDef) =>
  step.concludes.some(id => conclusionState(ctx, projectId, id) === '已确认');

export function refuseConfirmed(ctx: Ctx, projectId: string, step: StepDef): void {
  if (isConfirmed(ctx, projectId, step)) throw new ApiError('blocked', '这一步的结论已经确认，要改请先撤回确认。');
}

export function refuseAbsent(ctx: Ctx, projectId: string, step: StepDef, waived: string[]): void {
  const missing = absentUpstream(ctx, projectId, step, waived);
  if (missing.length) throw new ApiError('blocked', '前面还有没交回的内容，这一步现在不能保存或交回。', {missing});
}

const badResult = (message: string, problems: Problem[]) => new ApiError('invalid', message, {problems});

export function refuseIncomplete(result: Result, step: StepDef, def: ResolvedDef): void {
  const problems = missingParts(result, step, def.confirm_points);
  if (problems.length) throw badResult('成果还不完整，不能交回。', problems);
}

// 来源不在 available 里的，都不能用
export function wrongContent(
  ctx: Ctx, projectId: string, step: StepDef, def: ResolvedDef, result: Result, available: Ref[],
): Problem[] {
  const usable = new Set(available.map(refKey));
  const unknown = citations(ctx, projectId, result).filter(item => !item.keys.some(key => usable.has(key)));
  return [
    ...unknown.map(({at, source}) => ({
      at: `${at}.source`,
      reason: 'material_id' in source ? '没有这份资料，或者这一步不能用它'
        : 'question_id' in source ? '没有这个问题，或者还没有回答' : '这一步没有用到这项上游内容',
    })),
    ...ctx.actor.kind === 'gpt' ? checkMarks(result) : [],
    ...wrongParts(result, step, def.confirm_points),
  ];
}

export function refuseWrong(problems: Problem[]): void {
  if (problems.length) throw badResult('成果里有写得不对的地方，没有保存。', problems);
}

// 成果由 wrongContent 查，GPT 写的别的文字用这个查
export function refuseMarks(input: Json): void {
  const problems = checkMarks(input);
  if (problems.length) throw new ApiError('invalid', '只有人能标 ✔，请换个写法。', {problems});
}

// 成果记下的依据：全部上游，加上实际引用到的资料和回答
export function basisFor(ctx: Ctx, projectId: string, result: Result, available: Ref[]): Ref[] {
  const cited = new Set(citations(ctx, projectId, result).flatMap(item => item.keys));
  return available.filter(ref => isUpstream(ref) || cited.has(refKey(ref)));
}

type Question = {question_id: string; step_id: string; question: string; options: string[]; affects: string;
  asked_at: string; answer: string | null};

// 不用再答的不在里面
export function questionsOf(db: DatabaseSync, projectId: string): Question[] {
  return db.prepare(`
    SELECT q.id, t.step_id, q.payload, q.created_at,
      (SELECT payload ->> 'answer' FROM answer_versions WHERE question_id = q.id ORDER BY version DESC LIMIT 1) AS answer
    FROM questions q JOIN tasks t ON t.id = q.task_id WHERE q.project_id = ? AND (q.closed_at IS NULL OR answer IS NOT NULL)
    ORDER BY q.rowid`).all(projectId)
    .map(row => ({question_id: String(row.id), step_id: String(row.step_id), ...JSON.parse(String(row.payload)),
      asked_at: String(row.created_at), answer: row.answer === null ? null : String(row.answer)}));
}

// 现在要用户回答的。已交回和已退回的步骤不等这个回答；重做时会再列出来
export const questionsToAnswer = (ctx: Ctx, projectId: string): Question[] =>
  questionsOf(ctx.db, projectId).filter(item => item.answer === null
    && !['submitted', 'returned'].includes(statusOf(ctx, findTask(ctx.db, projectId, item.step_id))));

// GPT 交回这一版时对验收清单的回答；用户自己交的没有
export function checklistAnswers(db: DatabaseSync, taskId: string, version: number): Json {
  const row = db.prepare(`
    SELECT payload FROM run_notes WHERE task_id = ? AND kind = 'submission' AND payload ->> 'version' = ?`).get(taskId, version);
  return row ? JSON.parse(String(row.payload)).answers : null;
}

type State = '还没做' | '正在做' | '等你' | '停下了' | '做完了' | '需要重看' | '已退回';

function stateOf(status: Task['status'], asking: boolean, stale: StaleRef[]): State {
  if (status === 'returned') return '已退回';
  if (status === 'submitted') return stale.length ? '需要重看' : '做完了';
  if (asking) return '等你';
  if (status === 'running') return '正在做';
  return status === 'todo' ? '还没做' : '停下了';
}

// “看过，不用改”认的一条变化
type Seen = Pick<Ref, 'kind' | 'id'> & {current_version: number | null};

const showClaim = ({run_id, user_id, name, expires_at}: Claim) => ({run_id, user_id, name, expires_at});

type Saving = {project_id: string; step_id: string; expected_version: number}; // expected_version 是看到的最新一版，还没有成果就是 0

// 人交的、软件算的，存以前都要查：没有人在做，结论没有确认，也没有别人刚存的新的一版
export function openToSave(ctx: Ctx, {project_id, step_id, expected_version}: Saving): {task: Task; def: ResolvedDef; step: StepDef} {
  const {db} = ctx;
  const task = findTask(db, project_id, step_id);
  const def = definitionOf(ctx, project_id);
  const step = stepOf(def, step_id);
  const claim = liveClaim(ctx, task.id);
  if (claim) throw new ApiError('busy', '这一步正有人在做或复核，请等这一轮结束，或者先停下再改。', showClaim(claim));
  endExpired(ctx, task.id); // 要在存新的一版之前，那一轮存没存过成果才看得准
  refuseConfirmed(ctx, project_id, step);
  const latest = latestVersion(db, task.id);
  if (latest !== expected_version) {
    throw new ApiError('changed', '这一步的成果已经有了更新的一版，请看过再改。', {latest_version: latest});
  }
  return {task, def, step};
}

export const resultMethods: MethodDef[] = [
  {
    name: 'answerQuestion', who: 'user', write: true, minRole: '成员',
    input: z.strictObject({question_id: text, answer: text}),
    projectOf(ctx, {question_id}) {
      const question = ctx.db.prepare('SELECT project_id FROM questions WHERE id = ?').get(question_id);
      return question ? String(question.project_id) : null;
    },
    run(ctx, {question_id, answer}) {
      const {db, actor, now} = ctx;
      const {version} = db.prepare('SELECT count(*) + 1 AS version FROM answer_versions WHERE question_id = ?').get(question_id)!;
      db.prepare('INSERT INTO answer_versions (question_id, version, payload, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(question_id, version, JSON.stringify({answer}), actor.user_id, now.toISOString());
      const taskId = String(db.prepare('SELECT task_id FROM questions WHERE id = ?').get(question_id)!.task_id);
      if (!hasOpenQuestion(db, taskId)) {
        db.prepare("UPDATE tasks SET status = ? WHERE id = ? AND status = 'waiting'")
          .run(liveClaim(ctx, taskId) ? 'running' : idleStatus(ctx, taskId), taskId);
      }
      return {version: Number(version)};
    },
  },
  {
    name: 'saveUserResult', who: 'user', write: true, minRole: '成员',
    input: z.strictObject({...stepInput, expected_version: z.int().nonnegative(),
      result: resultSchema, origin: z.enum(['user', 'external'])}),
    projectOf: (_, input) => input.project_id,
    run(ctx, {project_id, step_id, expected_version, result, origin}) {
      const {db} = ctx;
      const {task, def, step} = openToSave(ctx, {project_id, step_id, expected_version});

      // 用户改的是显示给他的那一版，写明的跳过跟着它；没有那一版，或者重新登记，才看最近的授权
      const shown = origin === 'user' ? shownVersion(ctx, task.id) : null;
      const waived = shown !== null ? versionAt(db, task.id, shown).waived
        : latestAuthorization(db, project_id, step_id)?.waived ?? [];
      if (origin === 'user') refuseAbsent(ctx, project_id, step, waived);
      const materials = db.prepare('SELECT id FROM materials WHERE project_id = ?').all(project_id).map(row => String(row.id));
      const available = availableRefs(ctx, project_id, step, waived, materials);
      // 改错字不等于看过变化：已经过期的依据照旧记着，后来才交回的上游照旧不记，要消掉只能点“看过，不用改”或让 GPT 重做一轮并交回。
      // 和“看过，不用改”一样，先看显示给用户的那一版，不是没交回的新草稿
      const old = shown === null ? [] : outdatedRefs(ctx, task.id, shown);
      // 用户也可能是照着那份新草稿改的，所以它用过的也要看，在显示的那一版上点过“看过”的不算
      const draft = shown === null ? [] : outdatedRefs(ctx, task.id, expected_version, shown);
      const kept = [...old, ...draft.filter(ref => !old.some(other => refKey(other) === refKey(ref)))];
      const unseen = shown === null ? [] : unseenUpstream(ctx, task.id, shown);
      refuseWrong([
        ...wrongContent(ctx, project_id, step, def, result, available),
        ...missingParts(result, step, def.confirm_points),
        // 页码可能是照旧版写的，也可能是照新版或新草稿改的，合得上一版就行
        ...pagesBeyond(ctx, result, [...available, ...shown === null ? [] : versionsBehind(db, task.id, shown)]),
      ]);
      const pending = new Set([...kept, ...unseen].map(refKey));
      const basis = basisFor(ctx, project_id, result, available).filter(ref => !pending.has(refKey(ref)));
      const version = addVersion(ctx, task.id, origin, {result, basis: [...kept, ...basis], waived, edited_from: shown});
      markSubmitted(ctx, task.id, version);
      return {version};
    },
  },
  {
    name: 'readResult', who: 'user', write: false, minRole: '只读',
    input: z.strictObject({...stepInput, version: z.int().positive().optional()}),
    projectOf: (_, input) => input.project_id,
    run(ctx, {project_id, step_id, version}) {
      const {db} = ctx;
      const task = findTask(db, project_id, step_id);
      const row = db.prepare(`
        SELECT r.*, u.name FROM result_versions r JOIN users u ON u.id = r.created_by WHERE r.task_id = ? AND r.version = ?`)
        .get(task.id, version ?? shownVersion(ctx, task.id));
      if (!row) throw new ApiError('not_found', version ? '没有这一版成果。' : '这一步还没有成果。');
      const basis: Ref[] = JSON.parse(String(row.basis));
      const computed = JSON.parse(row.computed_by as string);
      return {
        step_id, version: Number(row.version), latest_version: latestVersion(db, task.id), submitted_version: task.submitted_version,
        origin: String(row.origin),
        computed_by: computed && {name: computed.name, version: computed.version}, // 哪个算法的哪一版，不是软件算的就是 null
        author: {user_id: String(row.created_by), name: String(row.name)},
        created_at: String(row.created_at),
        result: JSON.parse(String(row.payload)),
        answers: checklistAnswers(db, task.id, Number(row.version)),
        basis: basis.map(ref => describeRef(ctx, ref)),
        stale: describeStale(ctx, staleRefsOf(ctx, task.id, Number(row.version))),
      };
    },
  },
  {
    name: 'getProgress', who: 'user', write: false, minRole: '只读',
    input: z.strictObject({project_id: text}),
    projectOf: (_, input) => input.project_id,
    run(ctx, {project_id}) {
      const {db} = ctx;
      const def = definitionOf(ctx, project_id);
      const open = questionsToAnswer(ctx, project_id);
      const known = new Map<string, StaleRef[]>();
      const confirmed = new Map<string, boolean>();
      const steps = def.steps.map(step => {
        const task = findTask(db, project_id, step.id);
        const claim = liveClaim(ctx, task.id);
        const working = claim?.kind === 'work' ? showClaim(claim) : null;
        const stale = staleRefs(ctx, task.id, known);
        return {
          step_id: step.id, title: step.title,
          state: stateOf(statusOf(ctx, task), open.some(item => item.step_id === step.id), stale),
          working, reading: claim && working ? readingIn(db, claim.run_id) : null,
          reviewing: claim?.kind === 'review' ? showClaim(claim) : null,
          version: task.submitted_version, latest_version: latestVersion(db, task.id) || null,
          returned_reason: task.returned_reason,
          dropped: dropOf(ctx, task),
          conclusions: step.concludes.map(id => ({id, state: conclusionState(ctx, project_id, id)})),
          stale: describeStale(ctx, stale),
        };
      });
      return {
        steps,
        todo: [
          ...open.map(({answer: _, ...item}) => ({kind: 'question', ...item})),
          ...openCards(db, project_id).flatMap(card => {
            const {status, blockers} = cardState(ctx, card, confirmed);
            return status !== 'open' ? [] : [{kind: 'confirmation', confirmation_id: card.id, point_id: card.point_id,
              title: titleOf(def, card), requested_at: card.requested_at,
              can_confirm: !blockers.length}];
          }),
        ],
      };
    },
  },
  {
    // 开始过的按需步骤又决定不做了。以后和没做过一样，存过的成果只作为历史留着
    name: 'dropStep', who: 'user', write: true, minRole: '负责人',
    input: z.strictObject({...stepInput, reason: text}),
    projectOf: (_, input) => input.project_id,
    run(ctx, {project_id, step_id, reason}) {
      const {db, actor, now} = ctx;
      const task = findTask(db, project_id, step_id);
      const step = stepOf(definitionOf(ctx, project_id), step_id);
      if (step.required) throw new ApiError('invalid', '这一步是必做的，不能写成不做。只有按需的步骤可以。');
      const claim = liveClaim(ctx, task.id);
      if (claim) throw new ApiError('busy', '这一步正有人在做或复核，请等这一轮结束，或者先停下。', showClaim(claim));
      if (isConfirmed(ctx, project_id, step)) throw new ApiError('blocked', '这一步的结论已经确认，要改成不做，请先撤回确认。');
      endExpired(ctx, task.id);
      const at = now.toISOString();
      db.prepare('INSERT INTO step_drops (id, task_id, version, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(randomUUID(), task.id, latestVersion(db, task.id), reason, actor.user_id, at);
      db.prepare("UPDATE tasks SET status = 'todo', submitted_version = NULL, returned_reason = NULL WHERE id = ?").run(task.id);
      db.prepare('UPDATE questions SET closed_at = ? WHERE task_id = ?').run(at, task.id);
      return null;
    },
  },
  {
    name: 'acknowledgeChanges', who: 'user', write: true, minRole: '成员',
    // version 是显示的成果是第几版，seen 照抄显示的“有新版”那几条，说明看的是哪个样子
    input: z.strictObject({...stepInput, version: z.int().positive(), note: text, seen: z.array(z.strictObject({
      kind: z.enum(['material', 'result', 'conclusion', 'answer', 'parent']), id: text,
      current_version: z.int().positive().nullable()}))}),
    projectOf: (_, input) => input.project_id,
    run(ctx, {project_id, step_id, version, note, seen}:
      {project_id: string; step_id: string; version: number; note: string; seen: Seen[]}) {
      const {db, actor, now, role} = ctx;
      const task = findTask(db, project_id, step_id);
      if (role !== '负责人' && isConfirmed(ctx, project_id, stepOf(definitionOf(ctx, project_id), step_id))) {
        throw new ApiError('forbidden', '这一步的结论已经确认，只有负责人能决定不用改。');
      }
      const stale = staleRefs(ctx, task.id);
      const shown = shownVersion(ctx, task.id);
      if (shown !== null && shown !== version) {
        throw new ApiError('changed', '你看过以后，这一步的成果有了更新的一版，请看过再点。',
          {version: shown, stale: describeStale(ctx, stale)});
      }
      const updated = stale.filter(item => item.reason === '有新版');
      const current = updated.map(item => currentRef(ctx, item.ref)).filter(ref => ref !== null);
      if (!current.length) throw new ApiError('blocked', '没有可以点“看过，不用改”的变化。');
      const present = describeStale(ctx, updated) as Seen[];
      const same = seen.length === present.length && present.every(item => seen.some(other =>
        other.kind === item.kind && other.id === item.id && other.current_version === item.current_version));
      if (!same) throw new ApiError('changed', '你看过以后，用到的内容又变了，请看过现在的变化再点。', {stale: describeStale(ctx, stale)});
      const add = db.prepare(`INSERT INTO basis_acks (task_id, result_version, ref_key, digest, note, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`);
      for (const ref of current) add.run(task.id, version, refKey(ref), ref.digest, note, actor.user_id, now.toISOString());
      return null;
    },
  },
];
