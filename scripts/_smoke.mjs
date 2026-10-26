import { createServer } from 'node:http';
import { createQaServer } from './qa-server.mjs';
const pw = await import(process.env.HOME + '/dev/docstutor-st-work/node_modules/playwright/index.mjs');
const root = (process.env.HOME + '/dev/marinara-anon-lumi-work/publish');
const qa = await createQaServer(root);
const server = createServer(async (req, res) => {
  let body=''; for await (const c of req) body+=c;
  try { const r = await qa.handle({ method: req.method, pathname: new URL(req.url,'http://x').pathname, session: 's1', body }); res.setHeader('content-type', r.type); res.end(r.body);} catch(e){ console.log('SRV', req.url, String(e).slice(0,150)); res.statusCode=404; res.end(String(e)); }
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const port=server.address().port;
const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors=[]; page.on('pageerror',e=>errors.push('pageerror '+e.message)); page.on('console',m=>{ if(m.type()==='error'||m.type()==='warning') errors.push(m.type()+' '+m.text()+' '+JSON.stringify(m.location())) });
await page.goto(`http://127.0.0.1:${port}/qa/harness.html`);
await page.waitForFunction(()=>window.qa?.ready);
await page.waitForTimeout(800);
await page.evaluate(()=>qa.openTab('memory'));
await page.waitForTimeout(600);
await page.screenshot({path:'/tmp/shot-drawer-memory.png'});
await page.evaluate(()=>qa.openTab('community'));
await page.waitForTimeout(400);
await page.screenshot({path:'/tmp/shot-drawer-community.png'});
await page.evaluate(()=>qa.clickAction('memory-open'));
await page.waitForTimeout(1200);
await page.screenshot({path:'/tmp/shot-memory.png'});
console.log(errors);
console.log(qa.requests.filter(r=>!r.includes('__')).slice(0,20));
await browser.close(); server.close();
