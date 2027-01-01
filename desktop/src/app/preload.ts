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
  pathOf: file => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld('ki', ki);
