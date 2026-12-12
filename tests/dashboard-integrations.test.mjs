import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createIrisServer } from '../server.mjs';
import { createGmailMetadataProvider } from '../mail/gmail-metadata.mjs';

test('Gmail queries the Inbox message count without requesting subjects',async () => {
  const gmail = createGmailMetadataProvider({getAccessToken: async () => 'mock-token',fetchImpl:async (url, req) => {
    assert.equal(url.origin + url.pathname,'https://gmail.googleapis.com/gmail/v1/users/me/labels/INBOX');
    assert.equal(url.searchParams.get('fields'),'messagesUnread');
    assert.equal(req.method,'GET');
    return new Response('{"messagesUnread":87}',{headers:{'Content-Type':'application/json'}});
  }});
  assert.equal(await gmail.unreadCount(),87);
});

test('local dashboard separates counts, outage and disconnected state',async t => {
  const gmail={listInbox:async()=>[],unreadCount:async()=>87};
  const outlook={unreadCount:async()=>{throw Object.assign(new Error(),{code:'not_connected'});},
    listInbox:async()=>[]};
  const server = createIrisServer({ollamaPort:1,gmail,outlook,readWeather:async()=>({city:'Santo André, SP'})});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  const headers={'Sec-Fetch-Site':'same-origin','X-Iris-Mail':'summary'};
  assert.equal((await fetch(base+'/api/mail/summary')).status,403);
  const resp=await fetch(base+'/api/mail/summary',{headers});
  assert.equal(resp.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(await resp.json(),{state:'ready',accounts:{gmail:{state:'ready',unreadCount:87},outlook:{state:'not_connected'}}});
  const weather=await fetch(base+'/api/weather/today',{headers});
  assert.deepEqual(await weather.json(),{state:'ready',forecast:{city:'Santo André, SP'}});
});
