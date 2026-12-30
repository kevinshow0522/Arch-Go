import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {changesBetween, citations, conclusionState, definitionOf, describeRef, describeStale, digest, freezeBasis, isUpstream,
  latestVersion, readAuthorization, refKey, staleRefsOf, submittedContent, taskOf, versionAt} from '../basis.ts';
import type {Authorization, Ref, RefChange, Task} from '../basis.ts';
import {ApiError} from '../errors.ts';
import type {Json} from '../errors.ts';
import type {ResolvedDef, StepDef} from '../module-definition.ts';
import {hideMaterials, mainlineColumns, resultSchema} from '../result-schema.ts';
import type {Result} from '../result-schema.ts';
import type {Ctx, MethodDef} from '../service.ts';
import {reviewCard} from './confirmations.ts';
import {pagesBeyond} from './reading.ts';
import {addVersion, basisFor, markSubmitted, questionsOf, refuseAbsent, refuseConfirmed, refuseIncomplete,
  refuseMarks, refuseWrong, stepOf, wrongContent} from './results.ts';

const text = z.string().trim().min(1);
const texts = z.array(text);

// 项目、任务和轮次都从凭证来；basis 是上次读工作卡（或开工）时的依据
type Round = {run_id: string; project_id: string; task: Task; def: ResolvedDef; step: StepDef;
  authorization: Authorization; basis: Ref[]};

export function roundOf(ctx: Ctx): Round {
  const {db, actor} = ctx;
  if (actor.kind !== 'gpt' || actor.run_kind !== 'work') {
    throw new ApiError('blocked', '这一轮是复核，不能做这一步的内容。');
  }
  const {run_id, project_id, task_id} = actor;
  const {step_id} = db.prepare('SELECT step_id FROM tasks WHERE id = ?').get(task_id)!;
  const row = db.prepare(`
    SELECT r.basis, a.* FROM runs r JOIN authorizations a ON a.id = r.authorization_id WHERE r.id = ?`).get(run_id)!;
  const def = definitionOf(ctx, project_id);
  return {run_id, project_id, task: taskOf(db, project_id, String(step_id))!, def, step: stepOf(def, String(step_id)),
    authorization: readAuthorization(row), basis: JSON.parse(String(row.basis))};
}

// now 是这一轮现在能用的依据。不在里面的资料可能是隐藏了的，不说是哪一份
export const describeChanges = (ctx: Ctx, changes: RefChange[], now: Ref[]) => changes.map(({ref, change}) => {
  const usable = ref.kind !== 'material' || now.some(item => refKey(item) === refKey(ref));
  return {...usable ? describeRef(ctx, ref) : {kind: ref.kind}, change};
});

// 只看这份成果用到的：全部上游，加上引用到的资料和回答。新交回的上游也要先读过
// 通过后返回成果该记的依据
function checkDraft(ctx: Ctx, round: Round, result: Result): Ref[] {
  const {project_id, step, def, authorization} = round;
  const now = freezeBasis(ctx, round.task.id, authorization.id);
  const cited = new Set(citations(ctx, project_id, result).flatMap(item => item.keys));
  const changes = changesBetween(round.basis, now).filter(({ref, change}) => {
    // 这一轮里刚回答的，GPT 已经在对话里看到；后来又改过的不算
    if (change === '新增' && ref.kind === 'answer' && ref.version === 1) return false;
    return cited.has(refKey(ref)) || isUpstream(ref);
  });
  const changed = () => new ApiError('changed', '这一步用到的内容变了，请先重新读工作卡，再改草稿。',
    {changes: describeChanges(ctx, changes, now)});

  if (changes.some(({ref}) => isUpstream(ref))) throw changed();
  refuseAbsent(ctx, project_id, step, authorization.waived);
  // 换了新版的资料不按新版的页数查，下面会说它变了
  const unchanged = now.filter(ref => !changes.some(item => refKey(item.ref) === refKey(ref)));
  refuseWrong([...wrongContent(ctx, project_id, step, def, result, now), ...pagesBeyond(ctx, result, unchanged)]);
  if (changes.length) throw changed();
  return basisFor(ctx, project_id, result, now);
}

