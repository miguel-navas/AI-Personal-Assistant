import { randomBytes } from 'node:crypto';

export const OUTLOOK_MAIL_SCOPE = 'https://graph.microsoft.com/Mail.ReadBasic';

const INBOX = 'https://graph.microsoft.com/v1.0/me/mailFolders/inbox';
const MAX_MESSAGES = 25;
const MAX_JSON = 128 * 1024;
const BEARER = /^[A-Za-z0-9._~+/-]+=*$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?(?:Z|[+-]\d{2}:\d{2})$/;

class OutlookError extends Error {
  constructor(code) { super(code); this.code = code; }
}

async function boundedJson(response) {
  if (!response.body || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel().catch(() => {});
    throw new OutlookError('invalid_response');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let output = '', size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(output + decoder.decode());
      size += value.byteLength;
      if (size > MAX_JSON) throw new OutlookError('invalid_response');
      output += decoder.decode(value, { stream:true });
    }
  } catch (error) {
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') throw error;
    throw new OutlookError('invalid_response');
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function clean(value, limit) {
  return (typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0,limit) : '');
}

function project(message) {
  if (typeof message?.isRead !== 'boolean') throw new OutlookError('invalid_response');
  if (message.isRead) return null;
  if (typeof message.receivedDateTime !== 'string' || !INSTANT.test(message.receivedDateTime))
    throw new OutlookError('invalid_response');
  const date = new Date(message.receivedDateTime);
  if (!Number.isFinite(date.getTime())) throw new OutlookError('invalid_response');
  const address = clean(message.from?.emailAddress?.address, 256);
  const name = clean(message.from?.emailAddress?.name, 160);
  return {
    from: (name && address && name.toLowerCase() !== address.toLowerCase() ? name + ' <' + address + '>' : address || name)
      || 'Remetente desconhecido',
    subject: clean(message.subject,240) || 'Sem assunto',
    receivedAt: date.toISOString(),
  };
}

const LIST_URL = new URL(INBOX + '/messages');
const LIST_QUERY = Object.freeze({
  '$select':'from,subject,receivedDateTime,isRead',
  '$filter':'receivedDateTime ge 0001-01-01T00:00:00Z and isRead eq false',
  '$orderby':'receivedDateTime desc',
  '$top': String(MAX_MESSAGES),
});
const CURSOR_TTL = 10 * 60 * 1000;
const CURSOR_LIMIT = 128;

function listUrl(cursor) {
  const url = new URL(LIST_URL);
  url.search = new URLSearchParams(LIST_QUERY);
  if (cursor) url.searchParams.append(cursor.key,cursor.value);
  return url;
}

function continuation(nextLink, previous) {
  if (typeof nextLink !== 'string' || nextLink.length > 4096) throw new OutlookError('invalid_response');
  let next;
  try { next = new URL(nextLink); } catch { throw new OutlookError('invalid_response'); }
  if (next.origin !== LIST_URL.origin || next.pathname !== LIST_URL.pathname ||
      next.username || next.password || next.hash) throw new OutlookError('invalid_response');

  const params = next.searchParams;
  for (const [key,value] of Object.entries(LIST_QUERY)) {
    const actual = params.getAll(key);
    if (actual.length !== 1 || actual[0] !== value) throw new OutlookError('invalid_response');
  }
  const extras = [...params].filter(([key]) => !Object.hasOwn(LIST_QUERY,key));
  if (extras.length !== 1) throw new OutlookError('invalid_response');
  const [[key,value]] = extras;
  if (key === '$skip') {
    // Carry the server's cursor forward unchanged. It counts scanned, not returned, messages.
    if (!/^[1-9]\d{0,9}$/.test(value) || Number(value) > 2147483647 ||
        (previous?.key === '$skip' && Number(value) <= Number(previous.value))) throw new OutlookError('invalid_response');
  } else if (key === '$skiptoken') {
    if (!/^[A-Za-z0-9._~+\/=-]{1,2048}$/.test(value) ||
        (previous?.key === key && previous.value === value)) throw new OutlookError('invalid_response');
  } else throw new OutlookError('invalid_response');
  return {key,value};
}


export function createOutlookMetadataProvider({getAccessToken, fetchImpl = globalThis.fetch} = {}) {
  if (typeof getAccessToken !== 'function' || typeof fetchImpl !== 'function') throw new TypeError('Invalid provider');

  async function read(url, callerSignal) {
    const timeout = AbortSignal.timeout(8000);
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
    try {
      signal.throwIfAborted();
      const token = await getAccessToken({signal});
      signal.throwIfAborted();
      if (typeof token !== 'string' || token.length > 16384 || !BEARER.test(token))
        throw new OutlookError('not_connected');
      const response = await fetchImpl(url,{
        method:'GET', headers:{Accept:'application/json', Authorization:'Bearer ' + token},
        redirect:'error', cache:'no-store', signal,
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new OutlookError(response.status === 401 || response.status === 403 ? 'reconnect' : 'unavailable');
      }
      return await boundedJson(response);
    } catch(error) {
      if (callerSignal?.aborted) throw new OutlookError('cancelled');
      if (timeout.aborted) throw new OutlookError('unavailable');
      if (error instanceof OutlookError) throw error;
      if (['reconnect','access_denied','authorization_expired'].includes(error?.code ?? error?.message))
        throw new OutlookError('reconnect');
      throw new OutlookError('unavailable');
    }
  }

  const cursors = new Map();
  function cursorFor(token) {
    if (token === undefined) return undefined;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{24}$/.test(token))
      throw new OutlookError('invalid_page');
    const entry = cursors.get(token);
    if (!entry || entry.expires <= Date.now()) {
      cursors.delete(token);
      throw new OutlookError('invalid_page');
    }
    return entry.cursor;
  }

  function rememberCursor(cursor) {
    const now = Date.now();
    for (const [token,entry] of cursors) if (entry.expires <= now) cursors.delete(token);
    if (cursors.size >= CURSOR_LIMIT) cursors.delete(cursors.keys().next().value);
    const token = randomBytes(18).toString('base64url');
    cursors.set(token, {cursor, expires: now + CURSOR_TTL});
    return token;
  }

  async function readPage(signal,cursor) {
    const body = await read(listUrl(cursor),signal);
    if (!Array.isArray(body?.value) || body.value.length > MAX_MESSAGES)
      throw new OutlookError('invalid_response');
    return {
      messages:body.value.map(project).filter(Boolean).sort((a,b) => b.receivedAt.localeCompare(a.receivedAt)),
      nextLink:body['@odata.nextLink'],
    };
  }


  return {
    async unreadCount({signal} = {}) {
      const url = new URL(INBOX);
      url.searchParams.set('$select','unreadItemCount');
      const body = await read(url,signal);
      if (!Number.isSafeInteger(body?.unreadItemCount) || body.unreadItemCount < 0 || body.unreadItemCount > 2147483647)
        throw new OutlookError('invalid_response');
      return body.unreadItemCount;
    },
    async listInbox({signal} = {}) {
      const {messages} = await readPage(signal);
      return messages;
    },
    async listInboxPage({signal,pageToken} = {}) {
      const cursor = cursorFor(pageToken);
      const {messages,nextLink} = await readPage(signal,cursor);
      if (nextLink === undefined) return {messages};
      return {messages,nextPageToken:rememberCursor(continuation(nextLink,cursor))};
    },
  };
}
