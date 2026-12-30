import type {DatabaseSync} from 'node:sqlite';
import {conclusionState, currentRef, currentUpstream, definitionOf, describeStale, digest, neverStarted, parentInputs, refKey,
  staleRefs, statusOf, taskOf, versionAt} from './basis.ts';
import type {Read, Ref, Task} from './basis.ts';
import type {Json} from './errors.ts';
import {upstream} from './module-definition.ts';
import type {ConfirmPoint, ResolvedDef, StepDef} from './module-definition.ts';
import {neededConclusions, restsOnConfirmed} from './needed.ts';
import {mainlineColumns} from './result-schema.ts';

export type Item = {conclusion: string; step_id: string; task_id: string; version: number};
export type ReviewItem = {severity: '必须改' | '建议改' | '提醒'; text: string; step_id: string | null};
export type Card = {
  confirmation_id: string;
  status: 'open' | 'confirmed' | 'returned' | 'outdated' | 'withdrawn';
  title: string;
  items: {conclusion: string; step_id: string; version: number; summary: string}[];
  mainline: Record<string, string>; // 栏 → 原样要写入的文字
  replaces: string[]; // 确认后会替换掉别的确认点写的哪几栏，写成句子
  review: ReviewItem[] | null; // null 是还没复核，空的是复核过、没有意见
  review_id: string | null; // 确认时交回来，说明看的是哪一次复核
  open_items: string[];
  can_confirm: boolean; // 只说卡片本身，不管看的人是不是负责人
  blockers: string[]; // 现在为什么不能确认
} & Decision;
// 谁在什么时候请求、决定和撤回；还没有的是 null
type Decision = {requested_by_name: string; requested_at: string; decided_by_name: string | null; decided_at: string | null;
  return_reason: string | null; withdrawn_by_name: string | null; withdrawn_at: string | null; withdrawn_reason: string | null};
export type CardRow = {id: string; project_id: string; point_id: string; fingerprint: string; items: Item[]; status: Card['status'];
  review_id: string | null; open_items: string[] | null} & Decision; // 前面两项是决定时看到的样子，没决定前是空的

// 确认点和写它的结论的步骤。conclusions 是这一步写的、归这个确认点的结论
export type Point = {project_id: string; def: ResolvedDef; point: ConfirmPoint;
  steps: {step: StepDef; task: Task; conclusions: string[]}[]};

// 从没开始过的按需步骤不算在内
export function pointOf(ctx: Read, projectId: string, pointId: string): Point | null {
  const {db} = ctx;
  const def = definitionOf(ctx, projectId);
  const point = def.confirm_points.find(item => item.id === pointId);
  if (!point) return null;
  const steps = def.steps.flatMap(step => {
    const conclusions = step.concludes.filter(id => point.conclusions.includes(id));
    const task = taskOf(db, projectId, step.id)!;
    return !conclusions.length || neverStarted(ctx, task.id, step) ? [] : [{step, task, conclusions}];
  });
  return {project_id: projectId, def, point, steps};
}

const contentOf = (db: DatabaseSync, item: Item) => versionAt(db, item.task_id, item.version).result.conclusions![item.conclusion];

// 确认点现在交回的内容；没交回的步骤不在里面
export function itemsOf(point: Point): Item[] {
  return point.steps.flatMap(({step, task, conclusions}) => task.submitted_version === null ? []
    : conclusions.map(conclusion => ({conclusion, step_id: step.id, task_id: task.id, version: task.submitted_version!})));
}

// 卡上有哪几步的哪一版；一步写了几条结论也只算一次
const versionsOn = (db: DatabaseSync, def: ResolvedDef, items: Item[]) =>
  items.filter((item, index) => items.findIndex(other => other.task_id === item.task_id) === index)
    .map(item => ({step: def.steps.find(step => step.id === item.step_id)!, ...versionAt(db, item.task_id, item.version)}));

