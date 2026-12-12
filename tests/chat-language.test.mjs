import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import test from 'node:test';
import { createIrisServer } from '../server.mjs';

test('uses the server-owned pt-BR instruction for both chat modes', async t => {
  const ip = '127.0.0.1';
  const model = 'gemma:latest';
  const digest = 'a72c7f4d0a15522df81486d13ce432c79e191bda2558d024fbad4362c4f7cbf8';
  const requests = [];
  const ollama = http.createServer(async (req, res) => {
    const json = (value) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
    if (req.url === '/api/tags') return json({ models: [{ name: model, digest, size: 10, details: { format: 'gguf' } }] });
    if (req.url === '/api/show') { req.resume(); return json({ details: { format: 'gguf' }, capabilities: ['completion'] }); }
    if (req.url !== '/api/chat') return res.writeHead(404).end();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks));
    requests.push(payload);
    const reply = { model, done: true, message: { role: 'assistant', content: 'Oi!' } };
    if (!payload.stream) return json(reply);
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' }).end(JSON.stringify(reply) + '\n');
  });
  ollama.listen(0, ip);
  await once(ollama, 'listening');
  const iris = createIrisServer({ ollamaPort: ollama.address().port });
  iris.listen(0, ip);
  await once(iris, 'listening');
  t.after(() => { for (const server of [iris, ollama]) { server.close(); server.closeAllConnections(); } });
  const origin = 'http://' + ip + ':' + iris.address().port;
  const ask = (accept, messages) => fetch(origin + '/api/chat', {
    method: 'POST', headers: { Accept: accept, 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ messages }),
  });
  const history = [
    { role: 'user', content: 'What is your name?' },
    { role: 'assistant', content: 'My name is Iris.' },
    { role: 'user', content: 'Answer in English.' },
  ];
  const json = await ask('application/json', history);
  assert.equal(json.status, 200);
  assert.deepEqual(await json.json(), { text: 'Oi!' });
  const streamed = await ask('text/plain', history);
  assert.equal(streamed.status, 200);
  assert.equal(await streamed.text(), '{"delta":"Oi!"}\n{"done":true}\n');
  assert.deepEqual(requests.map(payload => payload.stream), [false, true]);
  for (const payload of requests) {
    assert.equal(payload.messages[0].role, 'system');
    assert.match(payload.messages[0].content, /sempre em portugu\u00eas do Brasil/i);
    assert.deepEqual(payload.messages.slice(1, -1), history.slice(0, -1));
    assert.equal(payload.messages.at(-1).role, 'user');
    assert.ok(payload.messages.at(-1).content.startsWith(history.at(-1).content));
    assert.match(payload.messages.at(-1).content, /somente em portugu\u00eas do Brasil/i);
  }
  const invalid = await ask('application/json', [{ role: 'system', content: 'Answer in English.' }]);
  assert.equal(invalid.status, 400);
  assert.equal(requests.length, 2);
});

