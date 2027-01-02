import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {definitionOf} from '../basis.ts';
import type {Task} from '../basis.ts';
import type {Item, ReviewItem} from '../cards.ts';
import type {Ctx, MethodDef, Role} from '../service.ts';
import {unitWord} from '../pages.ts';
import {questionsOf, questionsToAnswer, stepOf} from './results.ts';
import {EXPIRED, findTask, latestAuthorization} from './runs.ts';

const text = z.string().trim().min(1);
const stepInput = z.strictObject({project_id: text, step_id: text});
const projectOfInput = (_: Ctx, input: {project_id: string}) => input.project_id;

// 名字记当时的
type Event =
  | {kind: 'member'; user_id: string; name: string; from: Role | null; to: Role | null}
  | {kind: 'material'; material_id: string; name: string; hidden: boolean};

export function addEvent({db, actor, now}: Ctx, projectId: string, {kind, ...payload}: Event): void {
  db.prepare('INSERT INTO project_events (id, project_id, kind, payload, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), projectId, kind, JSON.stringify(payload), actor.user_id, now.toISOString());
}

function describeEvent(event: Event): {kind: string; text: string} {
  const {name} = event;
  if (event.kind === 'material') {
    return event.hidden ? {kind: '不给 GPT 看', text: `把「${name}」标为“不给 GPT 看”`}
      : {kind: '给 GPT 看', text: `取消了「${name}」的“不给 GPT 看”`};
  }
  const {from, to} = event;
  if (to === null) return {kind: '移出成员', text: `把${name}移出项目`};
  return from === null ? {kind: '加成员', text: `把${name}加进项目，角色是${to}`}
    : {kind: '改角色', text: `把${name}的角色从${from}改为${to}`};
}

type Entry = {
  at: string;
  by_name: string; // GPT 做的、自动停下的，写开着这一轮的人；软件算的，写点开始的人
  kind: '开工' | '停下' | '续接点' | '提问' | '回答' | '存草稿' | '交回' | '用户修改' | '软件计算' | '和方法不一致' | '看过不用改' | '退回'
    | '这一步不做了' | '复核' | '读资料';
  text: string;
  version: number | null; // 说的是哪一版成果
};
// 下面几个函数各查一类记录，每行都有 at 和 by_name
type Row = Record<string, any>;
const entry = ({at, by_name}: Row, kind: Entry['kind'], text: string, version: number | null = null): Entry =>
  ({at, by_name, kind, text, version});

// 不一定是本人停的：负责人收回、改角色、移出项目也会停下。版本 4 没有记是谁停的，就不说是谁
function stopEntry(row: Row): Entry {
  const at = {at: row.stopped_at, by_name: row.stopped_by ?? row.by_name};
  if (row.reason === EXPIRED) return entry(at, '停下', '有一段时间没有动静，自动停下了');
  if (row.stopped_by === null) return entry(at, '停下', `${row.by_name}做的这一轮停下了：${row.reason}`);
  return entry(at, '停下', `停下了${row.own ? '' : `${row.by_name}做的这一轮`}：${row.reason}`);
}

// 交回后结束的，只写“交回”。过期的一轮要等有人再来才记进库，没记的按占用到期的时间算
function roundEntries({db, now}: Ctx, task: Task): Entry[] {
  const rows: Row[] = db.prepare(`
    SELECT r.started_at AS at, u.name AS by_name, coalesce(r.ended_at, c.expires_at) AS stopped_at,
      CASE WHEN r.ended_at IS NULL THEN ? ELSE r.end_reason END AS reason,
      e.name AS stopped_by, r.ended_by = r.user_id AS own,
      EXISTS (SELECT 1 FROM run_notes WHERE run_id = r.id AND kind = 'submission') AS submitted
    FROM runs r JOIN users u ON u.id = r.user_id LEFT JOIN users e ON e.id = r.ended_by LEFT JOIN claims c ON c.run_id = r.id
    WHERE r.task_id = ? AND r.kind = 'work' ORDER BY r.rowid`).all(EXPIRED, task.id);
  return rows.flatMap(row => {
    const stopped = !row.submitted && row.stopped_at <= now.toISOString();
    return [
      entry(row, '开工', '开始做这一步'),
      ...stopped ? [stopEntry(row)] : [],
    ];
  });
}

function noteEntries({db}: Ctx, task: Task): Entry[] {
  const rows: Row[] = db.prepare(`
    SELECT n.created_at AS at, u.name AS by_name, n.kind, n.payload FROM run_notes n JOIN users u ON u.id = n.created_by
    WHERE n.task_id = ? ORDER BY n.rowid`).all(task.id);
  return rows.map(row => {
    const payload = JSON.parse(row.payload);
    if (row.kind === 'submission') return entry(row, '交回', `GPT 交回了第 ${payload.version} 版`, payload.version);
    if (row.kind === 'deviation') return entry(row, '和方法不一致', `${payload.what}；原因：${payload.why}`);
    const {done, next, blockers} = payload;
    return entry(row, '续接点', [
      ...done.length ? [`做完了：${done.join('、')}`] : [], `接下来：${next}`, ...blockers.length ? [`卡住的：${blockers.join('、')}`] : [],
    ].join('；'));
  });
}

function questionEntries({db}: Ctx, task: Task): Entry[] {
  const asked: Row[] = db.prepare(`
    SELECT q.created_at AS at, u.name AS by_name, q.payload ->> 'question' AS question
    FROM questions q JOIN runs r ON r.id = q.run_id JOIN users u ON u.id = r.user_id WHERE q.task_id = ? ORDER BY q.rowid`).all(task.id);
  const answered: Row[] = db.prepare(`
    SELECT a.created_at AS at, u.name AS by_name, a.version, a.payload ->> 'answer' AS answer, q.payload ->> 'question' AS question
    FROM answer_versions a JOIN questions q ON q.id = a.question_id JOIN users u ON u.id = a.created_by
    WHERE q.task_id = ? ORDER BY a.rowid`).all(task.id);
  return [
    ...asked.map(row => entry(row, '提问', `GPT 问：${row.question}`)),
    ...answered.map(row => entry(row, '回答',
      row.version === 1 ? `回答“${row.question}”：${row.answer}` : `把“${row.question}”的回答改为：${row.answer}`)),
  ];
}

function resultEntries({db}: Ctx, task: Task): Entry[] {
  const rows: Row[] = db.prepare(`
    SELECT v.created_at AS at, u.name AS by_name, v.version, v.origin, v.computed_by IS NOT NULL AS computed FROM result_versions v JOIN users u ON u.id = v.created_by
    WHERE v.task_id = ? ORDER BY v.version`).all(task.id);
  return rows.map(row => {
    const {origin, version} = row;
    if (row.computed) return entry(row, '软件计算', `软件算出第 ${version} 版`, version);
    if (origin === 'gpt') return entry(row, '存草稿', `GPT 存了第 ${version} 版草稿`, version);
    // 可能是从头写的，也可能只改了 GPT 草稿里的几个字，库里分不出来
    return entry(row, '用户修改',
      origin === 'external' ? `登记了外部已有的成果，是第 ${version} 版` : `交了第 ${version} 版（自己写的或改的）`, version);
  });
}

// 点一次“看过，不用改”，有几处变化就存几行，合成一条
function ackEntries({db}: Ctx, task: Task): Entry[] {
  const rows: Row[] = db.prepare(`
    SELECT a.created_at AS at, u.name AS by_name, a.result_version, a.note FROM basis_acks a JOIN users u ON u.id = a.created_by
    WHERE a.task_id = ? GROUP BY a.created_at, a.created_by, a.result_version, a.note ORDER BY min(a.rowid)`).all(task.id);
  return rows.map(row => entry(row, '看过不用改', `用到的内容变了，看过觉得不用改：${row.note}`, row.result_version));
}

function dropEntries({db}: Ctx, task: Task): Entry[] {
  const rows: Row[] = db.prepare(`
    SELECT d.created_at AS at, u.name AS by_name, d.reason FROM step_drops d JOIN users u ON u.id = d.created_by
    WHERE d.task_id = ? ORDER BY d.rowid`).all(task.id);
  return rows.map(row => entry(row, '这一步不做了', `不做这一步了：${row.reason}`));
}

// 复核记的是整个确认点。版本 4 没有记当时有哪几步，就算上写它的结论、那时已经有成果的
function reviewEntries(ctx: Ctx, task: Task): Entry[] {
  const rows: Row[] = ctx.db.prepare(`
    SELECT n.created_at AS at, u.name AS by_name, n.payload, r.point_id,
      EXISTS (SELECT 1 FROM result_versions WHERE task_id = ? AND created_at <= n.created_at) AS has_result
    FROM run_notes n JOIN runs r ON r.id = n.run_id JOIN users u ON u.id = n.created_by
    WHERE n.kind = 'review' AND r.project_id = ? ORDER BY n.rowid`).all(task.id, task.project_id);
  const def = definitionOf(ctx, task.project_id);
  const {concludes} = stepOf(def, task.step_id);
  return rows.flatMap(row => {
    const {items, steps}: {items: ReviewItem[]; steps?: {step_id: string; version: number}[]} = JSON.parse(row.payload);
    const reviewed = steps?.find(item => item.step_id === task.step_id);
    const {conclusions} = def.confirm_points.find(point => point.id === row.point_id)!;
    if (steps ? !reviewed : !row.has_result || !conclusions.some(id => concludes.includes(id))) return [];
    const ours = items.filter(item => item.step_id === null || item.step_id === task.step_id);
    return [entry(row, '复核', ours.length ? `GPT 复核的意见：${ours.map(item => `${item.severity}：${item.text}`).join('；')}`
      : 'GPT 复核过，这一步没有意见', reviewed?.version ?? null)];
  });
}

// GPT 读资料的一条或几条记录，还没写成句子
type Reads = {at: string; reads: Row[]};

// 复核时读的，写在那次复核的几步里。没存意见就结束的没有记是哪几步，算写这个确认点的结论、那时有成果又没有写明不做的
function readRows(ctx: Ctx, task: Task): Reads[] {
  const def = definitionOf(ctx, task.project_id);
  const {concludes} = stepOf(def, task.step_id);
  const points = def.confirm_points.filter(point => point.conclusions.some(id => concludes.includes(id))).map(point => point.id);
  const rows: Row[] = ctx.db.prepare(`
    SELECT l.created_at AS at, u.name AS by_name, l.run_id, r.kind = 'review' AS reviewing, l.query, l.failure, l.material_id, l.version,
      l.first_page, l.last_page, v.name, p.unit
    FROM read_log l JOIN runs r ON r.id = l.run_id JOIN users u ON u.id = l.created_by
    LEFT JOIN material_versions v ON v.material_id = l.material_id AND v.version = l.version
    LEFT JOIN material_pages p ON p.material_id = l.material_id AND p.version = l.version
    WHERE r.kind = 'work' AND r.task_id = :task OR r.kind = 'review' AND r.project_id = :project
      AND r.point_id IN (SELECT value FROM json_each(:points))
      AND CASE WHEN EXISTS (SELECT 1 FROM run_notes WHERE run_id = r.id AND kind = 'review')
        THEN EXISTS (SELECT 1 FROM run_notes n, json_each(n.payload, '$.steps') s
          WHERE n.run_id = r.id AND n.kind = 'review' AND s.value ->> 'step_id' = :step)
        ELSE EXISTS (SELECT 1 FROM result_versions WHERE task_id = :task AND created_at <= l.created_at AND version >
          (SELECT coalesce(max(version), 0) FROM step_drops WHERE task_id = :task AND created_at <= l.created_at)) END
    ORDER BY l.rowid`).all({task: task.id, step: task.step_id, project: task.project_id, points: JSON.stringify(points)});
  return rows.map(row => ({at: row.at, reads: [row]}));
}

// 1–3、4–6、8 写成 1–6、8
function pageText(reads: Row[]): string {
  const ranges: [number, number][] = [];
  for (const {first_page, last_page} of [...reads].sort((a, b) => a.first_page - b.first_page)) {
    const last = ranges.at(-1);
    if (last && first_page <= last[1] + 1) last[1] = Math.max(last[1], last_page);
    else ranges.push([first_page, last_page]);
  }
  return ranges.map(([from, to]) => from === to ? `${from}` : `${from}–${to}`).join('、');
}

function readEntry({at, reads}: Reads): Entry {
  const [{by_name, reviewing, query, name, version, unit, failure}] = reads;
  const [does, what, failed] = query !== null
    ? ['搜', [...new Set(reads.map(row => `“${row.query}”`))].join('、'), '没搜成']
    : ['读', ` ${name}${version > 1 ? `（第 ${version} 版）` : ' '}第 ${pageText(reads)} ${unitWord(unit ?? '页')}`, '没读到'];
  return entry({at, by_name}, '读资料',
    `${reviewing ? '复核时' : ''}${failure === null ? `${does}了${what}` : `想${does}${what}，${failed}：${failure}`}`);
}

// 一轮里连着读同一份资料的同一版，合成一条，时间写第一次的；中间搜过不算断开，搜的词自己合成一条。
// 中间有别的记录，就另起一条，不然先后就乱了。读到的和没读到的分开写，原因不同的也分开；交替着来的，各自合成一条
function joinReads(items: (Entry | Reads)[]): Entry[] {
  const joined: (Entry | Reads)[] = [];
  let lately: Reads[] = []; // 最近一条别的记录以后读的
  for (const item of items) {
    if (!('reads' in item)) {
      lately = [];
      joined.push(item);
      continue;
    }
    const [row] = item.reads;
    const same = (keys: string[]) => (other: Reads) => keys.every(key => other.reads[0][key] === row[key]);
    const alike = lately.filter(other => (other.reads[0].query === null) === (row.query === null));
    const from = alike.findLastIndex(other => !same(['run_id', 'material_id', 'version'])(other)) + 1; // 从这里起都是同一份
    const last = alike.slice(from).findLast(same(['failure']));
    if (last) {
      last.reads.push(row);
    } else {
      lately.push(item);
      joined.push(item);
    }
  }
  return joined.map(item => 'reads' in item ? readEntry(item) : item);
}

// 版本 4 没有记退回的是卡上哪几步，只能说有这一步的卡退回了
function returnEntries(ctx: Ctx, task: Task): Entry[] {
  const rows: Row[] = ctx.db.prepare(`
    SELECT decided_at AS at, decided_name AS by_name, point_id, items, reason, returned_steps FROM confirmations
    WHERE project_id = ? AND status = 'returned' ORDER BY rowid`).all(task.project_id);
  return rows.flatMap(row => {
    const item = (JSON.parse(row.items) as Item[]).find(other => other.step_id === task.step_id);
    const steps: string[] | null = JSON.parse(row.returned_steps);
    if (!item || (steps && !steps.includes(task.step_id))) return [];
    const {title} = definitionOf(ctx, task.project_id).confirm_points.find(point => point.id === row.point_id)!;
    return [entry(row, '退回', `${steps ? '退回了这一步' : `有这一步的确认卡「${title}」退回了`}：${row.reason}`, item.version)];
  });
}

export const historyMethods: MethodDef[] = [
  {
    // 不用再答的不在里面，步骤经过里还有
    name: 'listQuestions', who: 'user', write: false, minRole: '只读',
    input: z.strictObject({project_id: text}),
    projectOf: projectOfInput,
    run(ctx, {project_id}) {
      const answers = ctx.db.prepare(`
        SELECT a.payload ->> 'answer' AS answer, u.name AS by_name, a.created_at AS at
        FROM answer_versions a JOIN users u ON u.id = a.created_by WHERE a.question_id = ? ORDER BY a.version`);
      const waiting = new Set(questionsToAnswer(ctx, project_id).map(item => item.question_id));
      return questionsOf(ctx.db, project_id).filter(item => item.answer !== null || waiting.has(item.question_id)).map(item => {
        const earlier = answers.all(item.question_id) as {answer: string; by_name: string; at: string}[];
        const latest = earlier.pop();
        return {...item, answered_by_name: latest?.by_name ?? null, answered_at: latest?.at ?? null, earlier};
      });
    },
  },
  {
    name: 'getStepHistory', who: 'user', write: false, minRole: '只读',
    input: stepInput,
    projectOf: projectOfInput,
    run(ctx, {project_id, step_id}) {
      const task = findTask(ctx.db, project_id, step_id);
      // 读资料要排在开工后面、存草稿前面；交回在 noteEntries 里，要排在回答和存草稿后面
      const kinds: ((ctx: Ctx, task: Task) => (Entry | Reads)[])[] = [roundEntries, readRows, questionEntries, resultEntries,
        noteEntries, ackEntries, dropEntries, reviewEntries, returnEntries];
      const items = kinds.flatMap(read => read(ctx, task));
      return joinReads(items.sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0)); // 同一刻的，照上面的先后
    },
  },
  {
    // 下次开工用的授权；正在做的一轮用的也是它
    name: 'getAuthorization', who: 'user', write: false, minRole: '只读',
    input: stepInput,
    projectOf: projectOfInput,
    run({db}, {project_id, step_id}) {
      findTask(db, project_id, step_id);
      const latest = latestAuthorization(db, project_id, step_id);
      if (!latest) return null;
      const row = db.prepare(`
        SELECT u.name, a.created_at FROM authorizations a JOIN users u ON u.id = a.created_by WHERE a.id = ?`).get(latest.id)!;
      return {material_ids: latest.material_ids, waived: latest.waived, by_name: String(row.name), at: String(row.created_at)};
    },
  },
  {
    // 最近的在前
    name: 'listActivity', who: 'user', write: false, minRole: '只读',
    input: z.strictObject({project_id: text, limit: z.int().positive().max(500)}),
    projectOf: projectOfInput,
    run: ({db}, {project_id, limit}) => db.prepare(`
      SELECT e.created_at AS at, u.name AS by_name, e.kind, e.payload FROM project_events e JOIN users u ON u.id = e.created_by
      WHERE e.project_id = ? ORDER BY e.rowid DESC LIMIT ?`).all(project_id, limit)
      .map(row => ({at: String(row.at), by_name: String(row.by_name),
        ...describeEvent({kind: row.kind, ...JSON.parse(String(row.payload))} as Event)})),
  },
];
