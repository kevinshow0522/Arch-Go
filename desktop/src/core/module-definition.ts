import {existsSync, readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {z} from 'zod';
import {ApiError} from './errors.ts';

export const GPT_TOOLS = {
  work: ['get_work_card', 'list_materials', 'search_materials', 'read_pages', 'view_page',
    'save_progress', 'save_draft', 'ask_user', 'submit_package', 'report_deviation'],
  review: ['get_work_card', 'read_results', 'search_materials', 'read_pages', 'view_page', 'save_review'],
} as const;

// 少了这几个工具，这一步就没法开工或交回
const NEEDED_TOOLS = ['get_work_card', 'save_draft', 'submit_package'];

export const BOARDS = ['项目', '资料', '沟通', '研究', '城市', '设计', '室内', '表达', '校审', '经营'] as const;
export type Board = typeof BOARDS[number];
export type Engine = 'gpt' | '本机'; // 这一步谁来做：GPT，或者软件自己算

export type StepDef = {
  id: string; title: string; segment: string; chapter: string;
  required: boolean; tier: '深度' | '常规'; online: boolean;
  after: string[]; // 要先交回的步骤
  inputs: {from_parent: boolean; materials: string[]; tables: string[];
    conclusions: {id: string; state: '已交回' | '已确认'}[]};
  concludes: string[]; // 本步写哪几条结论的编号
  checklist: string[];
  output: {tables: Record<string, string[]>}; // 表名 → 必有的列
  engine: Engine; // 以前建的项目存的定义里没有，就是 gpt
  tools: string[]; // 不写就是全部 work 工具
  method: {skill: string; file: string; headings: string[]}[]; // file 默认 SKILL.md
};
// mainline：结论编号 → 它写进主线卡的哪几栏
export type ConfirmPoint = {id: string; title: string; conclusions: string[]; mainline: Record<string, string[]>};
export type TypeDef = {
  id: string; name: string;
  add_steps: (StepDef & {place_after: string})[];
  remove_steps: string[];
  change_steps: Record<string, {required?: true; after_add?: string[]; checklist_add?: string[]}>;
  add_confirm_points: ConfirmPoint[];
};
export type ModuleDef = {format: 1; id: string; name: string; kind: '流程' | '专业';
  alone: boolean; // 能不能单独做
  gives: string | null; // 一句话，得到什么
  chapters: {id: string; title: string; board: Board}[]; steps: StepDef[]; confirm_points: ConfirmPoint[]; types: TypeDef[]};
export type ResolvedDef = Omit<ModuleDef, 'types'> & {type_id: string | null};
export type ModuleSet = {
  // engines 是它的步骤由谁来做，没有步骤就是空的
  list(): {id: string; name: string; kind: string; alone: boolean; gives: string | null; engines: Engine[]; types: {id: string; name: string}[]}[];
  resolve(moduleId: string, typeId: string | null): ResolvedDef;
  methodText(step: StepDef): {skill: string; heading: string; text: string}[];
};

const text = z.string().min(1);
const texts = z.array(text).default([]);
const inside = (value: string) => !path.posix.isAbsolute(value) && !path.win32.isAbsolute(value)
  && !value.split(/[\\/]/).includes('..');

const stepShape = {
  id: text,
  title: text,
  segment: text,
  chapter: text,
  required: z.boolean(),
  tier: z.enum(['深度', '常规']),
  online: z.boolean(),
  after: texts,
  inputs: z.strictObject({
    from_parent: z.boolean().default(false),
    materials: texts,
    tables: texts,
    conclusions: z.array(z.strictObject({id: text, state: z.enum(['已交回', '已确认'])})).default([]),
  }).prefault({}),
  concludes: texts,
  checklist: z.array(text),
  output: z.strictObject({tables: z.record(text, z.array(text)).default({})}).prefault({}),
  engine: z.enum(['gpt', '本机']).default('gpt'),
  tools: z.array(text).default(() => [...GPT_TOOLS.work]),
  method: z.array(z.strictObject({
    skill: text.refine(value => inside(value) && !/[\\/]/.test(value)),
    file: text.refine(inside).default('SKILL.md'),
    headings: z.array(text).min(1),
  })),
};

// 软件自己算的步骤不用写工具和方法，补成空的；写了的由 check 拦下
const stepWith = <T extends z.ZodRawShape>(shape: T) => z.preprocess(
  (step: any) => step?.engine === '本机' ? {tools: [], method: [], ...step} : step, z.strictObject(shape));

const confirmPoint = z.strictObject({
  id: text,
  title: text,
  conclusions: z.array(text).min(1),
  mainline: z.record(text, z.array(text)).default({}),
});

const moduleSchema = z.strictObject({
  format: z.literal(1),
  id: text,
  name: text,
  kind: z.enum(['流程', '专业']),
  alone: z.boolean().default(false),
  gives: text.nullable().default(null),
  chapters: z.array(z.strictObject({id: text, title: text, board: z.enum(BOARDS).default('项目')})),
  steps: z.array(stepWith(stepShape)),
  confirm_points: z.array(confirmPoint),
  types: z.array(z.strictObject({
    id: text,
    name: text,
    add_steps: z.array(stepWith({...stepShape, place_after: text})).default([]),
    remove_steps: texts,
    // 项目类型只能收紧要求，所以 required 只能写 true
    change_steps: z.record(text, z.strictObject({
      required: z.literal(true).optional(),
      after_add: z.array(text).optional(),
      checklist_add: z.array(text).optional(),
    })).default({}),
    add_confirm_points: z.array(confirmPoint).default([]),
  })).default([]),
});

const readText = (file: string) => readFileSync(file, 'utf8').replace(/^\uFEFF/, '');

// 找出标题所在行到下一个同级或更高级标题之间的内容；代码块里的 # 不算标题
function sections(markdown: string, heading: string): string[] {
  const lines = markdown.split(/\r?\n/);
  const headings: {line: number; level: number; title: string}[] = [];
  let fence = '';
  lines.forEach((line, index) => {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (mark && mark[1].startsWith(fence) && !mark[2].trim()) fence = '';
    } else if (mark) {
      fence = mark[1];
    } else {
      const found = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
      if (found) headings.push({line: index, level: found[1].length, title: found[2]});
    }
  });
  return headings.flatMap((start, index) => {
    if (start.title !== heading) return [];
    const end = headings.slice(index + 1).find(next => next.level <= start.level)?.line ?? lines.length;
    return [lines.slice(start.line, end).join('\n').trimEnd()];
  });
}

