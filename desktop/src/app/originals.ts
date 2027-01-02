// 项目里登记过的每份资料，和它在项目文件夹里的原文
import {ApiError} from '../core/errors.ts';
import type {Workspace} from '../local/workspace.ts';
import type {Desk} from './local-method.ts';

export type File = {material_id: string; version: number; name: string; sha256: string; rel_path: string};

export function originals({current, workspace}: {current: () => Desk; workspace: Workspace}) {
  return {
    // 一份资料一组，里面是它的每一版，旧的在前
    async filesIn(project_id: string): Promise<File[][]> {
      const materials = await current().client.call('listMaterials', {project_id}) as any[];
      return materials.map(({material_id, versions}) => versions.map(({version, name, sha256, rel_path}: File) =>
        ({material_id, version, name, sha256, rel_path})));
    },

    // 在本机的位置，核对过和登记的一样
    async original(project_id: string, {rel_path, sha256}: File, stop?: AbortSignal): Promise<string> {
      const found = await workspace.locate(project_id, rel_path, sha256, stop);
      if (found.path !== null) return found.path;
      throw found.state === '找不到' ? new ApiError('not_found', '项目文件夹里找不到这份文件，请重新导入。')
        : new ApiError('changed', '项目文件夹里的这份文件被改过，和登记的不一样，请重新导入原来的那份。');
    },
  };
}
