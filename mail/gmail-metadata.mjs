import { randomBytes } from 'node:crypto';

export const GMAIL_METADATA_SCOPE = 'https://www.googleapis.com/auth/gmail.metadata';

const MESSAGES = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
const CHAT_MESSAGES = 5;
const PAGE_MESSAGES = 20;
const PAGE_TTL = 15 * 60_000;
const MAX_CURSORS = 64;
const MAX_JSON = 64 * 1024;
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DAY = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit' });
const SCAN_PAGE_SIZE = 48;
const SCAN_PAGES = 5;
const CONCURRENCY = 8;

function validateDay(day) {
  if (typeof day !== 'string' || !DAY.test(day) || day.startsWith('0000'))
    throw new GmailError('invalid_date');
  const date = new Date(day + 'T00:00:00Z');
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0,10) !== day)
    throw new GmailError('invalid_date');
  return day;
}

function receivedMillis(rawTime) {
  if (typeof rawTime !== 'string' || !/^\d{1,13}$/.test(rawTime))
    throw new GmailError('invalid_response');
  return Number(rawTime);
}

class GmailError extends Error {
  constructor(code) { super(code); this.code = code; }
}

async function boundedJson(response) {
  if (!response.body || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel().catch(() => {});
    throw new GmailError('invalid_response');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '', bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      bytes += value.byteLength;
      if (bytes > MAX_JSON) throw new GmailError('invalid_response');
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') throw error;
    throw new GmailError('invalid_response');
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

const clean = (value, fallback) => (typeof value === 'string'
  ? value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, 240) : '') || fallback;

function project(message) {
  const headers = message?.payload?.headers;
  const time = receivedMillis(message?.internalDate);
  if (!Array.isArray(headers) || headers.length > 10)
    throw new GmailError('invalid_response');
  const header = name => headers.find(h => typeof h?.name === 'string' && h.name.toLowerCase() === name)?.value;
  return {
    from: clean(header('from'), 'Remetente desconhecido'),
    subject: clean(header('subject'), 'Sem assunto'),
    receivedAt: new Date(time).toISOString(),
  };
}

export function createGmailMetadataProvider({ getAccessToken, fetchImpl = globalThis.fetch } = {}) {
  if (typeof getAccessToken !== 'function' || typeof fetchImpl !== 'function') throw new TypeError('Invalid provider');
  const cursors = new Map();
  const knownDates = new Map();

  function saveCursor(item) {
    const now = Date.now();
    for (const [key, item] of cursors) {
      if (item.expires <= now) cursors.delete(key);
    }
    if (cursors.size >= MAX_CURSORS) cursors.delete(cursors.keys().next().value);
    const key = randomBytes(18).toString('base64url');
    cursors.set(key, { ...item, expires: now + PAGE_TTL });
    return key;
  }

  // Gmail lists newest first. gmail.metadata forbids q, so scan internalDate-only
  // projections in bounded waves and stop once a message predates the chosen day.
  async function dailyRequest(callerSignal, visit) {
    const timeout = AbortSignal.timeout(15000);
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
    try {
      signal.throwIfAborted();
      const token = await getAccessToken({ signal });
      signal.throwIfAborted();
      if (typeof token !== 'string' || !/^[a-zA-Z0-9._~+/=-]{1,8192}$/.test(token))
        throw new GmailError('not_connected');
      const get = async url => {
        signal.throwIfAborted();
        const response = await fetchImpl(url, {
          method: 'GET', redirect: 'error', cache: 'no-store', signal,
          headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          throw new GmailError(response.status === 401 || response.status === 403 ? 'access_denied' : 'unavailable');
        }
        return boundedJson(response);
      };
      return await visit(get);
    } catch (error) {
      if (callerSignal?.aborted) throw new GmailError('cancelled');
      if (timeout.aborted) throw new GmailError('timeout');
      if (error instanceof GmailError) throw error;
      if (error?.message === 'authorization_expired') throw new GmailError('access_denied');
      throw new GmailError('unavailable');
    }
  }

  function messageUrl(id, withHeaders) {
    const url = new URL(MESSAGES + '/' + id);
    url.search = new URLSearchParams({
      format: 'metadata', fields: withHeaders ? 'internalDate,payload(headers(name,value))' : 'internalDate',
    });
    if (withHeaders) {
      url.searchParams.append('metadataHeaders', 'From');
      url.searchParams.append('metadataHeaders', 'Subject');
    }
    return url;
  }

  async function scanDay(get, day, unreadOnly) {
    const ids = new Map();
    const sortedIds = () => [...ids].sort((a,b) => b[1]-a[1]).map($entry => $entry[0]);
    const pageTokens = new Set();
    let pageToken;
    for (let page = 0; page < SCAN_PAGES; page++) {
      const url = new URL(MESSAGES);
      url.search = new URLSearchParams({
        labelIds: 'INBOX', maxResults: String(SCAN_PAGE_SIZE), includeSpamTrash: 'false', fields: 'messages(id),nextPageToken',
      });
      if (unreadOnly) url.searchParams.append('labelIds','UNREAD');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const result = await get(url);
      const rows = result?.messages ?? [];
      if (!result || Array.isArray(result) || typeof result !== 'object' || !Array.isArray(rows) ||
          rows.length > SCAN_PAGE_SIZE || rows.some(row => typeof row?.id !== 'string' || !ID.test(row.id)))
        throw new GmailError('invalid_response');
      const next = result.nextPageToken;
      if (next !== undefined && (typeof next !== 'string' || !/^[\x21-\x7E]{1,2048}$/.test(next) || pageTokens.has(next)))
        throw new GmailError('invalid_response');
      for (let i = 0; i < rows.length; i += CONCURRENCY) {
        const times = await Promise.all(rows.slice(i, i + CONCURRENCY).map(async ({ id }) => {
          let time = knownDates.get(id);
          if (time === undefined) {
            const response = await get(messageUrl(id,false));
            time = receivedMillis(response?.internalDate);
            if (knownDates.size >= 512) knownDates.delete(knownDates.keys().next().value);
            knownDates.set(id,time);
          }
          return { id, time };
        }));
        let older = 0;
        for (const {id,time} of times) {
          const date = LOCAL_DAY.format(time);
          if (date < day) older++;
          else if (date === day) ids.set(id,time);
        }
        // Ordering can vary by a few entries. Do not stop at an individual older message.
        if (older === times.length || (times.length < CONCURRENCY && older > 0)) return sortedIds();
      }
      if (next === undefined) return sortedIds();
      pageTokens.add(next);
      pageToken = next;
    }
    throw new GmailError('limit_exceeded');
  }

  async function dailyHeaders(get, day, ids) {
    const messages = [];
    for (let i = 0; i < ids.length; i += CONCURRENCY) {
      const batch = await Promise.all(ids.slice(i,i + CONCURRENCY).map(async id => {
        const row = await get(messageUrl(id,true));
        if (LOCAL_DAY.format(receivedMillis(row?.internalDate)) !== day)
          throw new GmailError('invalid_response');
        return project(row);
      }));
      messages.push(...batch);
    }
    return messages.sort((a,b) => b.receivedAt.localeCompare(a.receivedAt));
  }

  const provider = {
    async accountAddress({ signal: callerSignal } = {}) {
      const timeout = AbortSignal.timeout(8000);
      const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
      const token=await getAccessToken({signal});
      if (typeof token !== 'string' || !/^[a-zA-Z0-9._~+/=-]{1,8192}$/.test(token)) return undefined;
      const url=new URL('https://gmail.googleapis.com/gmail/v1/users/me/profile');
      url.searchParams.set('fields','emailAddress');
      const response=await fetchImpl(url,{method:'GET',redirect:'error',cache:'no-store',signal,
        headers:{Accept:'application/json',Authorization:'Bearer '+token}});
      if (!response.ok) { await response.body?.cancel().catch(()=>{}); return undefined; }
      return (await boundedJson(response)).emailAddress;
    },
    async unreadCount({ day, signal: callerSignal } = {}) {
      if (day !== undefined) {
        validateDay(day);
        return dailyRequest(callerSignal, async get => (await scanDay(get,day,true)).length);
      }
      const timeout = AbortSignal.timeout(8000);
      const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
      try {
        signal.throwIfAborted();
        const token = await getAccessToken({ signal });
        signal.throwIfAborted();
        if (typeof token !== 'string' || !/^[a-zA-Z0-9._~+/=-]{1,8192}$/.test(token))
          throw new GmailError('not_connected');
        const url = new URL('https://gmail.googleapis.com/gmail/v1/users/me/labels/INBOX');
        url.searchParams.set('fields', 'messagesUnread');
        const response = await fetchImpl(url, {
          method:'GET', redirect:'error', cache:'no-store', signal,
          headers:{ Accept:'application/json', Authorization:'Bearer ' + token },
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          throw new GmailError(response.status === 401 || response.status === 403 ? 'access_denied' : 'unavailable');
        }
        const { messagesUnread } = await boundedJson(response);
        if (!Number.isSafeInteger(messagesUnread) || messagesUnread < 0)
          throw new GmailError('invalid_response');
        return messagesUnread;
      } catch (error) {
        if (callerSignal?.aborted) throw new GmailError('cancelled');
        if (timeout.aborted) throw new GmailError('timeout');
        if (error instanceof GmailError) throw error;
        if (error?.message === 'authorization_expired') throw new GmailError('access_denied');
        throw new GmailError('unavailable');
      }
    },
    async listInbox({ day, signal } = {}) {
      return (await provider.listInboxPage({ day, signal, limit: CHAT_MESSAGES })).messages;
    },
    async listArrivalIds({ day, signal } = {}) {
      validateDay(day);
      return dailyRequest(signal, get => scanDay(get,day,false));
    },
    async listInboxPage({ day, signal: callerSignal, pageToken, limit = PAGE_MESSAGES } = {}) {
      if (day !== undefined) validateDay(day);
      if (limit !== CHAT_MESSAGES && limit !== PAGE_MESSAGES) throw new GmailError('invalid_page');
      const cursor = pageToken === undefined ? undefined : cursors.get(pageToken);
      if (pageToken !== undefined && (!cursor || cursor.day !== day || cursor.expires <= Date.now()))
        throw new GmailError('invalid_page');
      if (day !== undefined) {
        return dailyRequest(callerSignal, async get => {
          const ids = cursor?.ids ?? await scanDay(get,day,true);
          const messages = await dailyHeaders(get,day,ids.slice(0,limit));
          return { messages, ...(limit === PAGE_MESSAGES && ids.length > limit
            ? { nextPageToken:saveCursor({ day, ids:ids.slice(limit) }) } : {}) };
        });
      }
      const timeout = AbortSignal.timeout(8000);
      const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
      try {
        signal.throwIfAborted();
        const token = await getAccessToken({ signal });
        signal.throwIfAborted();
        if (typeof token !== 'string' || !/^[a-zA-Z0-9._~+/=-]{1,8192}$/.test(token))
          throw new GmailError('not_connected');
        const jsonGet = async (url) => {
          const response = await fetchImpl(url, {
            method: 'GET', redirect: 'error', cache: 'no-store', signal,
            headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
          });
          if (!response.ok) {
            await response.body?.cancel().catch(() => {});
            throw new GmailError(response.status === 401 || response.status === 403 ? 'access_denied' : 'unavailable');
          }
          return boundedJson(response);
        };

        const url = new URL(MESSAGES);
        url.search = new URLSearchParams({
          labelIds: 'INBOX', maxResults: String(limit), includeSpamTrash: 'false', fields: 'messages(id),nextPageToken',
        });
        url.searchParams.append('labelIds', 'UNREAD');
        if (cursor) url.searchParams.set('pageToken', cursor.token);
        const result = await jsonGet(url);
        const rows = result?.messages ?? [];
        if (!result || Array.isArray(result) || typeof result !== 'object' ||
            !Array.isArray(rows) || rows.length > limit ||
            rows.some(row => typeof row?.id !== 'string' || !ID.test(row.id)))
          throw new GmailError('invalid_response');
        const messages = await Promise.all(rows.map(async ({ id }) => {
          const detail = new URL(MESSAGES + '/' + id);
          detail.search = new URLSearchParams({ format: 'metadata', fields: 'internalDate,payload(headers(name,value))' });
          detail.searchParams.append('metadataHeaders', 'From');
          detail.searchParams.append('metadataHeaders', 'Subject');
          return project(await jsonGet(detail));
        }));
        const next = result.nextPageToken;
        if (next !== undefined && (typeof next !== 'string' || !/^[\x21-\x7E]{1,2048}$/.test(next) ||
            next === cursor?.token)) throw new GmailError('invalid_response');
        messages.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
        return { messages, ...(next !== undefined && limit === PAGE_MESSAGES ? { nextPageToken:saveCursor({ token:next }) } : {}) };
      } catch (error) {
        if (callerSignal?.aborted) throw new GmailError('cancelled');
        if (timeout.aborted) throw new GmailError('timeout');
        if (error instanceof GmailError) throw error;
        if (error?.message === 'authorization_expired') throw new GmailError('access_denied');
        throw new GmailError('unavailable');
      }
    },
  };
  return provider;
}
