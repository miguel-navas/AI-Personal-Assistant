import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createIrisServer } from '../server.mjs';
import { createAgendaDayReader, localDayWindow } from '../calendar/agenda-day.mjs';

const path = '/api/agenda/day?date=2026-12-04';
const headers = { 'Sec-Fetch-Site': 'same-origin', 'X-Iris-Agenda': 'day' };
async function serve(t, options = {}) {
  const server = createIrisServer({ ollamaPort: 1, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('the calendar date is validated and bounds use local midnight', () => {
  assert.deepEqual(localDayWindow('2026-12-04'), {
    start: new Date(2026, 11, 4).toISOString(), end: new Date(2026, 11, 5).toISOString(),
  });
  for (const invalid of ['2026-02-29', '2026-13-01', '0000-01-01', '', undefined])
    assert.equal(localDayWindow(invalid), null);
  assert.ok(localDayWindow('2028-02-29'));
});

test('a same-origin panel request returns a single selected day without calling the model', async t => {
  const dayEvent = { title: 'Teste fictício', allDay: true, start: '2026-12-04', end: '2026-12-05' };
  const seen = [];
  const origin = await serve(t, { readAgendaDay: createAgendaDayReader({
    async listEvents(options) {
      seen.push(options);
      return [
        { title: 'Dia anterior', allDay: true, start: '2026-12-03', end: '2026-12-04' },
        { ...dayEvent, description: 'Não enviar' },
      ];
    },
  }) });
  const response = await fetch(origin + path, { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { state: 'ready', source: 'google', date: '2026-12-04', events: [dayEvent] });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].start, localDayWindow('2026-12-04').start);
});

test('the agenda requires local same-origin browser access and an unambiguous valid date', async t => {
  const origin = await serve(t, { readAgendaDay: async () => assert.fail('Provider should not be reached') });
  assert.equal((await fetch(origin + path)).status, 403);
  assert.equal((await fetch(origin + path, { headers: { ...headers, Origin: 'https://example.test' } })).status, 403);
  assert.equal((await fetch(origin + path, { method: 'POST', headers })).status, 405);
  for (const query of ['/api/agenda/day?date=2026-02-30', path + '&date=2026-12-05'])
    assert.equal((await fetch(origin + query, { headers })).status, 400);
});

test('empty, reconnect and unavailable are distinct; an unconfigured server has no panel API', async t => {
  const origin = await serve(t, { readAgendaDay: async date => {
    if (date.endsWith('05')) throw Object.assign(new Error('private technical detail'), { code: 'not_connected' });
    if (date.endsWith('06')) throw new Error('private technical detail');
    return [];
  } });
  for (const [date, status, state] of [['04', 200, 'ready'], ['05', 503, 'reconnect'], ['06', 502, 'unavailable']]) {
    const response = await fetch(origin + path.slice(0, -2) + date, { headers });
    assert.equal(response.status, status);
    const body = await response.json();
    assert.equal(body.state, state);
    if (status === 200) assert.deepEqual(body.events, []);
    else assert.deepEqual(body, { state });
  }
  const demo = await serve(t);
  assert.equal((await fetch(demo + path, { headers })).status, 404);
});