// 读不到时返回原因，不让带本机路径的系统报错漏出去
function findSections(skillRoots: string[], skill: string, file: string, heading: string): string[] | '找不到' | '读不了' {
  const root = skillRoots.find(dir => existsSync(path.join(dir, skill, file)));
  if (root === undefined) return '找不到';
  try {
    return sections(readText(path.join(root, skill, file)), heading);
  } catch {
    return '读不了';
  }
}

function duplicates(values: string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}

// 一个步骤之前必须交回的全部步骤
export function upstream(steps: Map<string, StepDef>, id: string): Set<string> {
  const seen = new Set<string>();
  const queue = [...steps.get(id)!.after];
  while (queue.length) {
    const next = queue.pop()!;
    if (seen.has(next) || !steps.has(next)) continue;
    seen.add(next);
    queue.push(...steps.get(next)!.after);
  }
  return seen;
}

// 互相等着对方先确认的确认点，一圈一组。
// 一个确认点要等另一个，是因为它的步骤前面有步骤写了归那个确认点的结论。步骤本身不能成环
function waitingCircles(steps: Map<string, StepDef>, points: ConfirmPoint[]): string[][] {
  const pointsOf = (step: StepDef) => points.filter(point => step.concludes.some(id => point.conclusions.includes(id)));
  const waits = new Map(points.map(point => [point.id, new Set<string>()]));
  for (const step of steps.values()) {
    const before = [...upstream(steps, step.id)].flatMap(id => pointsOf(steps.get(id)!));
    for (const point of pointsOf(step)) {
      for (const other of before) if (other.id !== point.id) waits.get(point.id)!.add(other.id);
    }
  }
  const reach = (id: string, seen = new Set<string>()): Set<string> => {
    for (const next of waits.get(id)!) {
      if (seen.has(next)) continue;
      seen.add(next);
      reach(next, seen);
    }
    return seen;
  };
  const circles = points.filter(point => reach(point.id).has(point.id))
    .map(point => points.map(item => item.id).filter(id => id === point.id || (reach(point.id).has(id) && reach(id).has(point.id))));
  return circles.filter((circle, index) => circles.findIndex(other => other[0] === circle[0]) === index);
}