// 这些结论写进主线卡的哪几栏、写什么
export function mainlineOf(db: DatabaseSync, def: ResolvedDef, items: Item[]): Record<string, {text: string; conclusion: string}> {
  return Object.fromEntries(items.flatMap(item => mainlineColumns(def.confirm_points, item.conclusion).map(column =>
    [column, {text: contentOf(db, item).mainline![column], conclusion: item.conclusion}])));
}

// 主线卡的一栏，和它是哪张卡写进来的
export type Column = {text: string; conclusion: string; confirmation_id: string};

export function latestMainline(db: DatabaseSync, projectId: string): {version: number; columns: Record<string, Column>} {
  const row = db.prepare('SELECT version, columns FROM mainline_versions WHERE project_id = ? ORDER BY version DESC LIMIT 1')
    .get(projectId);
  return row ? {version: Number(row.version), columns: JSON.parse(String(row.columns))} : {version: 0, columns: {}};
}

// 确认这张卡会替换掉别的确认点写的哪些已确认的文字。
// 只给人看，不算进卡片的摘要：两张卡同时打开时，确认前一张不能让后一张作废
function replacedBy(db: DatabaseSync, def: ResolvedDef, card: CardRow): string[] {
  const {columns} = latestMainline(db, card.project_id);
  return Object.keys(mainlineOf(db, def, card.items)).filter(column => Object.hasOwn(columns, column)).flatMap(column => {
    const {conclusion, confirmation_id} = columns[column];
    const writer = def.confirm_points.find(point => point.conclusions.includes(conclusion))!;
    if (writer.id === card.point_id || cardRow(db, confirmation_id).status !== 'confirmed') return [];
    return [`会替换「${writer.title}」写的「${/^\d+$/.test(column) ? `第 ${column} 栏` : column}」`];
  });
}

// 卡上的步骤和它们前面全部步骤写明的跳过，不管中间又跳过了谁、后来有没有补做。
// 一份授权可以管好几步，所以只去掉根本不在那一步前面的，其余一条不漏。
// 要算进卡片的摘要，所以只看定义和交回的版本，不看有没有确认
function skipsBehind(db: DatabaseSync, projectId: string, def: ResolvedDef, items: Item[]): string[] {
  const byId = new Map(def.steps.map(step => [step.id, step]));
  const listed = (step: StepDef, waived: string[]) => {
    const before = [...upstream(byId, step.id)].map(id => byId.get(id)!);
    const parents = [step, ...before].flatMap(item => parentInputs(db, projectId, item).map(parent => parent.id));
    return waived.flatMap(id => {
      const skipped = before.find(item => item.id === id);
      const used = skipped?.concludes.filter(item => step.inputs.conclusions.some(input => input.id === item)) ?? [];
      return [
        ...skipped ? [`「${skipped.title}」${used.length ? `（结论${used.map(item => `「${item}」`).join('、')}）` : ''}`] : [],
        ...before.some(item => item.concludes.includes(id)) ? [`结论「${id}」`] : [],
        ...parents.includes(id) ? [`上级项目的结论「${id}」`] : [],
      ];
    });
  };

  const onCard = versionsOn(db, def, items);
  const behind = new Set(onCard.flatMap(({step}) => [...upstream(byId, step.id)]));
  return [...new Set([
    ...onCard.flatMap(({step, waived}) => listed(step, waived).map(name => `做「${step.title}」时跳过了${name}。`)),
    ...def.steps.filter(step => behind.has(step.id) && !onCard.some(item => item.step.id === step.id)).flatMap(step => {
      const task = taskOf(db, projectId, step.id)!;
      if (task.submitted_version === null) return [];
      return listed(step, versionAt(db, task.id, task.submitted_version).waived).map(name => `前面的「${step.title}」跳过了${name}。`);
    }),
  ])];
}

