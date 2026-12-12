import http from 'node:http';
import { createUsageReader } from './usage/usage.mjs';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAgendaQuery } from './calendar/agenda-query.mjs';
import { createGoogleCalendarProvider } from './calendar/google-calendar.mjs';
import { windowsAccessToken } from './calendar/windows-calendar-session.mjs';
import { createAgendaDayReader } from './calendar/agenda-day.mjs';
import { agendaDayResponse } from './calendar/agenda-day-route.mjs';
import { createGmailMetadataProvider } from './mail/gmail-metadata.mjs';
import { inboxResponse, queryGmail } from './mail/gmail-inbox.mjs';
import { mailSummary, outlookInbox } from './mail/mail-summary.mjs';
import { createWeatherReader } from './weather/weather.mjs';
import { createLocawebProvider } from './mail/locaweb-metadata.mjs';
import { getLocawebCredential, locawebAddress } from './mail/windows-locaweb-session.mjs';
import { createMailArrivals, mailDay } from './mail/mail-arrivals.mjs';

const LOOPBACK = '127.0.0.1';
const MODEL = 'gemma:latest';
const MODEL_DIGEST = 'a72c7f4d0a15522df81486d13ce432c79e191bda2558d024fbad4362c4f7cbf8';
const MAX_INPUT = 2000;
const MAX_MESSAGES = 13; // seis pares completos + próxima mensagem
const MAX_REQUEST_BYTES = 128 * 1024;
const MAX_TEXT = 8000;
const ASSETS = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'], ['/styles.css', 'styles.css'],
  ['/usage-panel.js', 'usage-panel.js'], ['/voice-input.js', 'voice-input.js'],
  ['/background.js', 'background.js'], ['/avatar.js', 'avatar.js'], ['/app.js', 'app.js'],
  ['/weather-panel.js', 'weather-panel.js'], ['/weather-panel.css', 'weather-panel.css'],
  ['/assets/ia-4.jpg', 'assets/ia-4.jpg'],
  ['/iris-voice-preview.wav', 'iris-voice-preview.wav'],
  ['/fonts/oxanium.woff2', 'fonts/oxanium.woff2'], ['/fonts/orbitron.woff2', 'fonts/orbitron.woff2'],
]);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
};
const ERRORS = {
  425: 'O modelo local ainda está carregando.' ,
  400: 'Envie uma conversa válida, começando com uma mensagem de usuário.',
  403: 'Esta origem não pode acessar a Iris local.',
  404: 'Recurso não encontrado.',
  405: 'Método não permitido.',
  413: 'A mensagem ou o contexto excede o tamanho permitido.',
  415: 'Envie os dados no formato JSON.',
  502: 'O modelo local enviou uma resposta inválida. Tente novamente.',
  503: 'A IA local está indisponível. Os comandos básicos continuam disponíveis.',
  504: 'O tempo máximo foi atingido. Tente novamente ou use um comando básico.',
};
class Failure extends Error {
  constructor(status) { super(ERRORS[status]); this.status = status; }
}

function setCommonHeaders(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), on-device-speech-recognition=()');
  res.setHeader('Content-Security-Policy', [
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "media-src 'self'",
    "img-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'none'",
    "frame-ancestors 'none'", "form-action 'none'",
  ].join('; '));
}

function respond(res, method, status, data, type = 'application/json; charset=utf-8') {
  if (res.destroyed || res.writableEnded) return;
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data), 'utf8');
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': bytes.length });
  res.end(method === 'HEAD' ? undefined : bytes);
}

function reject(req, res, status) {
  if (res.destroyed || res.writableEnded) return;
  if (!req.complete) {
    res.setHeader('Connection', 'close');
    req.resume();
  }
  respond(res, req.method, status, { error: ERRORS[status] });
}

function singleHeader(req, name) {
  const vals = req.headersDistinct[name];
  return vals?.length === 1 ? vals[0] : undefined;
}

const isJson = (value) => typeof value === 'string' &&
  /^application\/json(?:[ \t]*;[ \t]*charset[ \t]*=[ \t]*(?:utf-8|"utf-8"))?$/i.test(value);

