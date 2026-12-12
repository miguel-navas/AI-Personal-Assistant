import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createIrisServer } from '../server.mjs';
import { claudeUsage, codexUsage, createUsageReader } from '../usage/usage.mjs';

const now = Date.UTC(2026,11,4,19);
const resetsAt = now / 1000 + 1800;

test('Codex retains only quota windows and requested aggregate, including zero', () => {
  const raw = { rateLimitsByLimitId: { codex: { primary: { windowDurationMins: 300, usedPercent: 0, resetsAt },
    secondary: { windowDurationMins: 10080, usedPercent: 3, resetsAt }}}, account: 'not-returned' };
  const activity = { dailyUsageBuckets: [{startDate:'2026-12-03',tokens:22},{startDate:'2026-12-04',tokens:0}] };
  assert.deepEqual(codexUsage(raw, activity, now), {observedAt:now, windows:[
    {percent:0, reset:resetsAt*1000, minutes:300},{percent:3,reset:resetsAt*1000,minutes:10080}],
    daily:{date:'2026-12-04',tokens:0}});
  assert.equal(codexUsage({rateLimits:{limitId:'other', ...raw.rateLimitsByLimitId.codex}}, null, now), null);
});

test('Claude never treats absent, stale or expired windows as unused', () => {
  const snapshot={observedAt:now-1000,fiveHour:{usedPercentage:0,resetsAt},sevenDay:{usedPercentage:30,resetsAt:1}};
  assert.deepEqual(claudeUsage(snapshot,now)?.windows,[{percent:0,reset:resetsAt*1000,minutes:300}]);
  assert.equal(claudeUsage({...snapshot,observedAt:now-1800001},now),null);
  assert.equal(claudeUsage({observedAt:now},now),null);
});

test('one Codex read is shared and cached while Claude is read at each refresh', async () => {
  let reads = 0, queries = 0, clock = now;
  const fake = {observedAt:now,windows:[{percent:3,reset:now+3000,minutes:300}],daily:null};
  const run = createUsageReader({clock:()=>clock,query:async()=>{queries++;return fake},read:async()=>{reads++; return null}});
  await Promise.all([run(),run()]);
  assert.equal(queries,1);
  assert.equal(reads,2);
  clock += 5000;
  assert.deepEqual((await run()).chatgpt.windows,[]);
  clock += 300000;
  await run();
  assert.equal(queries,2);
});

test('only the local same-origin dashboard can request aggregates', async t => {
  let calls=0;
  const server = createIrisServer({ollamaPort:1,readAiUsage: async ()=>{calls++;return {chatgpt:null,claude:null};}});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  const route=base+'/api/ai-usage';
  assert.equal((await fetch(route)).status,403);
  const headers={'Sec-Fetch-Site':'same-origin','X-Iris-Usage':'dashboard'};
  assert.equal((await fetch(route,{headers:{...headers,Origin:'https://outside.example'}})).status,403);
  assert.equal(calls,0);
  const response=await fetch(route,{headers});
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{chatgpt:null,claude:null});
  const html=await (await fetch(base)).text();
  assert.ok(html.indexOf('id="ai-usage"') > html.indexOf('id="development-title"'));
  assert.match(await (await fetch(base+'/usage-panel.js')).text(), /% restante/);
});