// 整体检查一份套用好的定义，返回全部问题
function check(def: ResolvedDef, skillRoots: string[]): string[] {
  const problems: string[] = [];
  const steps = new Map(def.steps.map(step => [step.id, step]));
  const chapters = new Set(def.chapters.map(chapter => chapter.id));
  const points = def.confirm_points;

  for (const [label, ids] of [
    ['章节', def.chapters.map(c => c.id)], ['步骤', def.steps.map(s => s.id)], ['确认点', points.map(p => p.id)],
  ] as const) {
    for (const id of duplicates(ids)) problems.push(`${label} ${id}：编号重复`);
  }

  if (def.alone) {
    if (def.kind !== '专业') problems.push('字段「alone」：只有“专业”的模块能单独做');
    if (def.gives === null) problems.push('缺少字段「gives」：能单独做的，要写得到什么');
    if (!def.steps.length) problems.push('能单独做，却没有步骤');
  }

  const writers = new Map<string, string>();
  for (const step of def.steps) {
    for (const id of step.concludes) {
      const other = writers.get(id);
      if (other === undefined) writers.set(id, step.id);
      else problems.push(`步骤 ${step.id}：结论「${id}」已经由步骤 ${other} 写了，不能两步写同一条`);
    }
  }

  const inCycle = new Set<string>();
  for (const step of def.steps) {
    const where = `步骤 ${step.id}`;
    const before = upstream(steps, step.id);
    if (before.has(step.id) && !inCycle.has(step.id)) {
      const cycle = [step.id, ...[...before].filter(id => id !== step.id && upstream(steps, id).has(step.id))];
      cycle.forEach(id => inCycle.add(id));
      problems.push(`${where}：先后顺序绕成了环（${cycle.join('、')}）`);
    }
    if (!chapters.has(step.chapter)) problems.push(`${where}：章节「${step.chapter}」不存在`);
    for (const id of step.after) {
      if (!steps.has(id)) problems.push(`${where}：after 里的步骤「${id}」不存在`);
    }
    for (const table of step.inputs.tables) {
      if (![...before].some(id => Object.hasOwn(steps.get(id)!.output.tables, table))) {
        problems.push(`${where}：要用的表「${table}」上游步骤都不产出`);
      }
    }
    for (const {id, state} of step.inputs.conclusions) {
      const writer = writers.get(id);
      const own = points.find(point => point.conclusions.includes(id) && step.concludes.some(mine => point.conclusions.includes(mine)));
      if (writer === undefined || !before.has(writer)) {
        problems.push(`${where}：要用结论「${id}」，但上游步骤都不写它`);
      } else if (state === '已确认' && own) {
        problems.push(`${where}：要等结论「${id}」先确认，可它自己写的结论也在确认点 ${own.id} 里，永远等不到`);
      }
    }
    for (const tool of step.tools) {
      if (!(GPT_TOOLS.work as readonly string[]).includes(tool)) problems.push(`${where}：工具「${tool}」不能给 GPT 用`);
    }
    if (step.engine === '本机') {
      for (const field of ['tools', 'method'] as const) if (step[field].length) problems.push(`${where}：由软件自己算，不能写 ${field}`);
    } else {
      for (const tool of NEEDED_TOOLS) {
        if (!step.tools.includes(tool)) problems.push(`${where}：tools 里缺少必备的工具「${tool}」`);
      }
    }
    for (const {skill, file, headings} of step.method) {
      for (const heading of headings) {
        const found = findSections(skillRoots, skill, file, heading);
        if (typeof found === 'string') problems.push(`${where}：${found} Skill「${skill}」的 ${file}（标题「${heading}」）`);
        else if (found.length === 0) problems.push(`${where}：Skill「${skill}」的 ${file} 里找不到标题「${heading}」`);
        else if (found.length > 1) problems.push(`${where}：Skill「${skill}」的 ${file} 里标题「${heading}」出现了不止一次`);
      }
    }
  }

  if (!inCycle.size) {
    for (const circle of waitingCircles(steps, points)) {
      problems.push(`确认点 ${circle.join('、')}：互相等着对方先确认，哪个都确认不了`);
    }
  }
  const confirmed = points.flatMap(point => point.conclusions);
  for (const [id, step] of writers) {
    if (!confirmed.includes(id)) problems.push(`步骤 ${step}：结论「${id}」没有确认点`);
  }
  for (const id of duplicates(confirmed)) problems.push(`结论「${id}」只能放在一个确认点`);
  for (const point of points) {
    for (const id of point.conclusions) {
      if (!writers.has(id)) problems.push(`确认点 ${point.id}：结论「${id}」没有步骤写它`);
    }
    for (const column of duplicates(Object.values(point.mainline).flatMap(columns => [...new Set(columns)]))) {
      problems.push(`确认点 ${point.id}：主线卡的「${column}」栏有不止一条结论要写，只会留下一条`);
    }
    for (const id of Object.keys(point.mainline)) {
      if (!point.conclusions.includes(id)) {
        problems.push(`确认点 ${point.id}：mainline 里的结论「${id}」不在本确认点`);
      }
    }
  }
  return problems;
}