function upstreamContent(ctx: Ctx, basis: Ref[], allowed: Set<string>): Json {
  return basis.filter(isUpstream).map(ref => {
    const {content} = submittedContent(ctx, ref)!;
    const whole = ref.kind === 'result';
    return {
      ...describeRef(ctx, ref),
      state: whole ? null : conclusionState(ctx, ref.project_id, ref.id),
      content: whole ? hideMaterials(content as Result, allowed) : content,
    };
  });
}

// allowed 是这一轮能看的资料
function latestDraft(ctx: Ctx, taskId: string, allowed: Set<string>): Json {
  const version = latestVersion(ctx.db, taskId);
  if (!version) return null;
  const row = ctx.db.prepare('SELECT origin, payload FROM result_versions WHERE task_id = ? AND version = ?').get(taskId, version)!;
  return {version, origin: String(row.origin), result: hideMaterials(JSON.parse(String(row.payload)), allowed),
    stale: describeStale(ctx, staleRefsOf(ctx, taskId, version), allowed)};
}

function latestProgress(ctx: Ctx, taskId: string): Json {
  const row = ctx.db.prepare(`
    SELECT payload, created_at FROM run_notes WHERE task_id = ? AND kind = 'progress' ORDER BY rowid DESC LIMIT 1`).get(taskId);
  return row ? {...JSON.parse(String(row.payload)), saved_at: String(row.created_at)} : null;
}

