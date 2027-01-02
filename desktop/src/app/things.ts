// 单独做一件事用的本机方法：有哪些事、开始、放资料和回答、算、停、看、导出。算在单独的进程里，这里管前后
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {z} from 'zod';
import {ApiError} from '../core/errors.ts';
import type {Json} from '../core/errors.ts';
import type {Given, Setup, Slots} from '../core/methods/alone.ts';
import {BOARDS} from '../core/module-definition.ts';
import type {ResolvedDef} from '../core/module-definition.ts';
import {plainMarks} from '../core/result-schema.ts';
import type {Result} from '../core/result-schema.ts';
import {stopped} from '../local/calculator.ts';
import type {Calculator} from '../local/calculator.ts';
import type {Workspace} from '../local/workspace.ts';
import {writeXlsx} from '../local/xlsx-write.ts';
import type {Sheet} from '../local/xlsx-write.ts';
import type {Ask, Files, Run, Thing} from '../things/thing.ts';
import {CATALOG} from './catalog.ts';
import type {Change} from './channel.ts';
import {method, project, text} from './local-method.ts';
import type {Desk, Desktop} from './local-method.ts';
import {originals} from './originals.ts';
import type {File} from './originals.ts';

const FOLDER = '单独做的'; // 在应用数据里，每件事一个文件夹
const MAX_NAME = 80;
const MAX_TITLE = 100;

type Module = {id: string; name: string; alone: boolean; gives: string | null; engines: string[]};
// 一件事现在的样子。thing 是会算它的那一份，GPT 做的、算法已经拿掉的是 null
type Opened = {project_id: string; name: string; module: ResolvedDef; step_id: string; thing: Thing<any, any> | null; setup: Setup};
type Looked = {found: any; asks: Ask[]};
type Answers = Record<string, string>; // 现在算数的回答
// 算的时候用的：哪几份文件，问了什么、选了什么。写成话，以后不再问这个了也看得懂
type Choice = {id: string; question: string; value: string; label: string};
type Basis = {slots: Slots; choices: Choice[]};
type Changes = {slots: Slots; answers: Record<string, string | null>; shown?: Slots};
type Look = {key: string; stop: AbortController; answer: Promise<Looked>};
type Shown = {version: number; made_at: string; headline: string; result: Result;
  engine: {name: string; version: string} | null; setup: Basis | null; view: any};

const nothing = (setup: Setup) => Object.values(setup.slots).every(files => !files.length);
const sameFile = (a: {material_id: string; version: number}, b: {material_id: string; version: number}) =>
  a.material_id === b.material_id && a.version === b.version;
const sameFiles = (a: Slots[string] = [], b: Slots[string] = []) => a.length === b.length && a.every(item => b.some(other => sameFile(item, other)));
const quoted = (names: string[]) => names.map(name => `“${name}”`).join('、');
const shortened = (line: string) => Array.from(line).length > MAX_TITLE ? `${Array.from(line).slice(0, MAX_TITLE - 1).join('')}…` : line;

// 一个回答只对看着问题时的那几份文件算数：它管的那几格里，放的要和 slots 一样。
// 没说管哪几格的，说了一个没有的格的，都当成管所有的格：宁可多问一次
function counts(thing: Thing<any, any>, ask: string, given: Given, slots: Slots): boolean {
  const all = thing.slots.map(({id}) => id);
  const about = thing.about?.(ask) ?? all;
  return (about.every(id => all.includes(id)) ? about : all).every(id => sameFiles(given.slots[id], slots[id]));
}
const answersOf = ({thing, setup}: Opened): Answers => thing === null ? {} : Object.fromEntries(Object.entries(setup.answers)
  .flatMap(([ask, list]) => list.filter(given => counts(thing, ask, given, setup.slots)).map(({value}) => [ask, value])));

// 不在选项里的不算选了
const choicesOf = (asks: Ask[], answers: Answers): Choice[] => asks.flatMap(({id, question, options}) =>
  options.filter(({value}) => value === answers[id]).map(({value, label}) => ({id, question, value, label})));

