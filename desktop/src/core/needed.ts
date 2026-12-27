import {conclusionState, definitionOf, neededBy, neverStarted, parentInputs, taskOf, versionAt} from './basis.ts';
import type {Read} from './basis.ts';
import {upstream} from './module-definition.ts';

export type Conclusion = {id: string; project_id: string};

// 从这几步往前，它们依据的结论。和前面的步骤一样找：排在它前面的、它用了整份成果的、
// 它列的结论和写这些结论的步骤，还有它用的上级结论（不再往上级项目里面找）。
// 一步写明跳过的，只在从它往前的路上不找；别的路用到了照样要确认。
// 没做的按需步骤写的结论不算，它前面的照算
export function neededConclusions(ctx: Read, projectId: string, stepIds: string[]): Conclusion[] {
  const {db} = ctx;
  const def = definitionOf(db, projectId);
  const byId = new Map(def.steps.map(step => [step.id, step]));
  const found = new Map<string, Conclusion>();
  const add = (item: Conclusion) => found.set(`${item.project_id}:${item.id}`, item);

  const look = (id: string) => {
    const step = byId.get(id)!;
    const task = taskOf(db, projectId, id)!;
    const own = task.submitted_version === null ? [] : versionAt(db, task.id, task.submitted_version).waived;
    const started = !neverStarted(ctx, task.id, step);
    const {steps, conclusions, parents} = started ? neededBy(ctx, projectId, step, own) : {steps: [], conclusions: [], parents: []};
    const behind = [...upstream(byId, id)].map(item => byId.get(item)!);
    return {
      own, started, conclusions, parents,
      concludes: step.concludes,
      before: new Set([...step.after, ...steps.map(item => item.step.id)]),
      // 从这一步往前还碰得到的编号
      ahead: new Set([...behind.flatMap(item => [item.id, ...item.concludes]),
        ...[step, ...behind].flatMap(item => parentInputs(db, projectId, item).map(parent => parent.id))]),
    };
  };
  const looked = new Map<string, ReturnType<typeof look>>(); // 同一步会从好几条路走到，库只查一次
  const at = (id: string) => looked.get(id) ?? looked.set(id, look(id)).get(id)!;

  const visited = new Map<string, Set<string>[]>();
  const visit = (id: string, skippedAfter: Iterable<string>) => {
    const {own, before, conclusions, parents, ahead} = at(id);
    // 前面已经碰不到的跳过不用再带，不然每条路都不一样，步骤一多就找不完
    const waived = new Set([...skippedAfter, ...own].filter(item => ahead.has(item)));
    const earlier = visited.get(id) ?? [];
    if (earlier.some(fewer => [...fewer].every(item => waived.has(item)))) return; // 跳过得更少的那次已经找全了
    visited.set(id, [...earlier, waived]);

    const steps = [...before].filter(item => !waived.has(item));
    const listed = conclusions.filter(item => !waived.has(item.id) && !waived.has(item.writer));
    const written = steps.flatMap(item => at(item).started ? at(item).concludes : []).filter(item => !waived.has(item));
    for (const item of [...listed.map(item => item.id), ...written]) add({id: item, project_id: projectId});
    parents.filter(item => !waived.has(item.id)).forEach(add);
    for (const item of new Set([...steps, ...listed.map(item => item.writer)])) visit(item, waived);
  };

  for (const id of new Set(stepIds)) visit(id, []);
  return [...found.values()];
}

// 别的项目要用这条结论时还要看：写它的那一步依据的内容是不是都已确认。
// 依据里又有更上一级的结论，就接着往上看，不管隔几级。
// 查过的记在 known 里，一次要查好几条时共用一份，不然每多一级都要成倍地重查
export function restsOnConfirmed(ctx: Read, projectId: string, conclusion: string, known: Map<string, boolean>): boolean {
  const key = `${projectId}:${conclusion}`;
  const earlier = known.get(key);
  if (earlier !== undefined) return earlier;
  const writer = definitionOf(ctx.db, projectId).steps.find(step => step.concludes.includes(conclusion))!;
  const confirmed = neededConclusions(ctx, projectId, [writer.id]).every(({id, project_id}) =>
    conclusionState(ctx, project_id, id) === '已确认' && (project_id === projectId || restsOnConfirmed(ctx, project_id, id, known)));
  known.set(key, confirmed);
  return confirmed;
}
