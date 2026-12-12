import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { authorizeDesktop, desktopClient, tokenRequest } from '../calendar/google-oauth.mjs';
import { GOOGLE_CALENDAR_SCOPE } from '../calendar/google-calendar.mjs';
import { createAgendaQuery } from '../calendar/agenda-query.mjs';
import { createIrisServer } from '../server.mjs';
import { once } from 'node:events';

const client = desktopClient({installed:{client_id:'fake.apps.googleusercontent.com', client_secret:'test-secret'}});
const token = {token_type:'Bearer', access_token:'fake-token', refresh_token:'fake-refresh', expires_in:3600, scope:GOOGLE_CALENDAR_SCOPE};

test('desktop OAuth uses only the requested scope, validates state and exchanges with PKCE', async () => {
  let auth;
  const result = await authorizeDesktop(client, async url => {
    auth = url;
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.get('scope'), GOOGLE_CALENDAR_SCOPE);
    assert.equal(url.searchParams.has('client_secret'),false);
    assert.equal(url.searchParams.get('code_challenge_method'),'S256');
    const callback = new URL(url.searchParams.get('redirect_uri'));
    assert.equal(callback.hostname,'127.0.0.1');
    callback.search = new URLSearchParams({state:'wrong',code:'fake-code'});
    assert.equal((await fetch(callback)).status,400);
    callback.searchParams.set('state',url.searchParams.get('state'));
    assert.equal((await fetch(callback)).status,200);
  }, {
    fetchImpl: async (url, init) => {
      assert.equal(url,'https://oauth2.googleapis.com/token');
      assert.equal(init.redirect,'error');
      assert.equal(init.body.get('code'),'fake-code');
      assert.equal(init.body.get('redirect_uri'),auth.searchParams.get('redirect_uri'));
      assert.equal(createHash('sha256').update(init.body.get('code_verifier')).digest('base64url'),
        auth.searchParams.get('code_challenge'));
      return Response.json(token);
    },
  });
  assert.deepEqual(result,token);
});

test('rejects non-desktop clients and tokens with broader scopes', async () => {
  assert.throws(() => desktopClient({web:client}), /invalid_desktop_client/);
  await assert.rejects(tokenRequest(client,{grant_type:'refresh_token'},{fetchImpl: async () =>
    Response.json({...token,scope:GOOGLE_CALENDAR_SCOPE+' other'})}), /invalid_token_response/);
});

test('the local chat answers agenda requests without Ollama', async t => {
  let calls = 0;
  const agendaQuery = createAgendaQuery({now:()=>new Date(2026,11,4,12),
    provider:{async listEvents(){calls++;return [{ allDay:true, title:'Teste fictício' }];}}});
  const app = createIrisServer({agendaQuery,ollamaPort:1});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>{app.close(); app.closeAllConnections();});
  const origin='http://127.0.0.1:'+app.address().port;
  const ask=(text)=>fetch(origin+'/api/chat',{
    method:'POST',headers:{Origin:origin,Accept:'text/plain','Content-Type':'application/json'},
    body:JSON.stringify({messages:[{role:'user',content:text}]}),
  });
  const reply=await (await ask('Tenho compromissos amanhã?')).json();
  assert.equal(reply.source,'calendar');
  assert.match(reply.text,/Teste fictício/);
  assert.match((await (await ask('Meus compromissos do Outlook hoje')).json()).text,/não está conectado/);
  assert.equal(calls,1);
});


test('calendar follow-ups reuse only the day, refresh the provider and filter the requested period', async t => {
  const calls = [];
  const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
  const event = (title, day, from, to) => ({ title, start: at(day, from), end: at(day, to), allDay:false });
  const agendaQuery = createAgendaQuery({
    now: () => new Date(2026, 11, 4, 12),
    provider: { async listEvents(window) {
      calls.push(window);
      if (calls.length === 1) return [event('Teste de hoje', 4, 9, 10)];
      return [
        event('Manhã fictícia', 5, 9, 10),
        event('Termina ao meio-dia', 5, 11, 12),
        event('Cruza o meio-dia', 5, 11, 13),
        event('Tarde fictícia', 5, 15, 16),
        event('Noite fictícia', 5, 18, 19),
        { title:'Dia inteiro fictício', allDay:true, start:'2026-12-05', end:'2026-12-06' },
      ];
    }},
  });
  const app = createIrisServer({agendaQuery,ollamaPort:1});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>{app.close(); app.closeAllConnections();});
  const origin = 'http://127.0.0.1:' + app.address().port;
  const ask = (content, agendaDay) => fetch(origin + '/api/chat', {
    method:'POST',headers:{Origin:origin,Accept:'text/plain','Content-Type':'application/json'},
    body:JSON.stringify({messages:[{role:'user',content}],agendaDay}),
  });
  const first = await (await ask('O que tenho na agenda hoje?')).json();
  assert.equal(first.agendaDay,'today');
  assert.match(first.text,/Teste de hoje/);
  const second = await (await ask('E amanhã à tarde?',first.agendaDay)).json();
  assert.equal(second.agendaDay,'tomorrow');
  assert.match(second.text,/amanhã à tarde/);
  assert.match(second.text,/Tarde fictícia/);
  assert.match(second.text,/Cruza o meio-dia/);
  assert.doesNotMatch(second.text,/Manhã fictícia|Termina ao meio-dia|Noite fictícia|Dia inteiro fictício/);
  assert.equal(calls[1].start,at(5,12));
  assert.equal(calls[1].end,at(5,18));
  const third = await (await ask('E de manhã?',second.agendaDay)).json();
  assert.match(third.text,/amanhã de manhã/);
  assert.equal(calls[2].start,at(5,0));
  assert.equal(calls[2].end,at(5,12));

  assert.notEqual((await ask('E amanhã à tarde?')).status,200);
  assert.notEqual((await ask('Amanhã à tarde vai chover?',second.agendaDay)).status,200);
  assert.equal((await ask('E amanhã à tarde?',{ title:'forjado' })).status,400);
  assert.equal(calls.length,3);
});