function readBytes(stream, limit, signal, invalid, tooLarge) {
  return new Promise((resolve, rejectRead) => {
    let size = 0;
    const buffers = [];
    const stop = (error) => { cleanup(); rejectRead(error); };
    const onAbort = () => stop(signal.reason);
    const onError = () => stop(invalid);
    const onClose = () => { if (!stream.readableEnded) onError(); };
    const onData = (chunk) => {
      size += chunk.length;
      if (size > limit) stop(tooLarge);
      else buffers.push(chunk);
    };
    const onEnd = () => { cleanup(); resolve(Buffer.concat(buffers, size)); };
    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
      stream.removeListener('data', onData);
      stream.removeListener('end', onEnd);
      stream.removeListener('error', onError);
      stream.removeListener('aborted', onError);
      stream.removeListener('close', onClose);
    };
    if (signal.aborted) { onAbort(); return; }
    signal.addEventListener('abort', onAbort, { once: true });
    stream.on('data', onData);
    stream.once('end', onEnd);
    stream.once('error', onError);
    stream.once('aborted', onError);
    stream.once('close', onClose);
  });
}

function asJson(bytes, status) {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Failure(status);
  }
}

const exactKeys = (object, keys) => object && typeof object === 'object' && !Array.isArray(object) &&
  Object.keys(object).length === keys.length && keys.every(key => Object.hasOwn(object, key));

function validateMessages(payload) {
  const keys = Object.hasOwn(payload ?? {}, 'agendaDay') ? ['messages', 'agendaDay'] : ['messages'];
  if (!exactKeys(payload, keys) || !Array.isArray(payload.messages) ||
      (keys.length === 2 && !['today', 'tomorrow'].includes(payload.agendaDay))) throw new Failure(400);
  const { messages } = payload;
  if (messages.length > MAX_MESSAGES) throw new Failure(413);
  if (messages.length < 1 || messages.length % 2 !== 1) throw new Failure(400);
  return messages.map((message, index) => {
    const role = index % 2 === 0 ? 'user' : 'assistant';
    if (!exactKeys(message, ['role', 'content']) || message.role !== role || typeof message.content !== 'string')
      throw new Failure(400);
    if (message.content.length > MAX_INPUT) throw new Failure(413);
    const content = message.content.trim();
    if (!content) throw new Failure(400);
    return { role, content };
  });
}

// The destination host and all paths are literals; Node's HTTP transport does not follow redirects.
function localRequest(ollamaPort, endpoint, payload, maxBytes, signal, streamHandler) {
  return new Promise((resolve, fail) => {
    const data = payload === undefined ? undefined : Buffer.from(JSON.stringify(payload));
    const accept = streamHandler ? STREAM_TYPE : 'application/json';
    const headers = data
      ? { Accept: accept, 'Content-Type': 'application/json', 'Content-Length': data.length }
      : { Accept: accept };
    const outgoing = http.request({
      hostname: LOOPBACK, family: 4, port: ollamaPort, path: endpoint, method: data ? 'POST' : 'GET',
      headers, agent: false, signal,
    }, async (incoming) => {
      // Keep a no-payload error sink even if readBytes removes its temporary listeners.
      incoming.on('error', () => {});
      if (incoming.statusCode !== 200) {
        incoming.destroy();
        fail(new Failure(incoming.statusCode >= 300 && incoming.statusCode < 400 ? 502 : 503));
        return;
      }
      const type = incoming.headers['content-type'];
      const expectedType = streamHandler ? type?.split(';', 1)[0].trim() === STREAM_TYPE : isJson(type);
      if (!expectedType || Number(incoming.headers['content-length']) > maxBytes) {
        incoming.destroy(); fail(new Failure(502)); return;
      }
      try {
        if (streamHandler) { await streamHandler(incoming); resolve(); return; }
        const invalid = new Failure(502);
        const raw = await readBytes(incoming, maxBytes, signal, invalid, invalid);
        resolve(asJson(raw, 502));
      } catch (error) {
        incoming.destroy();
        fail(error);
      }
    });
    outgoing.on('error', () => fail(signal.aborted ? signal.reason : new Failure(503)));
    outgoing.end(data);
  });
}

