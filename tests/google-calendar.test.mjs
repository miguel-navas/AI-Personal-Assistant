import assert from 'node:assert/strict';
import test from 'node:test';
import { createGoogleCalendarProvider } from '../calendar/google-calendar.mjs';

const period = { start: '2026-12-04T00:00:00-03:00', end: '2026-12-05T00:00:00-03:00' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const timed = (summary, visibility) => ({
  summary, visibility, description: 'Do not return this field', attendees: [{ email: 'noreply@example.test' }],
  start: { dateTime: '2026-12-04T10:00:00-03:00' }, end: { dateTime: '2026-12-04T11:00:00-03:00' },
});
const provider = (fetchImpl, token = 'test-token') =>
  createGoogleCalendarProvider({ fetchImpl, getAccessToken: async () => token });

test('reads only the primary calendar, requests recurrence expansion and projects each page', async () => {
  const calls = [];
  const list = provider(async (url, options) => {
    calls.push([url, options]);
    if (calls.length === 1) return json({ nextPageToken: 'opaque?', items: [
      { summary: 'Dia inteiro', start: { date: '2026-12-04' }, end: { date: '2026-12-05' } },
      timed('Reunião', 'default'),
    ] });
    return json({ items: [timed('Do not show title', 'private'), { status: 'cancelled' }] });
  });
  assert.deepEqual(await list.listEvents(period), [
    { source: 'google', title: 'Dia inteiro', allDay: true, start: '2026-12-04', end: '2026-12-05' },
    { source: 'google', title: 'Reunião', allDay: false, start: '2026-12-04T13:00:00.000Z', end: '2026-12-04T14:00:00.000Z' },
    { source: 'google', title: 'Evento privado', allDay: false, start: '2026-12-04T13:00:00.000Z', end: '2026-12-04T14:00:00.000Z' },
  ]);
  const [url, options] = calls[0];
  assert.equal(url.origin + url.pathname, 'https://www.googleapis.com/calendar/v3/calendars/primary/events');
  assert.equal(url.searchParams.get('timeMin'), '2026-12-04T03:00:00.000Z');
  assert.equal(url.searchParams.get('singleEvents'), 'true');
  assert.doesNotMatch(url.searchParams.get('fields'), /description|attendees|location/i);
  assert.equal(calls[1][0].searchParams.get('pageToken'), 'opaque?');
  assert.equal(options.method, 'GET');
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers.Authorization, 'Bearer test-token');
});

test('does not call Google without a session or for invalid dates', async () => {
  const list = provider(async () => assert.fail('Unexpected network call'), null);
  await assert.rejects(list.listEvents(period), { code: 'not_connected' });
  await assert.rejects(list.listEvents({ ...period, start: '2026-11-31T00:00:00Z' }), { code: 'invalid_period' });
  await assert.rejects(list.listEvents({ ...period, start: '2026-11-01T00:00:00Z' }), { code: 'invalid_period' });
});

test('an expired session or failed page does not look like an empty calendar', async () => {
  let count = 0;
  const list = provider(async () => ++count === 1
    ? json({ items: [timed('Real, but incomplete')], nextPageToken: 'page-2' })
    : json({ secret: 'Do not propagate server error' }, 401));
  await assert.rejects(list.listEvents(period), error => error.code === 'access_denied' && error.message === 'access_denied');
  assert.deepEqual(await provider(async () => json({ items: [] })).listEvents(period), []);
});

test('rejects malformed event data and repeated cursors', async () => {
  await assert.rejects(provider(async () => json({ items: [{ summary: 'No time' }] })).listEvents(period), { code: 'invalid_response' });
  await assert.rejects(provider(async () => json({ items: [], nextPageToken: 'same' })).listEvents(period), { code: 'invalid_response' });
});

test('a cancelled request stays local', async () => {
  const control = new AbortController();
  control.abort();
  await assert.rejects(provider(async () => assert.fail('Unexpected network call'))
    .listEvents({ ...period, signal: control.signal }), { code: 'cancelled' });
});