// 卡片上的内容、它的依据、现在要用的上游和跳过了什么合起来的摘要，变了就要重新看。
// 上游有没有确认不算进去：同时发出两张卡时，确认前一张不能让后一张作废
export function fingerprintOf(ctx: Read, point: Point): string {
  const {db} = ctx;
  const items = itemsOf(point);
  const show = (ref: Ref, now: Ref | null) => ({key: refKey(ref), digest: now?.digest ?? null});
  return digest({
    point_id: point.point.id,
    items: point.steps.flatMap(({task, conclusions}) => conclusions.map(conclusion => {
      const item = items.find(other => other.conclusion === conclusion);
      return {conclusion, version: task.submitted_version, digest: item ? digest(contentOf(db, item) as Json) : null};
    })),
    basis: point.steps.map(({step, task}) => {
      if (task.submitted_version === null) return {step_id: step.id, waived: [], refs: [], upstream: []};
      const {basis, waived} = versionAt(db, task.id, task.submitted_version);
      return {step_id: step.id, waived, refs: basis.map(ref => show(ref, currentRef(ctx, ref))),
        upstream: currentUpstream(ctx, point.project_id, step, waived).map(ref => show(ref, ref))};
    }),
    skips: skipsBehind(db, point.project_id, point.def, items).sort(),
    mainline: mainlineOf(db, point.def, items),
  });
}

// 为什么还不能请人确认，一次列全
export function whyNotReady(ctx: Read, point: Point): string[] {
  if (!point.steps.length) return ['这个确认点的步骤都还没有做。'];
  return point.steps.flatMap(({step, task}) => {
    const name = `「${step.title}」`;
    if (task.submitted_version === null) return [`${name}还没有交回。`];
    if (statusOf(ctx, task) !== 'submitted') return [`${name}正在重做，还没有交回新的一版。`];
    const stale = describeStale(ctx, staleRefs(ctx, task.id)).map(item =>
      `${item.kind === 'parent' ? `上级项目的结论「${item.name}」` : item.name}（${item.reason}）`);
    return stale.length ? [`${name}需要重看：${stale.join('、')}。`] : [];
  });
}

// 前面的都要先确认；同一张卡上的一起确认，不用等
function unconfirmedUpstream(ctx: Read, point: Point, known: Map<string, boolean>): string[] {
  const items = itemsOf(point);
  return neededConclusions(ctx, point.project_id, items.map(item => item.step_id)).flatMap(({id, project_id}) => {
    const ours = project_id === point.project_id;
    if (ours && items.some(item => item.conclusion === id)) return [];
    const state = conclusionState(ctx, project_id, id);
    if (state !== '已确认') {
      return [`${ours ? '前面' : '上级项目'}的结论「${id}」${state === '已撤回确认' ? '已撤回确认' : '还没有确认'}。`];
    }
    // 更上级的项目，看卡的人未必在里面，只说直接上级的这一条
    return ours || restsOnConfirmed(ctx, project_id, id, known) ? [] : [`上级项目的结论「${id}」依据的内容还没有确认。`];
  });
}

const CARD = `SELECT id, project_id, point_id, fingerprint, items, status, review_id, open_items,
  (SELECT name FROM users WHERE id = requested_by) AS requested_by_name, requested_at,
  decided_name AS decided_by_name, decided_at, reason AS return_reason,
  (SELECT name FROM users WHERE id = withdrawn_by) AS withdrawn_by_name, withdrawn_at, withdrawn_reason FROM confirmations`;
const readCard = (row: Record<string, unknown>) => ({...row, items: JSON.parse(String(row.items)),
  open_items: row.open_items === null ? null : JSON.parse(String(row.open_items))}) as CardRow;

export const cardRow = (db: DatabaseSync, id: string): CardRow => readCard(db.prepare(`${CARD} WHERE id = ?`).get(id)!);

// 库里还没有决定的卡；内容变没变要再用 cardState 看
export const openCards = (db: DatabaseSync, projectId: string): CardRow[] =>
  db.prepare(`${CARD} WHERE project_id = ? AND status = 'open' ORDER BY rowid`).all(projectId).map(readCard);

