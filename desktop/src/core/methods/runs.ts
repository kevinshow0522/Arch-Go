import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {conclusionState, definitionOf, freezeBasis, neededBy, neverStarted, readAuthorization, staleRefs, taskOf} from '../basis.ts';
import type {Authorization, Task} from '../basis.ts';
import {ApiError} from '../errors.ts';
import type {StepDef} from '../module-definition.ts';
import type {Ctx, MethodDef} from '../service.ts';

export const CLAIM_TTL_MS = 15 * 60_000;
const EXPIRED = '占用过期';

export type Claim = {run_id: string; kind: 'work' | 'review'; user_id: string; name: string; expires_at: string};

// 过期的占用等于没有占用。过期不会马上写进库，所以判断有没有人在做，只能用这个函数
export function liveClaim(ctx: Pick<Ctx, 'db' | 'now'>, taskId: string): Claim | null {
  return (ctx.db.prepare(`
    SELECT c.run_id, r.kind, c.user_id, u.name, c.expires_at
    FROM claims c JOIN runs r ON r.id = c.run_id JOIN users u ON u.id = c.user_id
    WHERE c.task_id = ? AND c.expires_at > ? AND r.ended_at IS NULL`)
    .get(taskId, ctx.now.toISOString()) ?? null) as Claim | null;
}

function isLive(db: DatabaseSync, runId: string, now: Date): boolean {
  return !!db.prepare(`SELECT 1 FROM runs r JOIN claims c ON c.run_id = r.id
    WHERE r.id = ? AND r.ended_at IS NULL AND c.expires_at > ?`).get(runId, now.toISOString());
}

// 结束一轮，放开它占的所有任务。每次用凭证都会查这一轮还在不在，所以凭证也随之作废。
// 已经结束的不再改；早就过期的，原因记为过期。
// 做包的任务改为“停下了”，还有没答的问题就仍是“等你”；交回时由交回的方法再改成已交回。
// 按需的步骤什么都没存就结束，当作没做过
export function endRun(ctx: Pick<Ctx, 'db' | 'now'>, runId: string, reason: string): void {
  const {db, now} = ctx;
  const run = db.prepare('SELECT kind, task_id FROM runs WHERE id = ? AND ended_at IS NULL').get(runId);
  if (!run) return;
  db.prepare('UPDATE runs SET ended_at = ?, end_reason = ? WHERE id = ?')
    .run(now.toISOString(), isLive(db, runId, now) ? reason : EXPIRED, runId);
  db.prepare('DELETE FROM claims WHERE run_id = ?').run(runId);
  if (run.kind === 'work') db.prepare('UPDATE tasks SET status = ? WHERE id = ?').run(idleStatus(ctx, String(run.task_id)), run.task_id);
}

// 没人在做、也没交回的任务该是什么状态
export function idleStatus(ctx: Pick<Ctx, 'db' | 'now'>, taskId: string): 'todo' | 'waiting' | 'paused' {
  const {project_id, step_id} = ctx.db.prepare('SELECT project_id, step_id FROM tasks WHERE id = ?').get(taskId)!;
  const step = definitionOf(ctx.db, String(project_id)).steps.find(item => item.id === step_id)!;
  if (neverStarted(ctx, taskId, step)) return 'todo';
  return ctx.db.prepare(`SELECT 1 FROM questions q WHERE q.task_id = ?
    AND NOT EXISTS (SELECT 1 FROM answer_versions a WHERE a.question_id = q.id)`).get(taskId) ? 'waiting' : 'paused';
}

// 有动静就重新计时，返回新的到期时间
export function renewClaims(ctx: Pick<Ctx, 'db' | 'now'>, runId: string): string {
  const expires = new Date(ctx.now.getTime() + CLAIM_TTL_MS).toISOString();
  ctx.db.prepare('UPDATE claims SET expires_at = ? WHERE run_id = ?').run(expires, runId);
  return expires;
}

