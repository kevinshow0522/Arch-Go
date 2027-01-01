// 导入用的本机方法：选文件、看核对表、导入。窗口里只有编号，文件在本机的位置留在这里
import path from 'node:path';
import {z} from 'zod';
import {ApiError} from '../core/errors.ts';
import {decide} from '../local/import.ts';
import type {Preview} from '../local/import-check.ts';
import type {Workspace} from '../local/workspace.ts';
import type {Change} from './channel.ts';
import {method, project, text} from './local-method.ts';
import type {Desk, Desktop} from './local-method.ts';

export function importMethods({current, workspace, desktop, changed}:
  {current: () => Desk; workspace: Workspace; desktop: Desktop; changed(change: Change): void}) {
  // 选的文件一直留着；核对过的，同一个项目再核对一次就换成新的
  let lastId = 0;
  const chosen = new Map<string, string>();
  const previews = new Map<string, Map<string, Preview>>();

  // 拖进来的。位置由预加载的那一段直接告诉主进程，界面碰不到；编出来的文件没有位置
  function dropped(id: unknown, file: unknown): void {
    if (typeof id === 'string' && typeof file === 'string' && path.isAbsolute(file)) chosen.set(id, file);
  }

  const methods = {
    chooseFiles: method({what: z.enum(['文件', '文件夹'])}, async ({what}) => ({
      files: (await desktop.chooseFiles(what)).map(file => {
        const id = `选中-${++lastId}`;
        chosen.set(id, file);
        return {id, name: path.basename(file) || '磁盘根目录'};
      }),
    })),

    // files 里是 chooseFiles 或者 window.ki.pathOf 给的编号。别的一律不认，不然界面出了问题，本机的文件随便哪份都能读
    previewImport: method({...project, files: z.array(text).min(1), many: z.boolean().default(false)}, async ({project_id, files, many}) => {
      await workspace.check(project_id);
      const paths = files.flatMap(id => chosen.get(id) ?? []);
      if (paths.length < files.length) throw new ApiError('invalid', '没有认出选的文件，请重新选一次。');
      const found = await current().importer.previewImport(project_id, paths, {many});
      const listed = new Map(found.files.map(file => [`核对-${++lastId}`, file]));
      previews.set(project_id, listed);
      return {files: [...listed].map(([id, {path: _path, modified: _modified, ...shown}]) => ({id, ...shown})), skipped: found.skipped};
    }, {holds: true}),

    // 只能导入核对过的。as 只有“同名”的必须写；“已有”的照样能再导入，用来补回丢了的、按新的后缀再读
    runImport: method({...project, files: z.array(z.strictObject({id: text, as: z.enum(['新版', '另一份']).optional()})).min(1)},
      async ({project_id, files}) => {
        await workspace.check(project_id);
        const items = files.map(({id, as}) => {
          const file = previews.get(project_id)?.get(id);
          if (!file) throw new ApiError('changed', '这份核对表已经旧了，请重新选一次文件。');
          if (file.kind === '同名' && !as) throw new ApiError('invalid', '有同名的文件还没有选：是新版，还是另一份。', {id});
          return decide(file, as);
        });
        const results = await current().importer.runImport(project_id, items);
        changed({project_id, what: '资料'});
        return results.map((result, i) => ({id: files[i]!.id, ...result}));
      }, {holds: true}),

    // 上次关应用或者应用中途没了，没导完的。应用不自己接着导，要问用户
    unfinishedImports: method({}, () => current().importer.unfinishedImports()),

    // go_on 是 false：不导了，清单扔掉
    resumeImport: method({...project, go_on: z.boolean()}, async ({project_id, go_on}) => {
      if (go_on) await workspace.check(project_id);
      const results = await current().importer.resumeImport(project_id, go_on);
      changed({project_id, what: '资料'});
      return results;
    }, {holds: true}),
  };
  return {methods, dropped};
}