function hasRemoteMetadata(body) {
  return !body || typeof body !== 'object' || Array.isArray(body) ||
    ['remote_model', 'remote_host'].some(key => Object.hasOwn(body, key) &&
      (typeof body[key] !== 'string' || body[key].length !== 0));
}

async function verifyLocalModel(ollamaPort, signal) {
  const tags = await localRequest(ollamaPort, '/api/tags', undefined, 256 * 1024, signal);
  if (!Array.isArray(tags?.models)) throw new Failure(503);
  const models = tags.models.filter(row => row?.name === MODEL || row?.model === MODEL);
  const model = models.length === 1 ? models[0] : null;
  if (hasRemoteMetadata(model) || (model.name !== undefined && model.name !== MODEL) ||
      (model.model !== undefined && model.model !== MODEL) ||
      model.digest !== MODEL_DIGEST || !Number.isSafeInteger(model.size) || model.size <= 0 ||
      model.details?.format?.toLowerCase?.() !== 'gguf') throw new Failure(503);
  const show = await localRequest(ollamaPort, '/api/show', { model: MODEL, verbose: false }, 512 * 1024, signal);
  if (hasRemoteMetadata(show) || show.details?.format?.toLowerCase?.() !== 'gguf' ||
      !Array.isArray(show.capabilities) || !show.capabilities.includes('completion')) throw new Failure(503);
}

const MODEL_KEEP_ALIVE = '5m';
const WARMUP_TIMEOUT_MS = 120_000;