// 给这一轮占住这些任务，返回到期时间。先要查过没有人在占：这时还留着的占用，都是过期的
export function claimTasks(ctx: Pick<Ctx, 'db' | 'now' | 'actor'>, runId: string, taskIds: string[]): string {
  const {db, now, actor} = ctx;
  const expires = new Date(now.getTime() + CLAIM_TTL_MS).toISOString();
  for (const taskId of taskIds) {
    const expired = db.prepare('SELECT run_id FROM claims WHERE task_id = ?').get(taskId);
    if (expired) endRun(ctx, String(expired.run_id), EXPIRED);
    db.prepare('INSERT INTO claims (task_id, run_id, user_id, expires_at) VALUES (?, ?, ?, ?)')
      .run(taskId, runId, actor.user_id, expires);
  }
  return expires;
}

// 这一轮已经不算数时该怎么说；还在进行就返回 null
export function whyOver(db: DatabaseSync, runId: string, now: Date): ApiError | null {
  if (isLive(db, runId, now)) return null;
  const run = db.prepare('SELECT kind, ended_at, end_reason FROM runs WHERE id = ?').get(runId)!;
  const expired = run.ended_at === null || run.end_reason === EXPIRED;
  if (run.kind === 'review') {
    return new ApiError('forbidden', expired ? '这一轮复核已经结束，因为有一段时间没有动静。要复核请重新开始。'
      : '这一轮复核已经结束。要再复核请重新开始。');
  }
  return new ApiError('forbidden', expired
    ? '这一轮已经结束，因为有一段时间没有动静。草稿还在，点“继续”就能接着做。'
    : '这一轮已经结束，不能再写了。草稿还在，要接着做请重新开始这一步。');
}

const text = z.string().trim().min(1);
const ids = z.array(z.string().min(1)).transform(list => [...new Set(list)]);
const runInput = z.strictObject({run_id: text});
const stepInput = z.strictObject({project_id: text, step_id: text});

const projectOfRun = (ctx: Ctx, input: {run_id: string}) => {
  const run = ctx.db.prepare('SELECT project_id FROM runs WHERE id = ?').get(input.run_id);
  return run ? String(run.project_id) : null;
};

function ownRun(ctx: Ctx, runId: string): Record<string, unknown> {
  const run = ctx.db.prepare('SELECT * FROM runs WHERE id = ?').get(runId)!;
  if (run.user_id !== ctx.actor.user_id) throw new ApiError('forbidden', '这一轮是别人在做，只有本人能操作。');
  return run;
}

function ownLiveRun(ctx: Ctx, runId: string): Record<string, unknown> {
  const run = ownRun(ctx, runId);
  const over = whyOver(ctx.db, runId, ctx.now);
  if (over) throw over;
  return run;
}

export function findTask(db: DatabaseSync, projectId: string, stepId: string): Task {
  const task = taskOf(db, projectId, stepId);
  if (!task) throw new ApiError('not_found', '这个项目里没有这一步。');
  return task;
}

function requireAll(wanted: string[], known: string[], message: string): void {
  const unknown = wanted.filter(id => !known.includes(id));
  if (unknown.length) throw new ApiError('not_found', message, {ids: unknown});
}

// 最近一份包含这一步的授权
export function latestAuthorization(db: DatabaseSync, projectId: string, stepId: string): Authorization | null {
  const row = db.prepare(`
    SELECT * FROM authorizations WHERE project_id = ? AND EXISTS (SELECT 1 FROM json_each(step_ids) WHERE value = ?)
    ORDER BY rowid DESC LIMIT 1`).get(projectId, stepId);
  return row ? readAuthorization(row) : null;
}

// 不是负责人的人再点开始时，沿用负责人写明的跳过。每一步原来跳过的都一样才沿用，免得把一步的跳过带到另一步
function inheritedWaived(db: DatabaseSync, projectId: string, stepIds: string[]): string[] {
  const [first, ...rest] = stepIds.map(id => latestAuthorization(db, projectId, id)?.waived ?? []);
  return rest.every(waived => JSON.stringify(waived) === JSON.stringify(first)) ? first : [];
}

type Missing = {id: string; reason: string};