// 给人看的问题。还没答的，上次选的还在选项里就当成建议：earlier 是说 suggested 是上次选的
function shownAsk(ask: Ask, now: Opened) {
  const [choice] = choicesOf([ask], answersOf(now));
  const last = now.setup.answers[ask.id]?.at(-1)?.value;
  const earlier = !choice && ask.options.some(({value}) => value === last);
  return {...ask, answer: choice?.value ?? null, earlier, suggested: earlier ? last! : ask.suggested};
}

// 中途不要了，不管这时在做什么，都说是停下的
async function unless<T>(stop: AbortSignal, work: () => Promise<T>): Promise<T> {
  try {
    const value = await work();
    stop.throwIfAborted();
    return value;
  } catch (error) {
    throw stop.aborted ? stopped() : error;
  }
}

// 文件名里不能用的字符换掉。没有起过名字的，不把这件事写两遍
function exportName({module, name}: Opened, version: number): string {
  const own = name === module.name ? [] : [Array.from(name).slice(0, MAX_NAME).join('')];
  return `${[module.name, ...own, `第${version}版`].join('-').replace(/[\\/:*?"<>|\0-\x1f]/g, '_')}.xlsx`;
}

// 导出的最后一张表：结论是什么，用了哪几份资料，当时选的，哪一天、怎么算的，哪些没读到
function aboutSheet({module, name, thing}: Opened, {version, made_at, headline, result, engine, setup}: Shown, files: File[]): Sheet {
  const lines = (what: string, list: string[]) => list.map(line => [what, line]);
  const used = Object.entries(setup!.slots).flatMap(([id, items]) => {
    const slot = thing!.slots.find(item => item.id === id); // 新版应用可能少了这一格
    return items.map(item => `${slot ? `${slot.title}：` : ''}${files.find(file => sameFile(file, item))?.name}（第 ${item.version} 版）`);
  });
  return {name: '说明', columns: [{title: '项', width: 16, kind: '文字'}, {title: '内容', width: 90, kind: '文字'}], rows: [
    ['做的事', module.name], ['名字', name], ['结论', headline],
    ['什么时候算的', `${new Date(made_at).toLocaleString('sv-SE').slice(0, 16)}，第 ${version} 版`], // sv-SE 的写法是 2026-01-06 09:30:05
    ...lines('用的资料', used), ...lines('当时选的', setup!.choices.map(({question, label}) => `${question} ${label}`)),
    ...lines('怎么算的', result.assumptions), ...lines('要核对的', result.questions), ...lines('接着要做的', result.actions),
    ['谁算的', `软件自己算的，没有用 GPT。算法：${engine!.name}，第 ${engine!.version} 版`],
  ]};
}

