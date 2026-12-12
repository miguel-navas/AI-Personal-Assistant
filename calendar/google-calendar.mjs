// Provider-only: it takes a token from a future local OAuth session, never from chat.
export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned.readonly';
const ENDPOINT = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const MAX_PAGES = 10;
const MAX_BODY = 512 * 1024;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

export class GoogleCalendarError extends Error {
  constructor(code) {
    super(code);
    this.name = 'GoogleCalendarError';
    this.code = code;
  }
}

function instant(value) {
  if (typeof value !== 'string' || !RFC3339.test(value) || !validDate(value.slice(0, 10))) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function validDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function project(event) {
  if (!event || typeof event !== 'object') throw new GoogleCalendarError('invalid_response');
  if (event.status === 'cancelled') return null;
  const privateEvent = ['private', 'confidential'].includes(event.visibility);
  const title = privateEvent ? 'Evento privado'
    : (typeof event.summary === 'string' ? event.summary.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, 200) : '')
      || 'Compromisso sem título';
  const startDay = event.start?.date;
  const endDay = event.end?.date;
  if (validDate(startDay) && validDate(endDay) && startDay < endDay) {
    return { source: 'google', title, allDay: true, start: startDay, end: endDay };
  }
  const start = instant(event.start?.dateTime);
  const end = instant(event.end?.dateTime);
  if (!start || !end || end < start) throw new GoogleCalendarError('invalid_response');
  return { source: 'google', title, allDay: false, start: start.toISOString(), end: end.toISOString() };
}

async function readPage(response) {
  if (!response.body || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? ''))
    throw new GoogleCalendarError('invalid_response');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_BODY) throw new GoogleCalendarError('limit_exceeded');
      body += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function createGoogleCalendarProvider({ getAccessToken, fetchImpl = globalThis.fetch } = {}) {
  if (typeof getAccessToken !== 'function' || typeof fetchImpl !== 'function') throw new TypeError('Invalid provider');
  return {
    async listEvents({ start, end, signal: callerSignal } = {}) {
      const min = instant(start);
      const max = instant(end);
      if (!min || !max || max <= min || max - min > 32 * 86400000)
        throw new GoogleCalendarError('invalid_period');
      const timeout = AbortSignal.timeout(8000);
      const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
      const cursor = new Set();
      const events = [];
      try {
        signal.throwIfAborted();
        const token = await getAccessToken({ signal });
        signal.throwIfAborted();
        if (typeof token !== 'string' || !/^[A-Za-z0-9._~+/=-]{1,8192}$/.test(token))
          throw new GoogleCalendarError('not_connected');
        for (let page = 0, next; page < MAX_PAGES; page++) {
          const url = new URL(ENDPOINT);
          url.search = new URLSearchParams({
            timeMin: min.toISOString(), timeMax: max.toISOString(), singleEvents: 'true',
            orderBy: 'startTime', showDeleted: 'false', maxResults: '100',
            fields: 'nextPageToken,items(status,visibility,summary,start(date,dateTime),end(date,dateTime))',
          });
          if (next) url.searchParams.set('pageToken', next);
          signal.throwIfAborted();
          const response = await fetchImpl(url, {
            method: 'GET', redirect: 'error', cache: 'no-store', signal,
            headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
          });
          if (!response.ok) {
            await response.body?.cancel().catch(() => {});
            throw new GoogleCalendarError(
              response.status === 401 || response.status === 403 ? 'access_denied' : 'unavailable');
          }
          const data = await readPage(response);
          if (!Array.isArray(data?.items) || data.items.length > 100) throw new GoogleCalendarError('invalid_response');
          for (const row of data.items) {
            const event = project(row);
            if (event) events.push(event);
          }
          next = data.nextPageToken;
          if (next === undefined) return events;
          if (typeof next !== 'string' || !next || next.length > 2048 || cursor.has(next))
            throw new GoogleCalendarError('invalid_response');
          cursor.add(next);
        }
        throw new GoogleCalendarError('limit_exceeded');
      } catch (error) {
        if (callerSignal?.aborted) throw new GoogleCalendarError('cancelled');
        if (timeout.aborted) throw new GoogleCalendarError('timeout');
        if (error instanceof GoogleCalendarError) throw error;
        if (error?.message === 'authorization_expired') throw new GoogleCalendarError('access_denied');
        if (error instanceof SyntaxError) throw new GoogleCalendarError('invalid_response');
        throw new GoogleCalendarError('unavailable');
      }
    },
  };
}
