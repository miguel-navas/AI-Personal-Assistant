import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import {createMailArrivals,mailDay} from '../mail/mail-arrivals.mjs';
import {createIrisServer} from '../server.mjs';

test('midnight is evaluated in Brasília, not UTC', () => {
  assert.equal(mailDay(new Date('2026-12-05T02:59:59Z')),'2026-12-04');
  assert.equal(mailDay(new Date('2026-12-05T03:00:00Z')),'2026-12-05');
});

test('arrivals aliases are stable only for the same account, day and server',async () => {
  let now=new Date('2026-12-04T15:00:00Z');
  const provider = {listArrivalIds:async()=>['opaque-provider-id','opaque-provider-id']};
  const read=createMailArrivals({gmail:provider,outlook:provider,now:()=>now});
  const first=await read(), second=await read();
  assert.deepEqual(first,second);
  assert.equal(first.accounts.gmail.ids.length,1);
  assert.notEqual(first.accounts.gmail.ids[0],first.accounts.outlook.ids[0]);
  assert.doesNotMatch(JSON.stringify(first),/opaque-provider-id/);
  now=new Date('2026-12-05T15:00:00Z');
  assert.notEqual((await read()).accounts.gmail.ids[0],first.accounts.gmail.ids[0]);
  assert.notEqual((await createMailArrivals({gmail:provider})()).generation,first.generation);
});

test('daily alert endpoint requires same origin and does not consult subject or flags',async t => {
  const gmail={listInbox:async()=>assert.fail('must not list headers'),
    unreadCount:async({day})=>{assert.equal(day,mailDay());return 3;},
    listArrivalIds:async({day})=>{assert.equal(day,mailDay());return ['gmail-private-id'];}};
  const server=createIrisServer({ollamaPort:1,gmail});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(base+'/api/mail/arrivals')).status,403);
  const response=await fetch(base+'/api/mail/arrivals',{headers:{'X-Iris-Mail':'arrivals','Sec-Fetch-Site':'same-origin'}});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  const data=await response.json();
  assert.equal(data.accounts.gmail.state,'ready');
  assert.equal(data.accounts.outlook.state,'not_connected');
  assert.equal(data.accounts.gmail.ids.length,1);
  const summary=await(await fetch(base+'/api/mail/summary',{headers:{'X-Iris-Mail':'summary','Sec-Fetch-Site':'same-origin'}})).json();
  assert.equal(summary.accounts.gmail.unreadCount,3);
});
