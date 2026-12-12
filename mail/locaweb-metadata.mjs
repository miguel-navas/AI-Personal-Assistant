import { randomBytes } from 'node:crypto';

const IMAP_HOST = 'email-ssl.com.br';
const PAGE_SIZE = 25;
const SEARCH_LIMIT = 500_000;
const UINT32_MAX = 4294967295;
const HEADER_LIMIT = 16 * 1024;
const CURSOR_TTL = 10 * 60 * 1000;
const CURSOR_LIMIT = 128;

class ImapMetadataError extends Error {
  constructor(code) { super(code); this.code = code; }
}

const validUid = value => Number.isSafeInteger(value) && value > 0 && value <= UINT32_MAX;

function authFields(credential) {
  const user = credential?.user ?? credential?.email ?? credential?.username;
  const pass = credential?.password ?? credential?.pass;
  if (typeof user !== 'string' || user.length > 320 || !/^[^@\s\p{Cc}]+@[^@\s\p{Cc}]+$/u.test(user) ||
      typeof pass !== 'string' || !pass || pass.length > 1024 || /[\0\r\n]/.test(pass))
    throw new ImapMetadataError('not_connected');
  return {user,pass};
}

async function makeClient(options) {
  const { ImapFlow } = await import('imapflow');
  return new ImapFlow(options);
}

function clean(text,fallback) {
  return (typeof text === 'string' ? text.replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,240) : '') || fallback;
}

function headersFor(buffer, decodeWords) {
  if (!Buffer.isBuffer(buffer) || buffer.length > HEADER_LIMIT) throw new ImapMetadataError('unavailable');
  const raw = buffer.toString('utf8').split(/\r?\n\r?\n/,1)[0].replace(/\r?\n[ \t]+/g,' ');
  const headers = new Map();
  for (const line of raw.split(/\r?\n/)) {
    const match = /^(from|subject):[ \t]*(.*)$/i.exec(line);
    if (match && !headers.has(match[1].toLowerCase())) headers.set(match[1].toLowerCase(),match[2]);
  }
  return {
    from:clean(decodeWords(headers.get('from') ?? ''),'Remetente desconhecido'),
    subject:clean(decodeWords(headers.get('subject') ?? ''),'Sem assunto'),
  };
}

