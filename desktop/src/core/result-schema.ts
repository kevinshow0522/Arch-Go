import {z} from 'zod';
import type {Json} from './errors.ts';
import type {ConfirmPoint, StepDef} from './module-definition.ts';

export type Source =
  | {material_id: string; page: number | null; grade: 'A' | 'B' | 'C' | 'D' | 'E'}
  | {question_id: string} | {conclusion: string} | {step: string};
export type Mark = '✔' | '●' | '◐' | '○';
export type Table = {columns: string[];
  rows: {cells: Record<string, string | number | null>; source?: Source; mark?: Mark}[]};
export type Result = {
  title: string; narrative: string;
  facts: {text: string; source: Source; mark: Mark}[];
  assumptions: string[]; questions: string[]; actions: string[];
  data?: {tables: Record<string, Table>};
  conclusions?: Record<string, {summary: string; mainline?: Record<string, string>}>;
};

const text = z.string().trim().min(1);
const texts = z.array(text);
const source = z.union([
  z.strictObject({material_id: text, page: z.int().positive().nullable(), grade: z.enum(['A', 'B', 'C', 'D', 'E'])}),
  z.strictObject({question_id: text}),
  z.strictObject({conclusion: text}),
  z.strictObject({step: text}),
]);
const mark = z.enum(['✔', '●', '◐', '○']);

export const resultSchema: z.ZodType<Result> = z.strictObject({
  title: text.max(200),
  narrative: z.string().max(24_000),
  facts: z.array(z.strictObject({text, source, mark})),
  assumptions: texts,
  questions: texts,
  actions: texts,
  data: z.strictObject({
    tables: z.record(z.string(), z.strictObject({
      columns: texts,
      rows: z.array(z.strictObject({
        cells: z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
        source: source.optional(),
        mark: mark.optional(),
      })),
    })),
  }).optional(),
  conclusions: z.record(z.string(), z.strictObject({
    summary: z.string(),
    mainline: z.record(z.string(), z.string()).optional(),
  })).optional(),
});

// at 是在成果里的位置，例如 facts[1]
export type Problem = {at: string; reason: string};
type Cited = {at: string; source?: Source};

const tablesOf = (result: Result) => Object.entries(result.data?.tables ?? {});
const own = <T>(record: Record<string, T> | undefined, key: string): T | undefined =>
  record && Object.hasOwn(record, key) ? record[key] : undefined;

// 能写来源和可信度的地方：每条事实、每个表格行
export function citedPlaces(result: Result): Cited[] {
  return [
    ...(result.facts ?? []).map((item, index) => ({at: `facts[${index}]`, source: item.source})),
    ...tablesOf(result).flatMap(([name, table]) => table.rows.map((row, index) =>
      ({at: `data.tables.${name}.rows[${index}]`, source: row.source}))),
  ];
}

export function mainlineColumns(points: ConfirmPoint[], conclusion: string): string[] {
  return own(points.find(point => point.conclusions.includes(conclusion))?.mainline, conclusion) ?? [];
}

const CHECK_MARK = '[✔✓✅☑🗸]';

// 只有人能标 ✔，长得像的符号也一样。标在哪个字段、写在哪句话里都一样，所以逐个查文字和键名
export function checkMarks(value: Json, at = ''): Problem[] {
  const found = (text: string, where: string) => new RegExp(CHECK_MARK, 'u').test(text) ? [{at: where, reason: '只有人能标 ✔'}] : [];
  if (typeof value === 'string') return found(value, at);
  if (value === null || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap((item, index) => checkMarks(item, `${at}[${index}]`));
  return Object.entries(value).flatMap(([key, item]) => {
    const where = at ? `${at}.${key}` : key;
    return [...found(key, where), ...checkMarks(item, where)];
  });
}

// 软件算的会照抄用户表格里的 ✔。那不是谁核对过的意思，存以前换成 √。\uFE0F 是让它显示成彩色的，一起去掉
export function plainMarks<T extends Json>(value: T): T;
export function plainMarks(value: Json): Json {
  const plain = (text: string) => text.replace(new RegExp(`${CHECK_MARK}\uFE0F?`, 'gu'), '√');
  if (typeof value === 'string') return plain(value);
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(item => plainMarks(item));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [plain(key), plainMarks(item)]));
}

