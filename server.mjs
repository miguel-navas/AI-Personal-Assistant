import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';

const LOOPBACK = '127.0.0.1';
const MODEL = 'gemma:latest';
const MODEL_DIGEST = 'a72c7f4d0a15522df81486d13ce432c79e191bda2558d024fbad4362c4f7cbf8';
const MAX_INPUT = 2000;
const MAX_MESSAGES = 13; // seis pares completos + próxima mensagem
const MAX_REQUEST_BYTES = 128 * 1024;
const MAX_TEXT = 8000;
const ASSETS = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'], ['/styles.css', 'styles.css'],
  ['/background.js', 'background.js'], ['/avatar.js', 'avatar.js'], ['/app.js', 'app.js'],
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
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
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
  if (!exactKeys(payload, ['messages']) || !Array.isArray(payload.messages)) throw new Failure(400);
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
function localJson(ollamaPort, endpoint, payload, maxBytes, signal) {
  return new Promise((resolve, fail) => {
    const data = payload === undefined ? undefined : Buffer.from(JSON.stringify(payload));
    const headers = data
      ? { Accept: 'application/json', 'Content-Type': 'application/json', 'Content-Length': data.length }
      : { Accept: 'application/json' };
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
      if (!isJson(incoming.headers['content-type']) || Number(incoming.headers['content-length']) > maxBytes) {
        incoming.destroy(); fail(new Failure(502)); return;
      }
      try {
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
  const tags = await localJson(ollamaPort, '/api/tags', undefined, 256 * 1024, signal);
  if (!Array.isArray(tags?.models)) throw new Failure(503);
  const models = tags.models.filter(row => row?.name === MODEL || row?.model === MODEL);
  const model = models.length === 1 ? models[0] : null;
  if (hasRemoteMetadata(model) || (model.name !== undefined && model.name !== MODEL) ||
      (model.model !== undefined && model.model !== MODEL) ||
      model.digest !== MODEL_DIGEST || !Number.isSafeInteger(model.size) || model.size <= 0 ||
      model.details?.format?.toLowerCase?.() !== 'gguf') throw new Failure(503);
  const show = await localJson(ollamaPort, '/api/show', { model: MODEL, verbose: false }, 512 * 1024, signal);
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
      const result = await localJson(ollamaPort, '/api/generate', {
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

async function chat(req, res, { ollamaPort, timeoutMs, onMetrics }) {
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
    const messages = validateMessages(asJson(await readBytes(
      req, MAX_REQUEST_BYTES, abort.signal, new Failure(400), new Failure(413)), 400));
    await verifyLocalModel(ollamaPort, abort.signal);
    const answer = await localJson(ollamaPort, '/api/chat', {
      model: MODEL, messages, stream: false, keep_alive: MODEL_KEEP_ALIVE, options: { num_predict: 256 },
    }, 64 * 1024, abort.signal);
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
export function createIrisServer({ ollamaPort = 11434, timeoutMs = 45000, onMetrics, preload = false } = {}) {
  if (!Number.isInteger(ollamaPort) || ollamaPort < 1 || ollamaPort > 65535 ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 45000 ||
      typeof preload !== 'boolean' ||
      (onMetrics !== undefined && typeof onMetrics !== 'function')) throw new TypeError('Configuração local inválida.');
  const warmup = createModelWarmup(ollamaPort, preload);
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
      if (req.url === '/api/model-status') {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.setHeader('Allow', 'GET, HEAD');
          throw new Failure(405);
        }
        respond(res, req.method, 200, { state: warmup.state });
        return;
      }
      if (req.url === '/api/chat') {
        if (req.method !== 'POST') {
          res.setHeader('Allow', 'POST');
          throw new Failure(405);
        }
        if (singleHeader(req, 'origin') !== 'http://' + expectedHost) throw new Failure(403);
        if (warmup.state !== 'ready') throw new Failure(warmup.state === 'loading' ? 425 : 503);
        await chat(req, res, { ollamaPort, timeoutMs, onMetrics });
        return;
      }
      const asset = ASSETS.get(req.url);
      if (!asset) throw new Failure(404);
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        throw new Failure(405);
      }
      const bytes = await readFile(new URL(asset, import.meta.url)).catch(() => { throw new Failure(404); });
      respond(res, req.method, 200, bytes, MIME[extname(asset)]);
    } catch (error) {
      reject(req, res, error instanceof Failure ? error.status : 503);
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
    const server = createIrisServer({ ollamaPort: useIsolatedOllama ? 11529 : 11434, preload: useIsolatedOllama });
    server.on('error', () => {
      console.error('Não foi possível iniciar a Iris na porta local indicada.');
      process.exitCode = 1;
    });
    server.listen(port, LOOPBACK, () => console.log('Iris local: http://' + LOOPBACK + ':' + port + '/'));
  }
}
