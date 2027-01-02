// 单独的进程怎么和主进程说话。Electron 的 utilityProcess 用 parentPort，普通子进程用 process.send，消息内容一样
type Port = {on(event: 'message', listener: (event: {data: unknown}) => void): void; postMessage(message: unknown): void};
const port = (process as unknown as {parentPort?: Port}).parentPort;

export function send(message: unknown): void {
  if (port) port.postMessage(message);
  else process.send!(message);
}

// 出了意料外的错就退出，由主进程处理
export function listen(answer: (request: any) => Promise<void>): void {
  const receive = (request: unknown) => {
    answer(request).catch(() => process.exit(1));
  };
  if (port) {
    port.on('message', event => receive(event.data));
  } else {
    process.on('message', receive);
    process.on('disconnect', () => process.exit());
  }
}
