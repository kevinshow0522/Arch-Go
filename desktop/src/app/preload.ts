// 在窗口里先跑的一小段，只把 window.ki 交给界面
import {contextBridge} from 'electron';

contextBridge.exposeInMainWorld('ki', {});