function createModelWarmup(ollamaPort, enabled) {
  let state = enabled ? 'loading' : 'ready';
  let controller;

  async function start() {
    if (!enabled || controller || state !== 'loading') return;
    controller = new AbortController();
    const signal = controller.signal;
    const timer = setTimeout(() => controller.abort(new Failure(504)), WARMUP_TIMEOUT_MS);
    timer.unref();
    try {
      await verifyLocalModel(ollamaPort, signal);
      // An empty prompt loads the pinned local model without running a user prompt.
      const result = await localRequest(ollamaPort, '/api/generate', {
        model: MODEL, stream: false, keep_alive: MODEL_KEEP_ALIVE,
      }, 64 * 1024, signal);
      if (hasRemoteMetadata(result) || result.model !== MODEL || result.done !== true ||
          result.done_reason !== 'load' || signal.aborted) throw new Failure(502);
      state = 'ready';
    } catch {
      state = 'unavailable'; // No prompt, model payload or upstream error gets exposed.
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    get state() { return state; },
    start,
    close() { controller?.abort(new Failure(503)); },
  };
}

function reportMetrics(body, onMetrics) {
  if (!onMetrics) return;
  const metricKeys = ['load_duration', 'prompt_eval_duration', 'eval_duration', 'total_duration',
    'prompt_eval_count', 'eval_count'];
  const approved = Object.fromEntries(metricKeys.filter(key => Number.isSafeInteger(body[key]) &&
    body[key] >= 0).map(key => [key, body[key]]));
  try { onMetrics(Object.freeze(approved)); } catch { /* Diagnóstico local não afeta o chat. */ }
}


const STREAM_TYPE = 'application/x-ndjson';
const MAX_STREAM_BYTES = 512 * 1024;
const MAX_FRAME_CHARS = 32 * 1024;

function validAssistantFrame(frame) {
  return !hasRemoteMetadata(frame) && !Object.hasOwn(frame, 'error') && frame.model === MODEL &&
    frame.message?.role === 'assistant' && typeof frame.message.content === 'string' &&
    (frame.message.tool_calls === undefined ||
      (Array.isArray(frame.message.tool_calls) && frame.message.tool_calls.length === 0));
}

async function relayChat(incoming, res, signal, onMetrics) {
  let received = 0;
  let pending = '';
  let totalText = '';
  let finalFrame;
  const decoder = new TextDecoder('utf-8', { fatal: true });

  async function write(event) {
    signal.throwIfAborted();
    if (res.destroyed) throw new Failure(503);
    if (!res.headersSent) {
      // Use plain text on this hop: Edge buffered the NDJSON MIME type until EOF.
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.flushHeaders();
    }
    if (!res.write(JSON.stringify(event) + '\n')) await once(res, 'drain', { signal });
  }

  async function consume(line) {
    if (!line.trim()) return;
    if (finalFrame || line.length > MAX_FRAME_CHARS) throw new Failure(502);
    const frame = JSON.parse(line);
    if (!validAssistantFrame(frame) || typeof frame.done !== 'boolean') throw new Failure(502);
    const delta = frame.message.content;
    totalText += delta;
    if (totalText.length > MAX_TEXT) throw new Failure(502);
    if (delta) await write({ delta });
    if (frame.done) finalFrame = frame;
  }

  try {
    for await (const chunk of incoming) {
      signal.throwIfAborted();
      received += chunk.length;
      if (received > MAX_STREAM_BYTES) throw new Failure(502);
      const lines = (pending + decoder.decode(chunk, { stream: true })).split('\n');
      pending = lines.pop();
      if (pending.length > MAX_FRAME_CHARS) throw new Failure(502);
      for (const line of lines) await consume(line);
    }
    await consume(pending + decoder.decode());
    signal.throwIfAborted();
    if (!finalFrame || !totalText.trim()) throw new Failure(502);
    reportMetrics(finalFrame, onMetrics);
    res.end(JSON.stringify({ done: true }) + '\n');
  } catch (error) {
    throw signal.aborted ? signal.reason : error instanceof Failure ? error : new Failure(502);
  }
}

async function chat(req, res, { ollamaPort, timeoutMs, onMetrics, agendaPreview, agendaQuery, gmail }) {
  if (!isJson(singleHeader(req, 'content-type')) ||
      (req.headers['content-encoding'] !== undefined && singleHeader(req, 'content-encoding') !== 'identity'))
    throw new Failure(415);
  const len = singleHeader(req, 'content-length');
  if (len !== undefined && Number(len) > MAX_REQUEST_BYTES) throw new Failure(413);

  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(new Failure(504)), timeoutMs);
  timeout.unref();
  const clientClosed = () => { if (!res.writableFinished) abort.abort(new Failure(503)); };
  res.once('close', clientClosed);
  req.once('aborted', clientClosed);
  try {
    const input = asJson(await readBytes(
      req, MAX_REQUEST_BYTES, abort.signal, new Failure(400), new Failure(413)), 400);
    const messages = validateMessages(input);
    if (agendaPreview || agendaQuery) {
      const question = messages.at(-1).content;
      const result = agendaPreview
        ? await agendaPreview(question, abort.signal)
        : await agendaQuery(question, abort.signal, input.agendaDay);
      abort.signal.throwIfAborted();
      if (result !== null) {
        const text = typeof result === 'string' ? result : result?.text;
        if (typeof text !== 'string' || !text || text.length > MAX_TEXT) throw new Failure(502);
        const agendaDay = !agendaPreview && ['today', 'tomorrow'].includes(result?.day) ? result.day : undefined;
        respond(res, req.method, 200, { text, source: agendaPreview ? 'agenda-preview' : 'calendar', agendaDay });
        return;
      }
    }
    if (gmail) {
      const result = await queryGmail(gmail, messages.at(-1).content, abort.signal, mailDay());
      abort.signal.throwIfAborted();
      if (result !== null) {
        respond(res, req.method, 200, { text: result, source: 'gmail' });
        return;
      }
    }
    await verifyLocalModel(ollamaPort, abort.signal);
    const stream = singleHeader(req, 'accept') === 'text/plain';
    const language = { role: 'system', content: 'Você é a Íris, uma assistente pessoal. Responda sempre em português do Brasil, mesmo se a pergunta ou o histórico estiverem em outro idioma. Preserve nomes próprios, citações e código no idioma original quando necessário.' };
    // Gemma folds the system message into the first turn; reinforce the language in the current turn.
    const question = messages.at(-1);
    const localizedQuestion = { ...question, content: question.content + '\n\n[Responda somente em portugu\u00EAs do Brasil.]' };
    const payload = { model: MODEL, messages: [language, ...messages.slice(0, -1), localizedQuestion], stream, keep_alive: MODEL_KEEP_ALIVE, options: { num_predict: 256 } };
    if (stream) {
      await localRequest(ollamaPort, '/api/chat', payload, MAX_STREAM_BYTES, abort.signal,
        incoming => relayChat(incoming, res, abort.signal, onMetrics));
      return;
    }
    const answer = await localRequest(ollamaPort, '/api/chat', payload, 64 * 1024, abort.signal);
    if (hasRemoteMetadata(answer) || answer.model !== MODEL || answer.done !== true ||
        answer.message?.role !== 'assistant' ||
        (answer.message.tool_calls !== undefined &&
          (!Array.isArray(answer.message.tool_calls) || answer.message.tool_calls.length !== 0)) ||
        typeof answer.message.content !== 'string' || !answer.message.content.trim() ||
        answer.message.content.length > MAX_TEXT) throw new Failure(502);
    if (abort.signal.aborted) throw abort.signal.reason;
    reportMetrics(answer, onMetrics);
    respond(res, req.method, 200, { text: answer.message.content });
  } finally {
    clearTimeout(timeout);
    res.removeListener('close', clientClosed);
    req.removeListener('aborted', clientClosed);
  }
}

