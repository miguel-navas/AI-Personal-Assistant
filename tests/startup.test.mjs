import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createIrisServer } from '../server.mjs';

const IP = '127.0.0.1';
const model = 'gemma:latest';
const digest = 'a72c7f4d0a15522df81486d13ce432c79e191bda2558d024fbad4362c4f7cbf8';
const setup = async (t, { broken = false, preload = true, coldGate = Promise.resolve() } = {}) => {
  const calls = [];
  const fake = http.createServer(async (req, res) => {
    req.on('error', () => {});
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    calls.push({ url: req.url, body });
    const reply = (data) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (req.url === '/api/tags') reply({ models: [{ name: model, digest: broken ? 'wrong' : digest, size: 100, details: { format: 'gguf' } }] });
    else if (req.url === '/api/show') reply({ details: { format: 'gguf' }, capabilities: ['completion'] });
    else if (req.url === '/api/generate') { await coldGate; reply({ model, done: true, done_reason: 'load' }); }
    else if (req.url === '/api/chat') reply({ model, done: true, message: { role: 'assistant', content: 'Resposta local.' } });
    else res.writeHead(404).end();
  });
  fake.listen(0, IP);
  await new Promise(resolve => fake.once('listening', resolve));
  const iris = createIrisServer({ ollamaPort: fake.address().port, preload });
  iris.listen(0, IP);
  await new Promise(resolve => iris.once('listening', resolve));
  t.after(() => {
    for (const server of [iris, fake]) {
      server.close();
      server.closeAllConnections();
    }
  });
  const origin = 'http://' + IP + ':' + iris.address().port;
  const status = async () => (await (await fetch(origin + '/api/model-status')).json()).state;
  const ask = (where = origin) => fetch(origin + '/api/chat', {
    method:'POST', headers: { Origin: where, 'Content-Type':'application/json' },
    body: JSON.stringify({ messages: [{ role:'user', content:'Teste' }] }),
  });
  return { calls, origin, status, ask };
};
async function waitStatus(f, expected) {
  for(let n=0;n<80;n++){
    if(await f()===expected) return;
    await delay(25);
  }
  assert.equal(await f(),expected);
}

test('preload stays loading, preserves static UI, and only then permits chat', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  t.after(release);
  const app = await setup(t, { coldGate: gate });
  assert.equal(await app.status(), 'loading');
  assert.equal((await app.ask()).status,425);
  assert.equal((await fetch(app.origin)).status,200);
  assert.equal((await app.ask('http://elsewhere.invalid')).status,403);
  release();
  await waitStatus(app.status,'ready');
  const preload = app.calls.filter(x=>x.url==='/api/generate');
  assert.deepEqual(preload, [{url:'/api/generate',body:{model,stream:false,keep_alive:'5m'}}]);
  assert.deepEqual(await (await app.ask()).json(), { text:'Resposta local.' });
});

test('model not matching the local digest is never warmed', async t => {
  const app = await setup(t,{broken:true});
  await waitStatus(app.status,'unavailable');
  assert.equal((await app.ask()).status,503);
  assert.deepEqual(app.calls.map(x=>x.url), ['/api/tags']);
});

test('direct standalone mode makes no warming requests', async t => {
  const app = await setup(t,{preload:false});
  assert.equal(await app.status(),'ready');
  assert.equal(app.calls.length,0);
});