function applyType(module: ModuleDef, type: TypeDef | null): {def: ResolvedDef; problems: string[]} {
  const {types, ...base} = structuredClone(module);
  const def: ResolvedDef = {...base, type_id: type?.id ?? null};
  const problems: string[] = [];
  if (!type) return {def, problems};
  const change = structuredClone(type);

  const lastAt = new Map<string, string>(); // 同一个位置后面插多步时，保持书写顺序
  for (const {place_after, ...step} of change.add_steps) {
    const at = def.steps.findIndex(s => s.id === (lastAt.get(place_after) ?? place_after));
    if (change.remove_steps.includes(step.id)) problems.push(`步骤 ${step.id}：同一个编号又新增又去掉，新的这一步请换个编号`);
    if (at < 0) problems.push(`步骤 ${step.id}：place_after 里的步骤「${place_after}」不存在`);
    def.steps.splice(at < 0 ? def.steps.length : at + 1, 0, step);
    lastAt.set(place_after, step.id);
  }

  for (const [id, patch] of Object.entries(change.change_steps)) {
    const step = def.steps.find(s => s.id === id);
    if (!step || change.remove_steps.includes(id)) {
      problems.push(`change_steps 要改的步骤「${id}」不存在或已被去掉`);
      continue;
    }
    if (patch.required) step.required = true;
    step.after = [...new Set([...step.after, ...(patch.after_add ?? [])])];
    step.checklist = [...step.checklist, ...(patch.checklist_add ?? [])];
  }

  for (const id of change.remove_steps) {
    if (!def.steps.some(s => s.id === id)) problems.push(`remove_steps 要去掉的步骤「${id}」不存在`);
  }
  const removed = def.steps.filter(s => change.remove_steps.includes(s.id));
  def.steps = def.steps.filter(s => !change.remove_steps.includes(s.id));
  // 去掉的步骤换成它自己要等的步骤，连着去掉几步也一直接上去
  const gap = new Map(removed.map(s => [s.id, s.after]));
  const bridge = (ids: string[], seen: Set<string>): string[] => ids.flatMap(id => {
    if (!gap.has(id)) return [id];
    if (seen.has(id)) return [];
    seen.add(id);
    return bridge(gap.get(id)!, seen);
  });
  for (const step of def.steps) step.after = [...new Set(bridge(step.after, new Set()))];

  const kept = new Set(def.steps.flatMap(s => s.concludes));
  const gone = new Set(removed.flatMap(s => s.concludes).filter(id => !kept.has(id)));
  // 只修剪原有的确认点；新增的确认点引用了去掉的结论，由整体检查报出来
  def.confirm_points = def.confirm_points.flatMap(point => {
    const conclusions = point.conclusions.filter(id => !gone.has(id));
    const mainline = Object.fromEntries(Object.entries(point.mainline).filter(([id]) => !gone.has(id)));
    return conclusions.length ? [{...point, conclusions, mainline}] : [];
  });
  def.confirm_points.push(...change.add_confirm_points);
  return {def, problems};
}

// 把 zod 查出的问题写成中文：先说在哪一步、哪个确认点，再说哪个字段
function describe(raw: unknown, issue: z.core.$ZodIssue): string {
  const names: Record<string, string> = {steps: '步骤', add_steps: '步骤', confirm_points: '确认点',
    add_confirm_points: '确认点', types: '类型', change_steps: '步骤'};
  const where: string[] = [];
  let field: string[] = [];
  let node: any = raw;
  let list = '';
  for (const key of issue.path.map(String)) {
    node = node?.[key];
    field.push(key);
    if (list === 'change_steps' || (list && /^\d+$/.test(key))) {
      where.push(`${names[list]} ${list === 'change_steps' ? key : node?.id ?? `第 ${Number(key) + 1} 个`}`);
      field = [];
      list = '';
    } else {
      list = Object.hasOwn(names, key) ? key : '';
    }
  }
  const name = (extra?: string) => [...field, ...(extra ? [extra] : [])].join('.');
  let what: string;
  if (issue.code === 'unrecognized_keys') {
    what = issue.keys.map(key => `多了不认识的字段「${name(key)}」`).join('，');
  } else if (issue.code === 'invalid_type' && issue.input === undefined) {
    what = `缺少字段「${name()}」`;
  } else {
    what = `字段「${name()}」的内容不对`;
  }
  return where.length ? `${where.join(' ')}：${what}` : what;
}