// Ports/callback here are trusted in-process test hooks, not environment upstream overrides or HTTP parameters.
export function createIrisServer({ ollamaPort = 11434, timeoutMs = 45000, onMetrics, preload = false, agendaPreview, agendaQuery, readAgendaDay, gmail, outlook, readWeather, readAiUsage = createUsageReader() } = {}) {
  if (!Number.isInteger(ollamaPort) || ollamaPort < 1 || ollamaPort > 65535 ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 45000 ||
      typeof preload !== 'boolean' ||
      (agendaPreview !== undefined && typeof agendaPreview !== 'function') ||
      (agendaQuery !== undefined && typeof agendaQuery !== 'function') ||
      (readAgendaDay !== undefined && typeof readAgendaDay !== 'function') ||
      (gmail !== undefined && typeof gmail?.listInbox !== 'function') ||
      (outlook !== undefined && (typeof outlook?.listInbox !== 'function' || typeof outlook?.unreadCount !== 'function')) ||
      (readWeather !== undefined && typeof readWeather !== 'function') || typeof readAiUsage !== 'function' ||
      (onMetrics !== undefined && typeof onMetrics !== 'function')) throw new TypeError('Configuração local inválida.');
  const warmup = createModelWarmup(ollamaPort, preload);
  const mailArrivals = createMailArrivals({ gmail, outlook });

  const server = http.createServer({
    maxHeaderSize: 16 * 1024, headersTimeout: 10000, requestTimeout: 45000,
  }, async (req, res) => {
    // Consume socket errors without printing request or model payloads.
    req.on('error', () => {});
    res.on('error', () => {});
    setCommonHeaders(res);
    try {
      const expectedHost = LOOPBACK + ':' + server.address()?.port;
      if (req.socket.localAddress !== LOOPBACK || req.socket.remoteAddress !== LOOPBACK ||
          singleHeader(req, 'host') !== expectedHost) throw new Failure(403);
      if (req.url === '/api/ai-usage') {
        if (req.method !== 'GET') {
          res.setHeader('Allow', 'GET');
          throw new Failure(405);
        }
        if (singleHeader(req, 'sec-fetch-site') !== 'same-origin' ||
            singleHeader(req, 'x-iris-usage') !== 'dashboard' ||
            (req.headers.origin !== undefined && singleHeader(req, 'origin') !== 'http://' + expectedHost))
          throw new Failure(403);
        res.setHeader('Cache-Control', 'no-store');
        respond(res, req.method, 200, await readAiUsage());
        return;
      }
      if (req.url === '/api/model-status') {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.setHeader('Allow', 'GET, HEAD');
          throw new Failure(405);
        }
        respond(res, req.method, 200, { state: warmup.state });
        return;
      }
      if (req.url === '/api/agenda/day' || req.url?.startsWith('/api/agenda/day?')) {
        if (!readAgendaDay) throw new Failure(404);
        if (req.method !== 'GET') {
          res.setHeader('Allow', 'GET');
          throw new Failure(405);
        }
        if (singleHeader(req, 'sec-fetch-site') !== 'same-origin' ||
            singleHeader(req, 'x-iris-agenda') !== 'day' ||
            (req.headers.origin !== undefined && singleHeader(req, 'origin') !== 'http://' + expectedHost))
          throw new Failure(403);
        const date = /^\/api\/agenda\/day\?date=(\d{4}-\d{2}-\d{2})$/.exec(req.url)?.[1];
        const abort = new AbortController();
        const onClose = () => abort.abort();
        res.once('close', onClose);
        try {
          const { status, data } = await agendaDayResponse(date, readAgendaDay, abort.signal);
          respond(res, req.method, status, data);
        } finally {
          res.off('close', onClose);
        }
        return;
      }
      if (req.url === '/api/mail/arrivals') {
        if (req.method !== 'GET') {
          res.setHeader('Allow','GET');
          throw new Failure(405);
        }
        if (singleHeader(req,'sec-fetch-site') !== 'same-origin' || singleHeader(req,'x-iris-mail') !== 'arrivals' ||
            (req.headers.origin !== undefined && singleHeader(req,'origin') !== 'http://' + expectedHost)) throw new Failure(403);
        const abort=new AbortController();
        const cancel=()=>abort.abort();
        res.once('close',cancel);
        try { respond(res,req.method,200,await mailArrivals({signal:abort.signal})); }
        finally { res.off('close',cancel); }
        return;
      }
      const outlookRequest = req.url?.startsWith('/api/outlook/inbox?');
      if (req.url === '/api/mail/summary' || outlookRequest || req.url === '/api/weather/today') {
        if (req.method !== 'GET') {
          res.setHeader('Allow', 'GET');
          throw new Failure(405);
        }
        const isWeather = req.url === '/api/weather/today';
        const isSummary = req.url === '/api/mail/summary';
        if (isWeather && !readWeather) throw new Failure(404);
        if (singleHeader(req, 'sec-fetch-site') !== 'same-origin' ||
            (!isWeather && singleHeader(req, 'x-iris-mail') !== (isSummary ? 'summary' : 'outlook')) ||
            (req.headers.origin !== undefined && singleHeader(req, 'origin') !== 'http://' + expectedHost))
          throw new Failure(403);
        const controller = new AbortController();
        const onClose = () => controller.abort();
        res.once('close', onClose);
        try {
          if (isWeather) {
            try {
              const forecast = await readWeather({ signal:controller.signal });
              respond(res, req.method, 200, { state:'ready', forecast });
            } catch {
              respond(res, req.method, 502, { state:'unavailable' });
            }
          } else if (isSummary) {
            respond(res, req.method, 200, await mailSummary(gmail, outlook, controller.signal, mailDay()));
          } else {
            const page = /^\/api\/outlook\/inbox\?view=unread(?:&pageToken=([A-Za-z0-9_-]{24}))?$/.exec(req.url);
            if (!page) throw new Failure(400);
            const { status, data } = await outlookInbox(outlook, controller.signal, page[1], mailDay());
            respond(res, req.method, status, data);
          }
        } finally {
          res.off('close', onClose);
        }
        return;
      }
      if (req.url === '/api/gmail/inbox' || req.url?.startsWith('/api/gmail/inbox?')) {
        if (!gmail) throw new Failure(404);
        if (req.method !== 'GET') {
          res.setHeader('Allow', 'GET');
          throw new Failure(405);
        }
        if (singleHeader(req, 'sec-fetch-site') !== 'same-origin' ||
            singleHeader(req, 'x-iris-gmail') !== 'inbox' ||
            (req.headers.origin !== undefined && singleHeader(req, 'origin') !== 'http://' + expectedHost))
          throw new Failure(403);
        const page = /^\/api\/gmail\/inbox\?view=unread(?:&pageToken=([A-Za-z0-9_-]{24}))?$/.exec(req.url);
        if (!page) throw new Failure(400);
        const controller = new AbortController();
        const onClose = () => controller.abort();
        res.once('close', onClose);
        try {
          const { status, data } = await inboxResponse(gmail, controller.signal, { paged:true, pageToken:page[1], day:mailDay() });
          respond(res, req.method, status, data);
        } finally {
          res.off('close', onClose);
        }
        return;
      }
      if (req.url === '/api/chat') {
        if (req.method !== 'POST') {
          res.setHeader('Allow', 'POST');
          throw new Failure(405);
        }
        if (singleHeader(req, 'origin') !== 'http://' + expectedHost) throw new Failure(403);
        if (warmup.state !== 'ready') throw new Failure(warmup.state === 'loading' ? 425 : 503);
        await chat(req, res, { ollamaPort, timeoutMs, onMetrics, agendaPreview, agendaQuery, gmail });
        return;
      }
      const asset = ASSETS.get(req.url);
      if (!asset) throw new Failure(404);
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        throw new Failure(405);
      }
      const bytes = await readFile(new URL(asset, import.meta.url)).catch(() => { throw new Failure(404); });
      if (asset === 'index.html' && !agendaPreview) {
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), on-device-speech-recognition=(self)');
      }
      respond(res, req.method, 200, bytes, MIME[extname(asset)]);
    } catch (error) {
      const status = error instanceof Failure ? error.status : 503;
      if (res.headersSent) {
        if (!res.destroyed && !res.writableEnded) res.end(JSON.stringify({ error: status }) + '\n');
      } else reject(req, res, status);
    }
  });
  server.once('listening', () => { void warmup.start(); });
  server.once('close', () => warmup.close());
  // Restrict even programmatic .listen() callers to an explicit loopback address.
  const listen = server.listen.bind(server);
  server.listen = (port, host, callback) => {
    if (host !== LOOPBACK || !Number.isInteger(port) || port < 0 || port > 65535)
      throw new TypeError('Escuta permitida somente em 127.0.0.1.');
    return listen(port, host, callback);
  };
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rawPort = process.env.IRIS_PORT ?? '43177';
  const port = /^[0-9]{1,5}$/.test(rawPort) ? Number(rawPort) : 0;
  const args = process.argv.slice(2);
  const useIsolatedOllama = args.length === 1 && args[0] === '--ollama-isolado';
  if (args.length !== 0 && !useIsolatedOllama) {
    console.error('Argumento inválido. Use node server.mjs ou node server.mjs --ollama-isolado.');
    process.exitCode = 1;
  } else if (port < 1 || port > 65535) {
    console.error('IRIS_PORT inválida.');
    process.exitCode = 1;
  } else {
    const provider = process.platform === 'win32'
      ? createGoogleCalendarProvider({ getAccessToken: windowsAccessToken() })
      : undefined;
    const corporateMail = provider ? {
      ...createLocawebProvider({getCredential:getLocawebCredential}),
      accountAddress:locawebAddress,
    } : undefined;
    const server = createIrisServer({
      ollamaPort: useIsolatedOllama ? 11529 : 11434, preload: useIsolatedOllama,
      agendaQuery: provider ? createAgendaQuery({ provider }) : undefined,
      readAgendaDay: provider ? createAgendaDayReader(provider) : undefined,
      gmail: provider ? createGmailMetadataProvider({ getAccessToken: windowsAccessToken('gmail') }) : undefined,
      readWeather: provider ? createWeatherReader() : undefined,
      outlook:corporateMail,
    });
    server.on('error', () => {
      console.error('Não foi possível iniciar a Iris na porta local indicada.');
      process.exitCode = 1;
    });
    server.listen(port, LOOPBACK, () => console.log('Iris local: http://' + LOOPBACK + ':' + port + '/'));
  }
}
