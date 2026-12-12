import http from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { GOOGLE_CALENDAR_SCOPE } from './google-calendar.mjs';
import { GMAIL_METADATA_SCOPE } from '../mail/gmail-metadata.mjs';

const supportedScopes = new Set([GOOGLE_CALENDAR_SCOPE, GMAIL_METADATA_SCOPE]);

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const IP = '127.0.0.1';
const PATH = '/iris/google/callback';
const tokenPattern = /^[A-Za-z0-9._~+/=-]{1,8192}$/;
const stateEqual = (state, received) => typeof received === 'string'
  && Buffer.byteLength(state) === Buffer.byteLength(received)
  && timingSafeEqual(Buffer.from(state), Buffer.from(received));

export function desktopClient(document) {
  const client = document?.installed;
  if (!client || !/^[A-Za-z0-9._-]{1,250}\.apps\.googleusercontent\.com$/.test(client.client_id ?? '') ||
      (client.client_secret !== undefined && !tokenPattern.test(client.client_secret)))
    throw new Error('invalid_desktop_client');
  return { client_id: client.client_id, ...(client.client_secret ? {client_secret:client.client_secret} : {}) };
}

export async function tokenRequest(client, fields, { fetchImpl = globalThis.fetch, signal, scope = GOOGLE_CALENDAR_SCOPE } = {}) {
  if (!supportedScopes.has(scope)) throw new Error('invalid_scope');
  const localTimeout = AbortSignal.timeout(10000);
  const opts = signal ? AbortSignal.any([signal, localTimeout]) : localTimeout;
  try {
    const response = await fetchImpl(TOKEN, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: opts,
      headers: {'Content-Type':'application/x-www-form-urlencoded', Accept:'application/json'},
      body: new URLSearchParams({ ...fields, ...client }),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(response.status === 400 || response.status === 401 ? 'authorization_expired' : 'token_request_failed');
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('invalid_token_response');
    const chunks = [];
    let size = 0;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > 32768) throw new Error('invalid_token_response');
        chunks.push(Buffer.from(part.value));
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (typeof result.access_token !== 'string' || !tokenPattern.test(result.access_token) ||
        result.token_type?.toLowerCase?.() !== 'bearer' || !Number.isSafeInteger(result.expires_in) ||
        result.expires_in < 1 || result.expires_in > 86400 ||
        (result.scope !== undefined && result.scope !== scope) ||
        (scope === GMAIL_METADATA_SCOPE && fields.grant_type === 'authorization_code' && result.scope !== scope) ||
        (fields.grant_type === 'authorization_code' &&
          (typeof result.refresh_token !== 'string' || !tokenPattern.test(result.refresh_token))))
      throw new Error('invalid_token_response');
    return result;
  } catch (e) {
    if (['authorization_expired','invalid_token_response'].includes(e?.message)) throw new Error(e.message);
    throw new Error('token_request_failed');
  }
}

export async function authorizeDesktop(client, openBrowser, {fetchImpl, waitMs = 600000, scope = GOOGLE_CALENDAR_SCOPE} = {}) {
  if (!supportedScopes.has(scope)) throw new Error('invalid_scope');
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  let resolveCode, rejectCode, used = false, timer;
  const callback = new Promise((resolve, reject) => { resolveCode = resolve; rejectCode = reject; });
  callback.catch(() => {});
  const server = http.createServer({ maxHeaderSize: 8192, requestTimeout: 10000 }, (req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const answer = (status, body) => { res.writeHead(status, {'Connection': 'close'}); res.end(body); };
    const expected = IP + ':' + server.address()?.port;
    if (req.method !== 'GET' || req.socket.remoteAddress !== IP ||
        req.headersDistinct.host?.length !== 1 || req.headers.host !== expected ||
        typeof req.url !== 'string' || !req.url.startsWith(PATH + '?')) {
      answer(404, 'Página não encontrada.'); return;
    }
    const query = new URL(req.url, 'http://' + expected).searchParams;
    if (used || query.getAll('state').length !== 1 || !stateEqual(state, query.get('state'))) {
      answer(400, 'Esta autorização não pertence à sessão da Íris.'); return;
    }
    const code = query.get('code');
    const refused = query.has('error');
    if (!refused && (query.getAll('code').length !== 1 || !code || code.length > 4096)) {
      answer(400, 'O Google não retornou um código válido.'); return;
    }
    used = true;
    if (refused) {
      answer(200, 'Autorização não concedida. Você pode fechar esta janela.');
      rejectCode(new Error('authorization_denied'));
    } else {
      answer(200, 'Autorização recebida. Volte ao terminal da Íris para confirmar a conexão.');
      resolveCode(code);
    }
  });
  try {
    server.listen(0, IP);
    await once(server, 'listening');
    const redirect = 'http://' + IP + ':' + server.address().port + PATH;
    const url = new URL(AUTH);
    url.search = new URLSearchParams({
      client_id: client.client_id, redirect_uri: redirect, response_type: 'code',
      scope, state, access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    });
    timer = setTimeout(() => rejectCode(new Error('authorization_timeout')), waitMs);
    await Promise.race([Promise.resolve().then(() => openBrowser(url)), callback]);
    const code = await callback;
    return await tokenRequest(client, {
      grant_type:'authorization_code', code, redirect_uri:redirect, code_verifier:verifier,
    }, { fetchImpl, scope });
  } finally {
    clearTimeout(timer);
    server.close();
    server.closeIdleConnections();
  }
}
