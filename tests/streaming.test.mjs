import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { createIrisServer } from '../server.mjs';

const IP = '127.0.0.1';
const model = 'gemma:latest';
const digest = 'a72c7f4d0a15522df81486d13ce432c79e191bda2558d024fbad4362c4f7cbf8';
const frame = (content, done = false, extra = {}) =>
  JSON.stringify({ model, message: { role: 'assistant', content }, done, ...extra }) + '\n';

async function setup(t, onChat, idleTimeout = 3000) {
  const upstream = http.createServer(async (req, res) => {
    req.resume();
    await once(req, 'end');
    const json = (value) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
    if (req.url === '/api/tags') json({ models: [{ name: model, digest, size: 10, details: { format: 'gguf' } }] });
    else if (req.url === '/api/show') json({ details: { format: 'gguf' }, capabilities: ['completion'] });
    else if (req.url === '/api/chat') {
      assert.equal(req.headers.accept, 'application/x-ndjson');
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      onChat(res);
    } else res.writeHead(404).end();
  });
  upstream.listen(0, IP);
  await once(upstream, 'listening');
  const iris = createIrisServer({ ollamaPort: upstream.address().port, timeoutMs: idleTimeout });
  iris.listen(0, IP);
  await once(iris, 'listening');
  t.after(() => { for (const server of [iris, upstream]) { server.close(); server.closeAllConnections(); } });
  const origin = 'http://' + IP + ':' + iris.address().port;
  return (signal, originHeader = origin) => fetch(origin + '/api/chat', {
    method: 'POST', signal, headers: {
      'Content-Type': 'application/json', Accept: 'text/plain', Origin: originHeader,
    }, body: JSON.stringify({ messages: [{ role: 'user', content: 'Teste' }] }),
  });
}

test('passes the first delta before completion and decodes split UTF-8', async t => {
  let finish;
  const ask = await setup(t, res => {
    const first = Buffer.from(frame('Íris '));
    const split = first.indexOf(Buffer.from('Í')) + 1;
    res.write(first.subarray(0, split));
    setTimeout(() => res.write(first.subarray(split)), 10);
    finish = () => res.end(frame('pronta.', true));
  });
  const response = await ask();
  assert.match(response.headers.get('content-type'), /^text\/plain;/);
  const reader = response.body.getReader();
  assert.equal(Buffer.from((await reader.read()).value).toString(), '{"delta":"Íris "}\n');
  finish();
  let remaining = '';
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    remaining += Buffer.from(chunk.value).toString();
  }
  assert.equal(remaining, '{"delta":"pronta."}\n{"done":true}\n');
});

for (const [name, invalid] of [
  ['terminator missing', ''],
  ['malformed frame', '{\n'],
  ['remote metadata', frame('should not appear', true, { remote_host: 'invalid.example' })],
  ['tool calls', frame('', true, { message: { role: 'assistant', content: '', tool_calls: [{}] } })],
  ['oversize output', frame('x'.repeat(8000), true)],
]) {
  test('rejects partial stream with ' + name, async t => {
    const ask = await setup(t, res => res.end(frame('Partial') + invalid));
    assert.equal(await (await ask()).text(), '{"delta":"Partial"}\n{"error":502}\n');
  });
}

test('aborts the local response when the browser cancels', async t => {
  let upstreamClosed;
  const closed = new Promise(resolve => { upstreamClosed = resolve; });
  const ask = await setup(t, res => { res.once('close', upstreamClosed); res.write(frame('Partial')); });
  const ctrl = new AbortController();
  const res = await ask(ctrl.signal);
  await res.body.getReader().read();
  ctrl.abort();
  await Promise.race([closed, new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error('Upstream stayed open')), 1000);
    timer.unref();
  })]);
});

test('does not expose streaming to another origin', async t => {
  const ask = await setup(t, () => assert.fail('Must not reach the model'));
  assert.equal((await ask(undefined, 'http://elsewhere.invalid')).status, 403);
});

test('reports a timeout without completing the partial response', async t => {
  const ask = await setup(t, res => res.write(frame('Partial')), 250);
  assert.equal(await (await ask()).text(), '{"delta":"Partial"}\n{"error":504}\n');
});