function parse(raw: unknown): {module: ModuleDef | null; problems: string[]} {
  let result = moduleSchema.safeParse(raw, {reportInput: true});
  if (result.success) return {module: result.data, problems: []};
  const problems = result.error.issues.map(issue => describe(raw, issue));
  // 只是多写了字段时，去掉它们接着查，让其他问题也一次列出来
  if (result.error.issues.every(issue => issue.code === 'unrecognized_keys')) {
    const cleaned: any = structuredClone(raw);
    for (const issue of result.error.issues) {
      if (issue.code !== 'unrecognized_keys') continue;
      const target = issue.path.reduce((node: any, key) => node[key], cleaned);
      for (const key of issue.keys) delete target[key];
    }
    result = moduleSchema.safeParse(cleaned);
    if (result.success) return {module: result.data, problems};
  }
  return {module: null, problems};
}

function loadOne(file: string, folder: string, skillRoots: string[]): {module: ModuleDef | null; problems: string[]} {
  let raw: any;
  try {
    raw = JSON.parse(readText(file));
  } catch (error) {
    const reason = error instanceof SyntaxError ? 'module.json 不是合法的 JSON' : '读不到 module.json';
    return {module: null, problems: [`模块 ${folder}：${reason}`]};
  }
  const label = typeof raw?.id === 'string' ? raw.id : folder;
  const {module, problems} = parse(raw);
  const all = problems.map(problem => `模块 ${label} ${problem}`);
  if (!module) return {module, problems: all};

  const base = check(applyType(module, null).def, skillRoots);
  all.push(...base.map(problem => `模块 ${label} ${problem}`));
  for (const id of duplicates(module.types.map(type => type.id))) all.push(`模块 ${label} 类型 ${id}：编号重复`);
  for (const type of module.types) {
    const applied = applyType(module, type);
    const found = [...applied.problems, ...check(applied.def, skillRoots).filter(p => !base.includes(p))];
    all.push(...found.map(problem => `模块 ${label} 类型 ${type.id} ${problem}`));
  }
  return {module, problems: all};
}

export function loadModules(options: {moduleRoots: string[]; skillRoots: string[]}): ModuleSet {
  const skillRoots = [...options.skillRoots];
  const modules = new Map<string, ModuleDef>();
  const problems: string[] = [];
  for (const root of options.moduleRoots) {
    if (!existsSync(root)) {
      problems.push(`找不到模块目录「${path.basename(root)}」`);
      continue;
    }
    let folders: string[];
    try {
      folders = readdirSync(root, {withFileTypes: true})
        .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
        .map(entry => entry.name)
        .sort();
    } catch {
      problems.push(`读不了模块目录「${path.basename(root)}」`);
      continue;
    }
    for (const folder of folders) {
      const loaded = loadOne(path.join(root, folder, 'module.json'), folder, skillRoots);
      problems.push(...loaded.problems);
      if (!loaded.module) continue;
      if (modules.has(loaded.module.id)) problems.push(`模块 ${loaded.module.id}：编号重复`);
      modules.set(loaded.module.id, loaded.module);
    }
  }
  if (problems.length) {
    throw new ApiError('invalid', ['模块定义有问题，不能加载：', ...problems].join('\n'), {problems});
  }

  return {
    list: () => [...modules.values()].map(({id, name, kind, alone, gives, steps, types}) =>
      ({id, name, kind, alone, gives, engines: [...new Set(steps.map(step => step.engine))], types: types.map(type => ({id: type.id, name: type.name}))})),

    resolve(moduleId, typeId) {
      const module = modules.get(moduleId);
      if (!module) throw new ApiError('not_found', '没有这个模块。', {module_id: moduleId});
      const type = typeId === null ? null : module.types.find(t => t.id === typeId);
      if (type === undefined) {
        throw new ApiError('not_found', '这个模块没有这种项目类型。', {module_id: moduleId, type_id: typeId});
      }
      return applyType(module, type).def;
    },

    // 按需现读：老项目存着建项目时的步骤，段落可能已经改名
    methodText: step => step.method.flatMap(({skill, file, headings}) => headings.map(heading => {
      const found = findSections(skillRoots, skill, file, heading);
      if (typeof found === 'string' || !found.length) {
        throw new ApiError('not_found', '找不到这一步的方法段落。', {step_id: step.id, skill, file, heading});
      }
      return {skill, heading, text: found[0]};
    })),
  };
}