function mailboxVersion(value) {
  if (typeof value === 'bigint' && value > 0n && value <= BigInt(UINT32_MAX)) return value.toString();
  if (validUid(value)) return String(value);
  throw new ImapMetadataError('unavailable');
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_FORMAT = new Intl.DateTimeFormat('sv-SE',{
  timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',
});
const SCAN_BATCH_SIZE = 100;

function dayWindow(day) {
  if (day === undefined) return undefined;
  if (typeof day !== 'string' || !DATE_PATTERN.test(day) || day.startsWith('0000'))
    throw new ImapMetadataError('invalid_day');
  const date = new Date(day + 'T12:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== day ||
      date.getUTCFullYear() === 9999 || day === '0001-01-01')
    throw new ImapMetadataError('invalid_day');
  const offset = n => { const d = new Date(date); d.setUTCDate(d.getUTCDate() + n); return d; };
  // IMAP date search ignores time-of-day and offsets; use only as a coarse inclusive window.
  return {day,since:offset(-1),before:offset(2)};
}

function receivedDate(row) {
  if (!(row.internalDate instanceof Date) || !Number.isFinite(row.internalDate.getTime()))
    throw new ImapMetadataError('unavailable');
  return row.internalDate;
}

function isSeen(row) {
  if (!(row.flags instanceof Set)) throw new ImapMetadataError('unavailable');
  return [...row.flags].some(flag => typeof flag === 'string' && flag.toLowerCase() === '\\seen');
}

async function searchUids(client,signal,{unread,window,cursor} = {}) {
  const query = {
    ...(unread ? {seen:false} : {}),
    ...(window ? {since:window.since,before:window.before} : {}),
    ...(cursor ? {uid:'1:' + (cursor.before - 1)} : {}),
  };
  const uids = await client.search(query,{uid:true});
  signal.throwIfAborted();
  if (!Array.isArray(uids) || uids.length > SEARCH_LIMIT ||
      uids.some(uid => !validUid(uid) || (cursor && uid >= cursor.before)))
    throw new ImapMetadataError('unavailable');
  return [...new Set(uids)].sort((a,b) => b-a);
}

async function filterByReceivedDay(client,signal,uids,window,{unread,limit=Infinity} = {}) {
  const matches = [];
  for (let i=0; i<uids.length && matches.length<limit; i+=SCAN_BATCH_SIZE) {
    const part = uids.slice(i,i+SCAN_BATCH_SIZE);
    const expected = new Set(part);
    const seen = new Set();
    const batch = new Set();
    const options = unread ? {uid:true,internalDate:true,flags:true} : {uid:true,internalDate:true};
    for await (const row of client.fetch(part,options,{uid:true})) {
      signal.throwIfAborted();
      if (!expected.has(row?.uid) || seen.has(row.uid)) throw new ImapMetadataError('unavailable');
      seen.add(row.uid);
      if (unread && isSeen(row)) continue;
      if (DATE_FORMAT.format(receivedDate(row)) === window.day) batch.add(row.uid);
    }
    matches.push(...part.filter(uid=>batch.has(uid)));
  }
  return matches.slice(0,limit);
}

export function createLocawebProvider({getCredential,clientFactory = makeClient,decodeWords} = {}) {
  if (typeof getCredential !== 'function' || typeof clientFactory !== 'function' ||
      (decodeWords !== undefined && typeof decodeWords !== 'function')) throw new TypeError('Invalid provider');
  const cursors = new Map();
  let decoder;

  async function withInbox(callerSignal, operation) {
    const timeout = AbortSignal.timeout(12000);
    const signal = callerSignal ? AbortSignal.any([callerSignal,timeout]) : timeout;
    let client, lock;
    const close = () => { try { client?.close(); } catch {} };
    const ignoreError = () => {};
    try {
      signal.throwIfAborted();
      const auth = authFields(await getCredential({signal}));
      signal.throwIfAborted();
      client = await clientFactory({
        host:IMAP_HOST, port:993, secure:true, tls:{servername:IMAP_HOST,rejectUnauthorized:true,minVersion:'TLSv1.2'},
        auth, logger:false, logRaw:false, emitLogs:false, disableAutoIdle:true, disableCompression:true,
        connectionTimeout:6000, greetingTimeout:6000, socketTimeout:8000,
      });
      client.on?.('error',ignoreError);
      signal.addEventListener('abort',close,{once:true});
      signal.throwIfAborted();
      await client.connect();
      signal.throwIfAborted();
      if (client.tls?.authorized !== true) throw new ImapMetadataError('unavailable');
      lock = await client.getMailboxLock('INBOX',{readOnly:true});
      signal.throwIfAborted();
      if (client.mailbox?.readOnly !== true) throw new ImapMetadataError('unavailable');
      const value = await operation(client,auth.user,signal);
      signal.throwIfAborted();
      return value;
    } catch(error) {
      if (callerSignal?.aborted) throw new ImapMetadataError('cancelled');
      if (timeout.aborted) throw new ImapMetadataError('unavailable');
      if (error instanceof ImapMetadataError) throw error;
      if (error?.authenticationFailed === true || ['AUTHENTICATIONFAILED','AUTHORIZATIONFAILED','reconnect'].includes(error?.serverResponseCode ?? error?.code))
        throw new ImapMetadataError('reconnect');
      throw new ImapMetadataError('unavailable');
    } finally {
      signal.removeEventListener('abort',close);
      try { lock?.release(); } catch {}
      close();
    }
  }

  function cursorFor(token) {
    if (token === undefined) return undefined;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{24}$/.test(token))
      throw new ImapMetadataError('invalid_page');
    const cursor = cursors.get(token);
    if (!cursor || cursor.expires <= Date.now()) {
      cursors.delete(token);
      throw new ImapMetadataError('invalid_page');
    }
    return cursor;
  }

  function rememberCursor(cursor) {
    const now = Date.now();
    for (const [token,existing] of cursors) if (existing.expires <= now) cursors.delete(token);
    if (cursors.size >= CURSOR_LIMIT) cursors.delete(cursors.keys().next().value);
    const token = randomBytes(18).toString('base64url');
    cursors.set(token,{...cursor,expires:now + CURSOR_TTL});
    return token;
  }

  async function readPage(client,user,signal,cursor,window) {
    const version = mailboxVersion(client.mailbox.uidValidity);
    if (cursor && (cursor.version !== version || cursor.user !== user)) throw new ImapMetadataError('invalid_page');
    const newest = await searchUids(client,signal,{unread:true,window,cursor});
    const matches = window
      ? await filterByReceivedDay(client,signal,newest,window,{unread:true,limit:PAGE_SIZE + 1})
      : newest;
    const page = matches.slice(0,PAGE_SIZE);
    if (!page.length) return {messages:[]};

    const decode = decodeWords ?? await (decoder ??= import('libmime').then(({default:libmime}) => libmime.decodeWords.bind(libmime)));
    signal.throwIfAborted();
    const selected = new Set(page);
    const received = new Map();
    // ImapFlow's header-only fetch compiles to BODY.PEEK[HEADER.FIELDS (...)], never RFC822/source.
    for await (const row of client.fetch(page,{uid:true,flags:true,internalDate:true,headers:['From','Subject']},{uid:true})) {
      signal.throwIfAborted();
      if (!selected.has(row?.uid) || received.has(row.uid)) throw new ImapMetadataError('unavailable');
      if (isSeen(row)) {
        received.set(row.uid,null);
        continue;
      }
      const date = receivedDate(row);
      if (window && DATE_FORMAT.format(date) !== window.day) {
        received.set(row.uid,null);
        continue;
      }
      received.set(row.uid,{...headersFor(row.headers,decode),receivedAt:date.toISOString()});
    }
    const messages = page.map(uid => received.get(uid)).filter(Boolean);
    return {
      messages,
      ...(matches.length > PAGE_SIZE ? {next:{user,version,before:page.at(-1),day:window?.day}} : {}),
    };
  }

  return {
    async unreadCount({signal,day} = {}) {
      const window = dayWindow(day);
      return withInbox(signal,async (client,user,request) => {
        if (window) {
          const uids = await searchUids(client,request,{unread:true,window});
          return (await filterByReceivedDay(client,request,uids,window,{unread:true})).length;
        }
        const status = await client.status('INBOX',{unseen:true});
        if (!Number.isSafeInteger(status?.unseen) || status.unseen < 0 || status.unseen > UINT32_MAX)
          throw new ImapMetadataError('unavailable');
        return status.unseen;
      });
    },
    async listInbox({signal,day} = {}) {
      const window = dayWindow(day);
      const {messages} = await withInbox(signal,(client,user,request) => readPage(client,user,request,undefined,window));
      return messages;
    },
    async listInboxPage({signal,pageToken,day} = {}) {
      const window = dayWindow(day);
      const cursor = cursorFor(pageToken);
      if (cursor && window?.day !== cursor.day) throw new ImapMetadataError('invalid_page');
      const {messages,next} = await withInbox(signal,(client,user,request) => readPage(client,user,request,cursor,window));
      return next ? {messages,nextPageToken:rememberCursor(next)} : {messages};
    },
    async listArrivalIds({signal,day} = {}) {
      const window = dayWindow(day);
      if (!window) throw new ImapMetadataError('invalid_day');
      return withInbox(signal,async (client,user,request) => {
        const version = mailboxVersion(client.mailbox.uidValidity);
        const uids = await searchUids(client,request,{window});
        const matches = await filterByReceivedDay(client,request,uids,window);
        return matches.map(uid=>version + ':' + uid);
      });
    },
  };
}
