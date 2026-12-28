// Only the WebView for this running instance receives the private session cookie.
import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {app, stopAllServices} from './server/index.js';
const key = randomBytes(32).toString('hex');
const local = http.createServer((req,res)=>{
  if (!(req.headers.cookie || '').split(/;\s*/).includes('nasven_session='+key)) {
    res.writeHead(403); res.end(); return;
  }
  app(req,res);
});
local.listen(0,'127.0.0.1',()=>console.log('NASVEN_READY '+local.address().port+' '+key));
process.on('SIGTERM',()=>{stopAllServices();local.close();process.exit(0);});
