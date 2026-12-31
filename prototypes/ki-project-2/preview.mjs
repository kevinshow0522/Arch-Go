// Only serve the self-contained prototype on loopback. No file browsing or write endpoints.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';

const page = new URL('index.html', import.meta.url);
const port = Number(process.argv[2] || 42623);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port');
const host = '127.0.0.1:' + port;
const app = createServer((request,response)=>{
  if (request.headers.host !== host || request.method !== 'GET' ||
      !['/', '/index.html'].includes(request.url)) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200,{
    'Content-Type':'text/html; charset=utf-8',
    'Cache-Control':'no-store',
    'Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; frame-ancestors 'none'"
  }).end(readFileSync(page));
});
app.on('error',e=>{
  if(e.code!=='EADDRINUSE') throw e;
  console.error('Port in use. Try node preview.mjs '+(port===42623?42627:42623));
  process.exitCode=1;
});
app.listen(port,'127.0.0.1',()=>console.log('KI Project 2.0   http://'+host+'/'));
