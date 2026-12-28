// node render.mjs page.html out-prefix : page posts named PNG blobs to /save/<name>
import { createRequire } from 'node:module';import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import { fileURLToPath } from 'node:url';const here=path.dirname(fileURLToPath(import.meta.url));
const pw=createRequire(import.meta.url)('playwright');const [,,pg,q='']=process.argv;let done;const fin=new Promise(r=>done=r);
const srv=http.createServer((req,r)=>{const u=req.url.split('?')[0];
 if(req.method==='POST'){const b=[];req.on('data',d=>b.push(d));req.on('end',()=>{if(u==='/done')done();else fs.writeFileSync(path.join(process.cwd(),path.basename(u)),Buffer.concat(b));r.end('ok');});return;}
 const f=u==='/'?path.join(here,pg):u.startsWith('/dist')?path.join(here,'..',u):path.join(process.cwd(),path.basename(u));r.setHeader('content-type',f.endsWith('.html')?'text/html':f.endsWith('js')?'text/javascript':'application/octet-stream');fs.readFile(f,(e,b)=>{if(e){r.writeHead(404);if(!f.endsWith('.ico')){console.log('missing',f);done();}}r.end(b||'');});});
await new Promise(r=>srv.listen(0,r));const b=await pw.chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-proxy-server']});const p=await b.newPage();p.on('console',m=>console.log(m.text().slice(0,800)));p.on('pageerror',e=>{console.log('ERR',e.message);done();});
await p.goto(`http://127.0.0.1:${srv.address().port}/?${q}`);await Promise.race([fin,new Promise(r=>setTimeout(()=>{console.log('timeout');r();},170000))]);process.exit(0);