// 软件算出来的写明是算的，不标可信度；✔ 写在哪里都不行
export function computedMarks(result: Result): Problem[] {
  const marked = [
    ...result.facts.map((item, index) => ({at: `facts[${index}]`, mark: item.mark})),
    ...tablesOf(result).flatMap(([name, {rows}]) => rows.map((row, index) => ({at: `data.tables.${name}.rows[${index}]`, mark: row.mark}))),
  ];
  return [...checkMarks(result as Json),
    ...marked.filter(({mark}) => mark && mark !== '✔').map(({at}) => ({at: `${at}.mark`, reason: '软件算出来的不标可信度'}))];
}

// 去掉不在 allowed 里的资料的编号，文字照留
export function hideMaterials(result: Result, allowed: Set<string>): Json {
  const copy = structuredClone(result);
  for (const {source} of citedPlaces(copy)) {
    if (!source || !('material_id' in source) || allowed.has(source.material_id)) continue;
    delete (source as {material_id?: string}).material_id;
  }
  return copy;
}

// 写错的地方，存草稿时就拦住
export function wrongParts(result: Result, step: StepDef, points: ConfirmPoint[]): Problem[] {
  const problems: Problem[] = [];
  const add = (at: string, reason: string) => problems.push({at, reason});
  for (const [name, {columns, rows}] of tablesOf(result)) {
    const at = `data.tables.${name}`;
    const required = own(step.output.tables, name) ?? [];
    const lacking = required.filter(column => !columns.includes(column));
    if (lacking.length) add(`${at}.columns`, `缺少必有的列：${lacking.join('、')}`);
    if (new Set(columns).size < columns.length) add(`${at}.columns`, '列名重复');
    rows.forEach(({cells}, index) => {
      for (const column of Object.keys(cells)) {
        if (!columns.includes(column)) add(`${at}.rows[${index}].cells.${column}`, '列名里没有这一列');
      }
      for (const column of required) {
        if (columns.includes(column) && !Object.hasOwn(cells, column)) {
          add(`${at}.rows[${index}].cells.${column}`, '必有的列没有填，不知道就填空值 null');
        }
      }
    });
  }
  for (const [id, {mainline}] of Object.entries(result.conclusions ?? {})) {
    if (!step.concludes.includes(id)) {
      add(`conclusions.${id}`, '这条结论不归这一步写');
      continue;
    }
    const columns = mainlineColumns(points, id);
    for (const column of Object.keys(mainline ?? {})) {
      if (!columns.includes(column)) add(`conclusions.${id}.mainline.${column}`, '这条结论不写主线卡的这一栏');
    }
  }
  return problems;
}

// 还缺的内容，交回时才拦
export function missingParts(result: Result, step: StepDef, points: ConfirmPoint[]): Problem[] {
  const problems: Problem[] = [];
  const add = (at: string, reason: string) => problems.push({at, reason});
  for (const name of Object.keys(step.output.tables)) {
    if (!own(result.data?.tables, name)) add(`data.tables.${name}`, '缺少这张表');
  }
  for (const id of step.concludes) {
    const conclusion = own(result.conclusions, id);
    if (!conclusion) {
      add(`conclusions.${id}`, '缺少这条结论');
      continue;
    }
    if (!conclusion.summary.trim()) add(`conclusions.${id}.summary`, '结论还没有写');
    for (const column of mainlineColumns(points, id)) {
      if (!own(conclusion.mainline, column)?.trim()) add(`conclusions.${id}.mainline.${column}`, '缺少要写进主线卡的文字');
    }
  }
  return problems;
}