function addNote(ctx: Ctx, kind: 'progress' | 'deviation' | 'submission', payload: Json): null {
  const {run_id, task} = roundOf(ctx);
  ctx.db.prepare('INSERT INTO run_notes (id, run_id, task_id, kind, payload, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), run_id, task.id, kind, JSON.stringify(payload), ctx.actor.user_id, ctx.now.toISOString());
  return null;
}

// 清单里的每一条都要正好回答一次，顺序不限
function checkAnswers(checklist: string[], answers: {item: string; ok: boolean}[]): void {
  const missing = [...checklist];
  const extra = answers.map(answer => answer.item).filter(item => {
    const index = missing.indexOf(item);
    if (index >= 0) missing.splice(index, 1);
    return index < 0;
  });
  if (missing.length || extra.length) {
    throw new ApiError('invalid', '验收清单要逐条回答，每条正好一次，条目照抄原文。', {missing, extra});
  }
  const items = answers.filter(answer => !answer.ok).map(answer => answer.item);
  if (items.length) throw new ApiError('blocked', '验收清单里还有没做到的，不能交回。', {items});
}

const gptMethod = (def: Pick<MethodDef, 'name' | 'write' | 'input' | 'run'>): MethodDef =>
  ({who: 'gpt', minRole: null, projectOf: () => null, ...def});

export const gptWorkMethods: MethodDef[] = [
  gptMethod({
    // 会把这一轮的依据更新到现状，所以 changes 只在变化后第一次读时有内容，再读就是空的。
    // 不登记成写方法：重复调用不会出错，不需要请求编号
    name: 'gpt.get_work_card', write: false,
    input: z.strictObject({}),
    run(ctx) {
      const {db, actor} = ctx;
      if (actor.kind === 'gpt' && actor.run_kind === 'review') return reviewCard(ctx);
      const round = roundOf(ctx);
      const {step, def, task, project_id} = round;
      const basis = freezeBasis(ctx, task.id, round.authorization.id);
      const allowed = new Set(basis.filter(ref => ref.kind === 'material').map(ref => ref.id));
      db.prepare('UPDATE runs SET basis = ? WHERE id = ?').run(JSON.stringify(basis), round.run_id);
      return {
        project_name: String(db.prepare('SELECT name FROM projects WHERE id = ?').get(project_id)!.name),
        step: {id: step.id, title: step.title},
        checklist: step.checklist,
        tables: step.output.tables,
        conclusions: step.concludes.map(id => ({id, mainline: mainlineColumns(def.confirm_points, id)})),
        method: ctx.modules.methodText(step),
        upstream: upstreamContent(ctx, basis, allowed),
        draft: latestDraft(ctx, task.id, allowed),
        progress: latestProgress(ctx, task.id),
        returned_reason: task.returned_reason,
        // 别的步骤问过、已经回答的也能引用
        questions: questionsOf(db, project_id).filter(item => item.step_id === step.id || item.answer !== null),
        changes: describeChanges(ctx, changesBetween(round.basis, basis), basis),
      };
    },
  }),
  gptMethod({
    name: 'gpt.list_materials', write: false,
    input: z.strictObject({}),
    run(ctx) {
      const {task, authorization} = roundOf(ctx);
      return freezeBasis(ctx, task.id, authorization.id).filter(ref => ref.kind === 'material').map(ref => {
        const {id, name, version} = describeRef(ctx, ref);
        return {material_id: id, name, version};
      });
    },
  }),
  gptMethod({
    name: 'gpt.save_progress', write: true,
    input: z.strictObject({done: texts, next: text, blockers: texts}),
    run(ctx, input) {
      refuseMarks(input);
      return addNote(ctx, 'progress', input);
    },
  }),
  gptMethod({
    name: 'gpt.report_deviation', write: true,
    input: z.strictObject({what: text, why: text}),
    run(ctx, input) {
      refuseMarks(input);
      return addNote(ctx, 'deviation', input);
    },
  }),
  gptMethod({
    name: 'gpt.save_draft', write: true,
    input: z.strictObject({result: resultSchema}),
    run(ctx, {result}) {
      const round = roundOf(ctx);
      return {version: addVersion(ctx, round.task.id, 'gpt',
        {result, basis: checkDraft(ctx, round, result), waived: round.authorization.waived})};
    },
  }),
  gptMethod({
    name: 'gpt.ask_user', write: true,
    input: z.strictObject({question: text, options: texts.max(6), affects: text}),
    run(ctx, input) {
      refuseMarks(input);
      const {run_id, project_id, task} = roundOf(ctx);
      const id = randomUUID();
      ctx.db.prepare('INSERT INTO questions (id, project_id, task_id, run_id, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, project_id, task.id, run_id, JSON.stringify(input), ctx.now.toISOString());
      ctx.db.prepare("UPDATE tasks SET status = 'waiting' WHERE id = ?").run(task.id);
      return {question_id: id};
    },
  }),
  gptMethod({
    name: 'gpt.submit_package', write: true,
    input: z.strictObject({answers: z.array(z.strictObject({item: z.string(), ok: z.boolean(), note: z.string()}))}),
    run(ctx, {answers}) {
      refuseMarks({answers: answers.map(({note}: {note: string}) => ({note}))}); // item 要照抄清单原文，不查
      const round = roundOf(ctx);
      const {task, step, def, project_id, run_id} = round;
      const version = latestVersion(ctx.db, task.id);
      const saved = ctx.db.prepare('SELECT 1 FROM result_versions WHERE task_id = ? AND version = ? AND run_id = ?')
        .get(task.id, version, run_id);
      if (!saved) throw new ApiError('blocked', '这一轮还没有存过草稿，不能交回。');
      const open = questionsOf(ctx.db, project_id).filter(item => item.step_id === step.id && item.answer === null);
      if (open.length) {
        throw new ApiError('blocked', '还有问题没有回答，等用户回答后才能交回。',
          {questions: open.map(({question_id, question}) => ({question_id, question}))});
      }
      const {result, basis, waived} = versionAt(ctx.db, task.id, version);
      if (digest([...waived].sort()) !== digest([...round.authorization.waived].sort())) {
        throw new ApiError('changed', '草稿存好以后，写明跳过的内容变了。请重新读工作卡，再存一次草稿。');
      }
      // 读过新的工作卡，但草稿还是按旧内容写的，也不能交
      const now = checkDraft(ctx, round, result);
      const changes = changesBetween(basis, now);
      if (changes.length) {
        throw new ApiError('changed', '草稿存好以后，用到的内容又变了。请按现在的内容改好，再存一次草稿。',
          {changes: describeChanges(ctx, changes, now)});
      }
      refuseIncomplete(result, step, def);
      checkAnswers(step.checklist, answers);
      refuseConfirmed(ctx, project_id, step);
      addNote(ctx, 'submission', {version, answers});
      markSubmitted(ctx, task.id, version);
      return {version};
    },
  }),
];
