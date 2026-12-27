// Windows 上文件名不分大小写，同一个字还可能有两种编码写法
export const sameName = (name: string) => name.normalize('NFC').toLowerCase();