// 上游还差什么，一次列全
function missingUpstream(ctx: Ctx, projectId: string, step: StepDef, waived: string[]): Missing[] {
  const {db} = ctx;
  const needed = neededBy(ctx, projectId, step, waived);
  const missing: Missing[] = [];
  const add = (id: string, reason: string) => missing.push({id, reason});
  const isStale = (task: Task) => staleRefs(ctx, task.id).length > 0;

  for (const {step: upstream, whole} of needed.steps) {
    const task = taskOf(db, projectId, upstream.id)!;
    if (task.submitted_version === null) {
      add(upstream.id, '还没交回');
    } else if (whole && upstream.concludes.some(id => conclusionState(ctx, projectId, id) === '已撤回确认')) {
      add(upstream.id, '确认已撤回');
    } else if (isStale(task)) {
      add(upstream.id, '需要重看');
    }
  }
  for (const {id, state, writer} of needed.conclusions) {
    const now = conclusionState(ctx, projectId, id);
    if (now === '没有') add(id, '还没交回');
    else if (now === '已撤回确认') add(id, '确认已撤回');
    else if (state === '已确认' && now !== '已确认') add(id, '还没确认');
    // 前面已经查过的步骤不重复说
    else if (!needed.steps.some(item => item.step.id === writer) && isStale(taskOf(db, projectId, writer)!)) add(id, '需要重看');
  }
  for (const {id, project_id} of needed.parents) {
    const now = conclusionState(ctx, project_id, id);
    if (now === '没有') add(id, '上级项目还没交回');
    else if (now === '已撤回确认') add(id, '上级项目的确认已撤回');
    else if (now !== '已确认') add(id, '上级项目还没确认');
    else {
      const writer = definitionOf(db, project_id).steps.find(item => item.concludes.includes(id))!.id;
      if (isStale(taskOf(db, project_id, writer)!)) add(id, '上级项目里需要重看');
    }
  }
  return missing;
}

