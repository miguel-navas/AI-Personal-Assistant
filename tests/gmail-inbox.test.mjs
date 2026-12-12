import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createIrisServer } from '../server.mjs';
import { desktopClient, tokenRequest } from '../calendar/google-oauth.mjs';
import { GMAIL_METADATA_SCOPE } from '../mail/gmail-metadata.mjs';

test('both panel and chat use only the authorized Gmail metadata', async t => {
  const calls = [];
  const server = createIrisServer({ ollamaPort:1, gmail:{ async listInbox() {
    calls.push('inbox');
    return [{from:'Teste',subject:'Assunto fictício',receivedAt:'2026-12-03T10:00:00.000Z',body:'NÃO EXIBIR'}];
  } } });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(res => server.close(res)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const url = origin + '/api/gmail/inbox?view=unread';
  assert.equal((await fetch(url)).status,403);
  const inbox = await fetch(url,{ headers:{'Sec-Fetch-Site':'same-origin','X-Iris-Gmail':'inbox'} });
  assert.equal(inbox.status,200);
  const oldView = await fetch(origin+'/api/gmail/inbox?view=recent', { headers:{'Sec-Fetch-Site':'same-origin','X-Iris-Gmail':'inbox'} });
  assert.equal(oldView.status,400);
  assert.equal(inbox.headers.get('cache-control'),'no-store');
  assert.deepEqual(await inbox.json(),{ state:'ready',messages:[{from:'Teste',subject:'Assunto fictício',receivedAt:'2026-12-03T10:00:00.000Z'}] });
  const ask = async content => (await fetch(origin+'/api/chat',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({messages:[{role:'user',content}]})
  })).json();
  const reply = await ask('Mostre meus e-mails recentes');
  assert.equal(reply.source,'gmail');
  assert.match(reply.text,/Assunto fictício/);
  assert.doesNotMatch(reply.text,/NÃO EXIBIR/);
  assert.match((await ask('Resuma o conteúdo do meu e-mail')).text,/Não abro conteúdo/);
  assert.match(reply.text,/não lidos/);
  assert.deepEqual(calls,['inbox','inbox']);
});

test('Gmail requires explicit metadata consent and rejects broader authorization',async () => {
  const client = desktopClient({installed:{client_id:'synthetic.apps.googleusercontent.com'}});
  const fields = {grant_type:'authorization_code'};
  function fetchImpl(scope) {
    return async () => new Response(JSON.stringify({
      access_token:'test-token',refresh_token:'test-refresh',token_type:'Bearer',expires_in:3600,scope,
    }));
  }
  await tokenRequest(client,fields,{scope:GMAIL_METADATA_SCOPE,fetchImpl:fetchImpl(GMAIL_METADATA_SCOPE)});
  await assert.rejects(tokenRequest(client,fields,{scope:GMAIL_METADATA_SCOPE,fetchImpl:fetchImpl(undefined)}),/invalid_token_response/);
  await assert.rejects(tokenRequest(client,fields,{scope:GMAIL_METADATA_SCOPE,fetchImpl:fetchImpl(GMAIL_METADATA_SCOPE+' https://mail.google.com/')}),/invalid_token_response/);
});
