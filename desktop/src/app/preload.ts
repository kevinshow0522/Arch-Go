// 在窗口里先跑的一小段，只把 window.ki 交给界面
import {contextBridge, ipcRenderer, webUtils} from 'electron';
import type {IpcRendererEvent} from 'electron';
import type {Change, Ki} from './channel.ts';

const ki: Ki = {
  call: (method, input) => ipcRenderer.invoke('ki', 'call', method, input),
  local: (method, input) => ipcRenderer.invoke('ki', 'local', method, input),
  onChange(listen) {
    const heard = (_event: IpcRendererEvent, change: Change) => listen(change);
    ipcRenderer.on('ki-change', heard);
    return () => { ipcRenderer.off('ki-change', heard); };
  },
  // 位置直接告诉主进程，界面只拿到编号
  pathOf(file) {
    const id = `拖入-${crypto.randomUUID()}`;
    ipcRenderer.send('ki-drop', id, webUtils.getPathForFile(file));
    return id;
  },
};

contextBridge.exposeInMainWorld('ki', ki);