export const runMethods: MethodDef[] = [
  {
    name: 'authorizeWork', who: 'user', write: true, minRole: '成员',
    input: z.strictObject({project_id: text, step_ids: ids.pipe(z.array(z.string()).min(1)), material_ids: ids, waived: ids}),
    projectOf: (_, input) => input.project_id,
    run(ctx, {project_id, step_ids, material_ids, waived}) {
      const {db, actor, now, role} = ctx;
      if (waived.length && role !== '负责人') throw new ApiError('forbidden', '只有负责人能决定跳过前面没做完的内容。');
      const {steps} = definitionOf(db, project_id);
      const stepIds = steps.map(step => step.id);
      const idsFrom = (sql: string) => db.prepare(sql).all(project_id).map(row => String(row.id));
      requireAll(step_ids, stepIds, '这个项目里没有其中的步骤。');
      requireAll(material_ids, idsFrom('SELECT id FROM materials WHERE project_id = ?'), '这个项目里没有其中的资料。');
      requireAll(waived, [...stepIds, ...steps.flatMap(step => step.concludes),
        ...idsFrom('SELECT conclusion AS id FROM project_inputs WHERE project_id = ?')], '要跳过的步骤或结论不在这个项目里。');

      const effective = role === '负责人' ? waived : inheritedWaived(db, project_id, step_ids);
      const id = randomUUID();
      db.prepare(`INSERT INTO authorizations (id, project_id, step_ids, material_ids, waived, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(id, project_id, JSON.stringify(step_ids), JSON.stringify(material_ids), JSON.stringify(effective),
          actor.user_id, now.toISOString());
      // 正在做的轮次接着做，只是换用新授权
      const repoint = db.prepare("UPDATE runs SET authorization_id = ? WHERE id = ? AND kind = 'work'");
      for (const stepId of step_ids) {
        const claim = liveClaim(ctx, taskOf(db, project_id, stepId)!.id);
        if (claim) repoint.run(id, claim.run_id);
      }
      return {authorization_id: id};
    },
  },
  {
    name: 'startRun', who: 'user', write: true, minRole: '成员',
    input: stepInput,
    projectOf: (_, input) => input.project_id,
    run(ctx, {project_id, step_id}) {
      const {db, actor, now} = ctx;
      const task = findTask(db, project_id, step_id);
      const claim = liveClaim(ctx, task.id);
      if (claim) {
        const message = claim.kind === 'review' ? '这一步正在复核，请等复核结束，或者先停下复核。'
          : claim.user_id === actor.user_id ? '你已经在做这一步了，请接着做，或者先停下。' : '这一步正有人在做，请等他做完。';
        throw new ApiError('busy', message, {name: claim.name, run_id: claim.run_id, expires_at: claim.expires_at});
      }

      const step = definitionOf(db, project_id).steps.find(item => item.id === step_id)!;
      const authorization = latestAuthorization(db, project_id, step_id);
      const confirmed = step.concludes.filter(id => conclusionState(ctx, project_id, id) === '已确认');
      const missing = [
        ...(authorization ? [] : [{id: step_id, reason: '还没有开工授权'}]),
        ...confirmed.map(id => ({id, reason: '已经确认，要先撤回确认'})),
        ...missingUpstream(ctx, project_id, step, authorization?.waived ?? []),
      ];
      if (!authorization || missing.length) {
        throw new ApiError('blocked', !authorization ? '这一步还没有开工授权，请先点“开始”。'
          : confirmed.length ? '这一步的结论已经确认，要重做请先撤回确认。'
          : '前面还有没准备好的内容，暂时不能开始这一步。', {missing});
      }

      const runId = randomUUID();
      db.prepare(`INSERT INTO runs (id, project_id, task_id, kind, authorization_id, basis, user_id, started_at)
        VALUES (?, ?, ?, 'work', ?, ?, ?, ?)`)
        .run(runId, project_id, task.id, authorization.id, JSON.stringify(freezeBasis(ctx, task.id, authorization.id)),
          actor.user_id, now.toISOString());
      const expires = claimTasks(ctx, runId, [task.id]);
      db.prepare("UPDATE tasks SET status = 'running' WHERE id = ?").run(task.id);
      return {run_id: runId, task_id: task.id, expires_at: expires};
    },
  },
  {
    // 会改库，但不能登记成写方法：写方法的返回值会存进库，凭证就跟着进去了
    name: 'openRunToken', who: 'user', write: false, minRole: '成员',
    input: runInput,
    projectOf: projectOfRun,
    run(ctx, {run_id}) {
      const {db, actor, tokens} = ctx;
      const run = ownLiveRun(ctx, run_id);
      // 复核的轮次占着好几个任务，凭证上记第一个
      const claim = db.prepare('SELECT task_id FROM claims WHERE run_id = ? ORDER BY rowid LIMIT 1').get(run_id)!;
      const {token_no} = db.prepare('UPDATE runs SET token_no = token_no + 1 WHERE id = ? RETURNING token_no').get(run_id)!;
      return {token: tokens.issue({kind: 'gpt', user_id: actor.user_id, name: actor.name, run_id,
        run_kind: run.kind as 'work' | 'review', project_id: String(run.project_id), task_id: String(claim.task_id),
        token_no: Number(token_no)})};
    },
  },
  {
    name: 'renewRun', who: 'user', write: true, minRole: '成员',
    input: runInput,
    projectOf: projectOfRun,
    run(ctx, {run_id}) {
      ownLiveRun(ctx, run_id);
      return {expires_at: renewClaims(ctx, run_id)};
    },
  },
  {
    name: 'stopRun', who: 'user', write: true, minRole: '成员',
    input: z.strictObject({run_id: text, reason: text}),
    projectOf: projectOfRun,
    run(ctx, {run_id, reason}) {
      ownRun(ctx, run_id);
      endRun(ctx, run_id, reason);
      return null;
    },
  },
  {
    name: 'releaseTask', who: 'user', write: true, minRole: '负责人',
    input: stepInput,
    projectOf: (_, input) => input.project_id,
    run(ctx, {project_id, step_id}) {
      const task = findTask(ctx.db, project_id, step_id);
      const claim = ctx.db.prepare('SELECT run_id FROM claims WHERE task_id = ?').get(task.id);
      if (claim) endRun(ctx, String(claim.run_id), '负责人收回');
      return null;
    },
  },
];