export function thingMethods({dataDir, current, workspace, calculator, things, desktop, changed}: {dataDir: string; current: () => Desk;
  workspace: Workspace; calculator: Calculator; things: Thing<any, any>[]; desktop: Desktop; changed(change: Change): void}) {
  const {filesIn, original} = originals({current, workspace});
  const call = (name: string, input: object): Promise<any> => current().client.call(name, input as {});
  const write = (name: string, input: object) => call(name, {request_id: randomUUID(), ...input});

  const thingFor = (module_id: string) => things.find(thing => thing.module_id === module_id) ?? null;
  const isReady = ({id, alone, engines}: Module) => alone && (!engines.includes('本机') || thingFor(id) !== null);
  const modules = async (): Promise<Module[]> => call('listModules', {});

  async function opened(project_id: string): Promise<Opened> {
    const {slots, answers}: Setup = await call('readSetup', {project_id}); // 不是单独做的，到这里就不行了
    const {name, definition}: {name: string; definition: ResolvedDef} = await call('getProject', {project_id});
    const step = definition.steps.find(item => item.engine === '本机') ?? definition.steps[0]!;
    const thing = thingFor(definition.id);
    // 新版应用可能少了一格，放在那里的不再算进去
    const setup = {slots: thing ? Object.fromEntries(thing.slots.map(({id}) => [id, slots[id] ?? []])) : slots, answers};
    return {project_id, name, module: definition, step_id: step.id, thing, setup};
  }

  // 文件夹在应用数据里，没有了就再建一个，不问用户
  async function haveFolder(project_id: string): Promise<void> {
    if (await workspace.check(project_id).then(() => true, () => false)) return;
    const folder = path.join(dataDir, FOLDER, project_id.slice(0, 8));
    await mkdir(folder, {recursive: true}).catch(() => {
      throw new ApiError('blocked', '放资料的文件夹建不了。请检查磁盘是不是满了、能不能写，再试一次。');
    });
    await workspace.bind(project_id, folder);
  }

  async function locate({project_id, setup}: Opened, stop: AbortSignal): Promise<Files> {
    const known = (await filesIn(project_id)).flat();
    const files: Files = {};
    for (const [id, items] of Object.entries(setup.slots)) {
      files[id] = [];
      for (const item of items) {
        const file = known.find(other => sameFile(other, item))!;
        files[id].push({...item, name: file.name, path: await original(project_id, file, stop)});
      }
    }
    return files;
  }

  // 认过的记着，放的、算数的回答都没变就不再认；变了，还没认完的那一次就不要了。没认成的不记
  const looks = new Map<string, Look>();
  function look(now: Opened): Promise<Looked> {
    const {project_id, module, setup} = now;
    const answers = answersOf(now);
    const key = JSON.stringify([setup.slots, answers]);
    const last = looks.get(project_id);
    if (last?.key === key) return last.answer;
    last?.stop.abort();
    const stop = new AbortController();
    const answer = unless(stop.signal, async () => calculator.look(module.id, await locate(now, stop.signal), answers, stop.signal));
    const mine: Look = {key, stop, answer};
    looks.set(project_id, mine);
    answer.catch(() => { if (looks.get(project_id) === mine) looks.delete(project_id); });
    return answer;
  }

  const running = new Map<string, AbortController>();
  const refuseRunning = (project_id: string) => {
    if (running.has(project_id)) throw new ApiError('busy', '这件事正在算。请等它算完，或者先停下。');
  };

  // 一次改一个：几个改动一起来时，后面的要接着前面的改
  let last: Promise<unknown> = Promise.resolve();
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = last.then(work);
    last = result.catch(() => {});
    return result;
  }

  // 能不能放在这一格。同一份写了两遍的只留一个，不然会算两遍：用户可能把文件和它的副本一起选了
  function checkSlot({thing}: Opened, id: string, files: (File | undefined)[]): File[] {
    const slot = thing?.slots.find(item => item.id === id);
    const kept: File[] = [];
    if (!slot) throw new ApiError('invalid', '这件事没有这个放资料的地方。');
    for (const file of files) {
      if (!file) throw new ApiError('not_found', '这份资料还没有导入，或者没有这一版。');
      if (!slot.extensions.includes(path.extname(file.name).toLowerCase())) {
        throw new ApiError('invalid', `“${file.name}”不能放在“${slot.title}”这里。要放的是：${slot.hint.replace(/。$/, '')}。`);
      }
      const same = kept.find(({material_id}) => material_id === file.material_id);
      if (same && same.version !== file.version) {
        const [older, newer] = [same.version, file.version].sort((a, b) => a - b);
        throw new ApiError('invalid', `“${file.name}”的第 ${older} 版和第 ${newer} 版不能一起放，请只留一版。`);
      }
      if (!same) kept.push(file);
    }
    return kept;
  }

  // 只改写了的：slots 里每一处整个换掉，answers 里写 null 的去掉。给别的文件的回答留着，换回来还用得上。
  // 回答记给 shown，不记给现在放着的：新文件还在认的时候，屏幕上还是旧文件的问题
  async function change(now: Opened, {slots, answers, shown}: Changes): Promise<Opened> {
    const {project_id, module, name, thing, setup} = now;
    const known = (await filesIn(project_id)).flat();
    const next: Setup = {slots: {...setup.slots}, answers: {...setup.answers}};
    for (const [id, items] of Object.entries(slots)) {
      next.slots[id] = checkSlot(now, id, items.map(item => known.find(file => sameFile(file, item))))
        .map(({material_id, version}) => ({material_id, version}));
    }
    for (const [ask, value] of Object.entries(answers)) {
      if (!thing) throw new ApiError('blocked', '这件事现在不能由软件算，没有存下回答。');
      if (!shown) throw new ApiError('invalid', '没有说明回答的是哪几份文件的问题，没有存。');
      const others = (setup.answers[ask] ?? []).filter(given => !counts(thing, ask, given, shown));
      next.answers[ask] = value === null ? others : [...others, {value, slots: shown}];
    }
    await write('saveSetup', {project_id, ...next});
    if (name !== module.name || !nothing(setup) || nothing(next)) return {...now, setup: next};
    // 第一次放文件，名字用这份文件的；自己起过名字的不换
    const first = Object.values(next.slots).flat()[0]!;
    const named = path.parse(known.find(file => sameFile(file, first))!.name).name;
    await write('renameAlone', {project_id, name: named});
    changed({project_id, what: '项目'});
    return {...now, name: named, setup: next};
  }

  async function stateOf(now: Opened) {
    const {project_id, name, module, step_id, thing, setup} = now;
    const known = await filesIn(project_id);
    const history: any[] = await call('getStepHistory', {project_id, step_id});
    return {
      project_id, module_id: module.id, what: module.name, gives: module.gives, name, running: running.has(project_id),
      slots: (thing?.slots ?? []).map(slot => ({...slot, files: (setup.slots[slot.id] ?? []).map(item => {
        const versions = known.find(([file]) => file!.material_id === item.material_id)!;
        return {...item, name: versions.find(file => sameFile(file, item))!.name, latest_version: versions.at(-1)!.version};
      })})),
      answers: answersOf(now),
      versions: history.filter(({kind}) => kind === '软件计算').map(({version, at}) => ({version, made_at: at})).reverse(),
    };
  }

  // 不写第几版就是最新的，还没有算过是 null
  async function shownRun({project_id, step_id}: Opened, version?: number): Promise<Shown & {stale: any} | null> {
    const found = await call('readResult', {project_id, step_id, ...version && {version}}).catch(error => {
      if (version === undefined && (error as ApiError).code === 'not_found') return null;
      throw error;
    });
    if (!found) return null;
    const computed = found.computed_by ? await call('readComputed', {project_id, step_id, version: found.version})
      : {engine: null, setup: null, headline: found.result.title, view: null};
    return {version: found.version, made_at: found.created_at, result: found.result, stale: found.stale, ...computed};
  }

  function refuseOpen(now: Opened, asks: Ask[]): void {
    const slots = now.thing!.slots.filter(({id, required}) => required && !now.setup.slots[id]?.length);
    const open = asks.filter(ask => shownAsk(ask, now).answer === null);
    if (!slots.length && !open.length) return;
    throw new ApiError('blocked', slots.length ? `还没有放：${quoted(slots.map(slot => slot.title))}。` : `还没有选：${quoted(open.map(ask => ask.question))}。`,
      {slots: slots.map(slot => slot.id), asks: open.map(ask => ask.id)});
  }

  async function compute(project_id: string, stop: AbortSignal): Promise<{version: number}> {
    const {input, run} = await unless(stop, async () => {
      const now = await opened(project_id);
      const {module, step_id, thing, setup: {slots}} = now;
      if (!thing) throw new ApiError('blocked', '这件事现在不能由软件算。');
      refuseOpen(now, []);
      const {steps} = await call('getProgress', {project_id});
      const {latest_version} = steps.find((step: {step_id: string}) => step.step_id === step_id);
      const {asks} = await look(now);
      refuseOpen(now, asks);
      // 只给、只记这次问了的：别的回答和这次的结果没有关系
      const choices = choicesOf(asks, answersOf(now));
      const files = await locate(now, stop);
      const run = await calculator.run(module.id, files, Object.fromEntries(choices.map(({id, value}) => [id, value])), stop);
      return {run: plainMarks(run as Json) as Run, input: {step_id, expected_version: latest_version ?? 0,
        used: Object.values(slots).flat(), engine: {...thing.engine, setup: {slots, choices: plainMarks(choices)} satisfies Basis}}};
    });
    // 标题就是一句话结论，做过的列表里看得到。太长的截短，整句和这一版一起存
    return write('saveComputed', {project_id, ...input, result: {...run.result, title: shortened(run.headline)}, headline: run.headline, view: run.view});
  }

  const slotFiles = z.record(text, z.array(z.strictObject({material_id: text, version: z.int().positive()})));
  const verbatim = z.string().min(1); // 问题的编号和选项照原样：里面可能是图层名，两头的空格也算
  return {
    // 十个板块，和每个板块能做的事。ready 是接入了：有模块，要软件算的也会算。slots 是要放什么，还没开始也能先给人看
    listThings: method({board: z.enum(BOARDS).optional()}, async ({board}) => {
      const known = new Map((await modules()).map(item => [item.id, item]));
      return CATALOG.filter(item => board === undefined || item.board === board).map(({things: entries, ...shelf}) => ({...shelf,
        things: entries.map(entry => {
          const module = known.get(entry.module_id ?? '');
          return {...entry, ready: module !== undefined && isReady(module), gives: module?.gives ?? null,
            by: module ? module.engines.includes('gpt') ? 'gpt' : '本机' : null, slots: thingFor(entry.module_id ?? '')?.slots ?? []};
        })}));
    }),

    openThing: method({module_id: text}, async ({module_id}) => {
      const module = (await modules()).find(item => item.id === module_id);
      if (!module || !isReady(module)) throw new ApiError('blocked', '这件事还没接入。');
      const project_id = randomUUID();
      await haveFolder(project_id); // 先有文件夹：建不了的时候，不留下一件空的
      await write('startAlone', {project_id, module_id, name: module.name});
      changed({project_id, what: '项目'});
      return {...await stateOf(await opened(project_id)), run: null};
    }, {holds: true}),

    // 放什么、答什么，都可以只写改了的；什么都不写就是再认一遍。
    // problem 是认不下去的原因；found 是认出来的，asks 是要问的，answer 是已经答的，给别的文件答的不算。
    // 写了 answers 就要写 shown：看到这些问题的那个回答里，各格放的是哪几份
    setThing: method({...project, slots: slotFiles.default({}), answers: z.record(verbatim, verbatim.nullable()).default({}), shown: slotFiles.optional()},
      async ({project_id, slots, answers, shown}) => {
        refuseRunning(project_id);
        const now = await inTurn(async () => {
          const before = await opened(project_id);
          return Object.keys(slots).length || Object.keys(answers).length ? change(before, {slots, answers, shown}) : before;
        });
        let looked: Looked = {found: null, asks: []};
        let problem: string | null = null;
        try {
          if (now.thing && !nothing(now.setup)) looked = await look(now);
        } catch (error) {
          if (!(error instanceof ApiError) || (error.details as {stopped?: true} | null)?.stopped) throw error;
          problem = error.message;
        }
        return {...await stateOf(now), found: looked.found, asks: looked.asks.map(ask => shownAsk(ask, now)), problem};
      }, {holds: true}),

    runThing: method(project, async ({project_id}) => {
      refuseRunning(project_id);
      const stop = new AbortController();
      running.set(project_id, stop);
      try {
        return await compute(project_id, stop.signal);
      } finally {
        running.delete(project_id);
        changed({project_id, what: '项目'});
      }
    }, {holds: true}),

    // 正在认的、正在算的都停。没有在做的，什么都不发生
    stopThing: method(project, ({project_id}) => {
      running.get(project_id)?.abort();
      looks.get(project_id)?.stop.abort();
      return null;
    }),

    readThing: method({...project, version: z.int().positive().optional()}, async ({project_id, version}) => {
      const now = await opened(project_id);
      await haveFolder(project_id).catch(() => {}); // 建不了也能看以前的结果，导入时会说
      return {...await stateOf(now), run: await shownRun(now, version)};
    }),

    // name 是存成了什么名字，取消了是 null
    exportThing: method({...project, version: z.int().positive()}, async ({project_id, version}) => {
      const now = await opened(project_id);
      const run = (await shownRun(now, version))!;
      if (!run.engine) throw new ApiError('blocked', '这一版不是软件算出来的，不能这样导出。');
      if (!now.thing) throw new ApiError('blocked', '现在的应用不会做这件事了，不能导出。');
      const {headline, result, view} = run;
      const sheets = [...now.thing.sheets({headline, result, view}), aboutSheet(now, run, (await filesIn(project_id)).flat())];
      const target = await desktop.saveFile(exportName(now, version));
      if (target === null) return {name: null};
      await writeXlsx(target, sheets);
      desktop.showInFolder(target);
      return {name: path.basename(target)};
    }, {holds: true}),
  };
}