// 发过的全部卡，最近的在前
export const allCards = (db: DatabaseSync, projectId: string): CardRow[] =>
  db.prepare(`${CARD} WHERE project_id = ? ORDER BY rowid DESC`).all(projectId).map(readCard);

export const decisionOf = ({requested_by_name, requested_at, decided_by_name, decided_at, return_reason, withdrawn_by_name,
  withdrawn_at, withdrawn_reason}: CardRow): Decision => ({requested_by_name, requested_at, decided_by_name, decided_at,
  return_reason, withdrawn_by_name, withdrawn_at, withdrawn_reason});

export const titleOf = (def: ResolvedDef, card: CardRow): string =>
  def.confirm_points.find(point => point.id === card.point_id)!.title;

// 卡片作废是当场比出来的，等发新卡时才写进库。一次看好几张卡时传同一个 known，见 restsOnConfirmed
export function cardState(ctx: Read, card: CardRow, known = new Map<string, boolean>()): Pick<Card, 'status' | 'blockers'> {
  if (card.status === 'outdated') return {status: 'outdated', blockers: ['这张确认卡已经换成新的一张，请看新的那张。']};
  if (card.status !== 'open') return {status: card.status, blockers: ['这张确认卡已经处理过。']};
  const point = pointOf(ctx, card.project_id, card.point_id)!;
  if (fingerprintOf(ctx, point) !== card.fingerprint) {
    return {status: 'outdated', blockers: ['卡片发出后，内容或依据又变了，请重新看过再确认。']};
  }
  return {status: 'open', blockers: [...whyNotReady(ctx, point), ...unconfirmedUpstream(ctx, point, known)]};
}

// 还没销掉的事。决定以后只认决定时存下的：上游后来重新交回，不能改写已经确认过的卡
export function openItems(ctx: Read, card: CardRow): string[] {
  if (card.open_items) return card.open_items;
  const def = definitionOf(ctx, card.project_id);
  const questions = versionsOn(ctx.db, def, card.items).flatMap(({result}) => result.questions);
  return [...questions, ...skipsBehind(ctx.db, card.project_id, def, card.items)];
}

// 内容没变过的最近一次复核；已经决定的卡，只认决定时看到的那次，以后存的都不算
export function reviewOf(db: DatabaseSync, card: CardRow): {review: ReviewItem[] | null; review_id: string | null} {
  const decided = !['open', 'outdated'].includes(card.status);
  const row = decided ? db.prepare('SELECT id, payload FROM run_notes WHERE id = ?').get(card.review_id) : db.prepare(`
    SELECT n.id, n.payload FROM run_notes n JOIN runs r ON r.id = n.run_id
    WHERE n.kind = 'review' AND r.project_id = ? AND r.point_id = ? AND n.payload ->> 'fingerprint' = ?
    ORDER BY n.rowid DESC LIMIT 1`).get(card.project_id, card.point_id, card.fingerprint);
  return row ? {review: JSON.parse(String(row.payload)).items, review_id: String(row.id)} : {review: null, review_id: null};
}

// 内容一律按卡片上记的版本读，所以旧卡照样看得到当时的样子
export function showCard(ctx: Read, card: CardRow): Card {
  const {db} = ctx;
  const def = definitionOf(ctx, card.project_id);
  const {status, blockers} = cardState(ctx, card);
  return {
    confirmation_id: card.id,
    status,
    title: titleOf(def, card),
    items: card.items.map(item => ({conclusion: item.conclusion, step_id: item.step_id, version: item.version,
      summary: contentOf(db, item).summary})),
    mainline: Object.fromEntries(Object.entries(mainlineOf(db, def, card.items)).map(([column, {text}]) => [column, text])),
    replaces: status === 'open' ? replacedBy(db, def, card) : [],
    ...reviewOf(db, card),
    open_items: openItems(ctx, card),
    can_confirm: blockers.length === 0,
    blockers,
    ...decisionOf(card),
  };
}
