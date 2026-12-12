// Mobile disclosure only; desktop panels follow the existing grid.
const mobileCardsToggle = document.querySelector('#mobile-cards-toggle');
if (mobileCardsToggle) {
  const dashboard = mobileCardsToggle.closest('.dashboard');
  const label = mobileCardsToggle.querySelector('span');
  function setMobileCards(expanded) {
    dashboard.dataset.mobileCards = expanded ? 'open' : 'closed';
    mobileCardsToggle.setAttribute('aria-expanded', String(expanded));
    label.textContent = expanded ? 'Ocultar cards' : 'Mostrar cards';
  }
  setMobileCards(false);
  mobileCardsToggle.hidden = false;
  mobileCardsToggle.addEventListener('click', () => {
    setMobileCards(mobileCardsToggle.getAttribute('aria-expanded') !== 'true');
  });
}

const clock = document.querySelector('#clock');
const today = document.querySelector('#today');
const form = document.querySelector('#command-form');
const input = document.querySelector('#command');
const sendButton = form.querySelector('[type="submit"]');
const messages = document.querySelector('#messages');
const clear = document.querySelector('#clear');
const cancelRequest = document.querySelector('#cancel-request');
const quickButtons = [...document.querySelectorAll('[data-command]')];
const status = document.querySelector('#core-status');
const statusLabel = status.querySelector('span');
const welcome = messages.firstElementChild.cloneNode(true);
const voicePreview = document.querySelector('#voice-preview');
const voiceToggle = document.querySelector('#voice-toggle');
const coreVisual = document.querySelector('#core-visual');
const avatar = document.querySelector('#iris-avatar');
const avatarImage = avatar.querySelector('img');
const avatarToggle = document.querySelector('#avatar-toggle');
const speech = window.speechSynthesis;
const supportsVoice = Boolean(speech && window.SpeechSynthesisUtterance);
const canChat = window.location.protocol === 'http:' && window.location.hostname === '127.0.0.1';
const INPUT_LIMIT = 2000;
const PAIR_LIMIT = 6;
const TIME_LIMIT = 45_000;
let modelState = canChat ? 'loading' : 'unavailable';

const timeFormat = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short' });
const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full' });

function updateClock() {
  const now = new Date();
  clock.textContent = timeFormat.format(now);
  clock.dateTime = now.toISOString();
  today.textContent = dateFormat.format(now);
}

// BEGIN IRIS LOCAL CALENDAR
// Equinócios e solstícios em UTC, por ordem março/junho/setembro/dezembro.
// Fonte: https://aa.usno.navy.mil/api/seasons?year=2026 (consultado por ano).
// 2024 fornece a transição anterior a janeiro de 2025. Não busca dados em execução.
const irisCalendar = (() => {
  const transitions = [
    ["2024-03-20T03:06:00Z","2024-06-20T20:51:00Z","2024-09-22T12:44:00Z","2024-12-21T09:20:00Z"],
    ["2025-03-20T09:01:00Z","2025-06-21T02:42:00Z","2025-09-22T18:19:00Z","2025-12-21T15:03:00Z"],
    ["2026-03-20T14:46:00Z","2026-06-21T08:24:00Z","2026-09-23T00:05:00Z","2026-12-21T20:50:00Z"],
    ["2027-03-20T20:25:00Z","2027-06-21T14:11:00Z","2027-09-23T06:02:00Z","2027-12-22T02:42:00Z"],
    ["2028-03-20T02:17:00Z","2028-06-20T20:02:00Z","2028-09-22T11:45:00Z","2028-12-21T08:19:00Z"],
    ["2029-03-20T08:02:00Z","2029-06-21T01:48:00Z","2029-09-22T17:38:00Z","2029-12-21T14:14:00Z"],
    ["2030-03-20T13:52:00Z","2030-06-21T07:31:00Z","2030-09-22T23:27:00Z","2030-12-21T20:09:00Z"],
    ["2031-03-20T19:41:00Z","2031-06-21T13:17:00Z","2031-09-23T05:15:00Z","2031-12-22T01:55:00Z"],
    ["2032-03-20T01:22:00Z","2032-06-20T19:09:00Z","2032-09-22T11:11:00Z","2032-12-21T07:56:00Z"],
    ["2033-03-20T07:22:00Z","2033-06-21T01:01:00Z","2033-09-22T16:51:00Z","2033-12-21T13:46:00Z"],
    ["2034-03-20T13:17:00Z","2034-06-21T06:44:00Z","2034-09-22T22:39:00Z","2034-12-21T19:34:00Z"],
    ["2035-03-20T19:02:00Z","2035-06-21T12:33:00Z","2035-09-23T04:39:00Z","2035-12-22T01:31:00Z"]
  ].map(row => row.map(Date.parse));
  const seasonPhrases = ['no outono', 'no inverno', 'na primavera', 'no verão'];

  function seasonPhraseAt(instant, north = false) {
    const year = instant.getUTCFullYear();
    if (!Number.isInteger(year) || year < 2025 || year > 2035) return null;
    const idx = transitions[year - 2024].findLastIndex(startsAt => Number(instant) >= startsAt);
    return seasonPhrases[((idx < 0 ? 3 : idx) + (north ? 2 : 0)) % seasonPhrases.length];
  }

  function seasonName(instant) {
    const value = seasonPhraseAt(instant)?.split(' ')[1];
    return value ? value.charAt(0).toUpperCase() + value.slice(1) : null;
  }

  function seasonReply(words, now) {
    const region = / no (brasil|hemis?ferio (?:sul|norte))$/.exec(words);
    if (region) words = words.slice(0, region.index);
    const north = region?.[1]?.endsWith(' norte') === true;
    const hemisphere = north ? 'norte' : 'sul';
    const current = /^(?:em (?:que|qual) estacao(?: do ano)? (?:nos )?(?:estamos|estamo|estaos|estao)|(?:em )?que estacao(?: do ano)? (?:e hoje|e agora)|qual (?:e )?a estacao(?: do ano)?(?: atual| de hoje| agora)?|estacao (?:do ano|atual))$/.test(words);
    const dated = /^(?:qual (?:e )?a estacao(?: do ano)?|(?:em )?(?:qual|que) estacao(?: do ano)? (?:estavamos|estaremos|estamos)) em (\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(words);
    if (!current && !dated) return null;
    let instant = now;
    let explicitLabel;
    if (dated) {
      const [, dd, mm, yyyy] = dated;
      const [day, month, year] = [dd,mm,yyyy].map(Number);
      // Uma data sem hora representa o meio-dia no horário de Brasília.
      instant = new Date(Date.UTC(year, month - 1, day, 15));
      if (instant.getUTCFullYear() !== year || instant.getUTCMonth() !== month - 1 || instant.getUTCDate() !== day)
        return 'Essa data não é válida. Use o formato dia, mês e ano.';
      explicitLabel = new Intl.DateTimeFormat('pt-BR', {dateStyle:'long', timeZone:'America/Sao_Paulo'}).format(instant);
    }
    const phase = seasonPhraseAt(instant, north);
    if (phase === null) return 'Meu calendário astronômico local cobre somente os anos de 2025 a 2035.';
    return explicitLabel
      ? 'Ao meio-dia de ' + explicitLabel + ', no horário de Brasília, a estação é ' + phase.replace(/^na /, 'a ').replace(/^no /, 'o ') + ' no hemisfério ' + hemisphere + '.'
      : 'Estamos ' + phase + ', pelo calendário astronômico do hemisfério ' + hemisphere + '.';
  }

  function stripEmojis(text) {
    const emoji = /(?:[#*0-9]\uFE0F?\u20E3|[\u00A9\u00AE\u2122]\uFE0F|(?![\u00A9\u00AE\u2122])[\p{Extended_Pictographic}\p{Emoji_Presentation}])(?:[\uFE0E\uFE0F\u200D\p{Emoji_Modifier}]|[\u{E0020}-\u{E007F}])*/gu;
    if (!emoji.test(text)) return text;
    return text.replace(emoji, (_, at, original) => /[\p{L}\p{N}]$/u.test(original.slice(0, at)) &&
      /^[\p{L}\p{N}]/u.test(original.slice(at + _.length)) ? ' ' : '')
      .replace(/[^\S\r\n]{2,}/g, ' ').replace(/[ \t]+(?=[,;.!?:])/g, '').trim();
  }

  function plainModelReply(text) {
    // Keep literal arithmetic, bullets and underscores not paired as emphasis.
    return stripEmojis(text.replace(/(\\?\*\\?\*|__)([^\s\r\n](?:[^\r\n]*?[^\s\r\n])?)\1/g, '$2')).trim();
  }

  return Object.freeze({seasonReply, seasonName, plainModelReply, stripEmojis});
})();
// END IRIS LOCAL CALENDAR

function localReply(command, now) {
  const dictated = /^diga(?:\s*:\s*|\s+)([\s\S]+)$/iu.exec(command)?.[1].trim();
  if (dictated) return dictated;
  if (/^diga\s*:?\s*$/iu.test(command)) return 'Escreva a frase depois de “Diga:”.';
  const words = command.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[.!?]+$/, '').trim().replace(/\s+/g, ' ')
    .replace(/^por favor,? /, '').replace(/,? por favor$/, '')
    .replace(/^(?:(?:voce )?pode )?(?:me )?(?:diga|informe|me dizer|dizer|informar) /, '')
    .replace(/^(?:as|a|o) (?=horas?$|horario$)/, '');
  const season = irisCalendar.seasonReply(words, now);
  if (season !== null) return season;
  if (/^(?:(?:que|quantas) horas?(?: (?:sao|e))?|qual (?:e )?(?:a hora|o horario)|hora(?: atual)?|horario(?: atual)?)$/.test(words)) {
    return 'Agora são ' + timeFormat.format(now) + '.';
  }
  if (/^(?:qual (?:e )?a data(?: de hoje)?|(?:a )?data(?: de hoje| atual)?|(?:que|qual) dia(?: e hoje| e| de hoje)?|que dia da semana (?:e hoje|e)|dia de hoje)$/.test(words)) {
    return 'Hoje é ' + dateFormat.format(now) + '.';
  }
  if (/^(?:ajuda|comandos?(?: (?:locais|disponiveis))?|(?:o )?que voce pode fazer|como funciona)$/.test(words)) {
    return 'Posso informar a hora, a data e a estação do ano. Para ouvir uma frase, escreva “Diga:” seguido do texto.';
  }
  if (/^(?:ola|oi|bom dia|boa tarde|boa noite)$/.test(words)) return 'Olá. Em que posso ajudar?';
  return null;
}

function appendMessage(role, message, now = new Date()) {
  const entry = document.createElement('article');
  entry.className = 'message ' + role;

  const meta = document.createElement('div');
  meta.className = 'message-meta';
  const author = document.createElement('strong');
  author.textContent = role === 'user' ? 'Você' : 'Iris';
  const timestamp = document.createElement('time');
  timestamp.dateTime = now.toISOString();
  timestamp.textContent = timeFormat.format(now);
  meta.append(author, timestamp);

  const content = document.createElement('p');
  content.textContent = role === 'assistant' ? irisCalendar.stripEmojis(message) || 'Não há texto para exibir.' : message;
  entry.append(meta, content);
  messages.append(entry);
  messages.scrollTop = messages.scrollHeight;
  return content;
}

let statusTimeout;
let voiceEnabled = true;
let activeSpeech;
let speechStarted = false;
let showAvatarInStandby = false;
let hideAvatarUntilNextReply = false;
let generation = 0;
let activeRequest = null;
let modelHistory = [];
let agendaDay;
let microphone;
let refreshCoreFrame = () => {};
let noteCoreSpeechWord = () => {};

function refreshAvatar() {
  const ready = avatarImage.complete && avatarImage.naturalWidth > 0;
  const visible = ready && (showAvatarInStandby || (speechStarted && !hideAvatarUntilNextReply));
  coreVisual.classList.toggle('is-avatar-visible', visible);
  coreVisual.classList.toggle('is-speaking', visible && speechStarted);
  avatar.setAttribute('aria-hidden', String(!visible));
  avatarToggle.disabled = !ready;
  avatarToggle.textContent = visible ? 'Ver esfera' : 'Ver Iris';
}

avatarImage.addEventListener('load', refreshAvatar);
avatarToggle.addEventListener('click', () => {
  showAvatarInStandby = !coreVisual.classList.contains('is-avatar-visible');
  hideAvatarUntilNextReply = speechStarted && !showAvatarInStandby;
  refreshAvatar();
});
refreshAvatar();

function setStatus(state, text, duration) {
  window.clearTimeout(statusTimeout);
  status.dataset.state = state;
  if (coreVisual.dataset.state !== state) {
    coreVisual.dataset.state = state;
    refreshCoreFrame();
  }
  statusLabel.textContent = text;
  if (duration) statusTimeout = window.setTimeout(showReady, duration);
}

function showReady(text, duration) {
  if (!text && canChat && modelState === 'loading') {
    setStatus('thinking', 'Carregando modelo… Você já pode usar os comandos básicos.');
    return;
  }
  if (!text && canChat && modelState === 'unavailable') {
    setStatus('unavailable', 'Modelo indisponível. Reinicie a Íris ou use os comandos básicos.');
    return;
  }
  setStatus('ready', text ?? (canChat ? 'Pronta para conversar' : 'Modo local: comandos básicos'), duration);
}

async function watchModelStartup() {
  const deadline = performance.now() + 125_000;
  while (performance.now() < deadline && modelState === 'loading') {
    try {
      const response = await fetch('/api/model-status', {
        cache: 'no-store', mode: 'same-origin', credentials: 'omit', redirect: 'error',
        signal: AbortSignal.timeout(2500)
      });
      if (!response.ok) break;
      const result = await response.json();
      if (result?.state === 'ready' || result?.state === 'unavailable') {
        modelState = result.state;
        if (!activeRequest && !activeSpeech && !previewPlaying && !microphone?.listening()) showReady();
        return;
      }
      if (result?.state !== 'loading') break;
    } catch { break; }
    await new Promise(resolve => window.setTimeout(resolve, 500));
  }
  modelState = 'unavailable';
  if (!activeRequest && !activeSpeech && !previewPlaying && !microphone?.listening()) showReady();
}

function getPortugueseVoice() {
  const portuguese = speech.getVoices().filter((voice) => voice.localService && /^pt(?:-|$)/i.test(voice.lang));
  const isBrazilian = (voice) => voice.lang.toLowerCase() === 'pt-br';
  const microsoftMaria = portuguese.find((voice) => isBrazilian(voice) && /\bmicrosoft\b.*\bmaria\b/i.test(voice.name));
  const feminine = /\b(maria|francisca|fernanda|luciana|vitoria|camila|leticia|joana|ines|catarina|raquel|helena)\b/i;
  const preferred = portuguese.filter((voice) => feminine.test(voice.name.normalize('NFD').replace(/\p{M}/gu, '')));
  return microsoftMaria ?? preferred.find(isBrazilian) ?? preferred[0]
    ?? portuguese.find(isBrazilian) ?? portuguese[0];
}

function stopSpeaking() {
  if (previewPlaying) finishRecordedPreview(previewAttempt);
  if (!activeSpeech) return;
  activeSpeech = undefined;
  speechStarted = false;
  avatarFace.endSpeech();
  refreshAvatar();
  speech.cancel();
  voicePreview.textContent = 'Ouvir Iris';
  if (status.dataset.state === 'speaking') showReady();
}

function speak(text) {
  stopSpeaking();
  text = irisCalendar.stripEmojis(text);
  if (!text.trim()) return;
  if (microphone?.armed()) microphone.cancel();
  const voice = supportsVoice ? getPortugueseVoice() : undefined;
  if (!voice) {
    setStatus('unavailable', 'Voz local em português indisponível', 6500);
    return;
  }

  const spokenText = text.replace(/\b(\d{1,2}):(\d{2})\b/g, (_, hours, minutes) => {
    const hour = Number(hours);
    const minute = Number(minutes);
    const time = hour + ' ' + (hour === 1 ? 'hora' : 'horas');
    return minute ? time + ' e ' + minute + ' ' + (minute === 1 ? 'minuto' : 'minutos') : time;
  });
  const utterance = new window.SpeechSynthesisUtterance(spokenText);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  utterance.pitch = .8;
  utterance.rate = .87;
  utterance.onstart = () => {
    if (activeSpeech !== utterance) return;
    speechStarted = true;
    hideAvatarUntilNextReply = false;
    setStatus('speaking', 'Falando');
    avatarFace.beginSpeech(utterance.text, utterance.rate);
    refreshAvatar();
  };
  utterance.onboundary = (event) => {
    if (activeSpeech === utterance && speechStarted && event.name === 'word') {
      avatarFace.alignSpeech(event.charIndex);
      noteCoreSpeechWord();
    }
  };
  utterance.onend = utterance.onerror = (event) => {
    if (activeSpeech !== utterance) return;
    activeSpeech = undefined;
    speechStarted = false;
    avatarFace.endSpeech();
    refreshAvatar();
    voicePreview.textContent = 'Ouvir Iris';
    if (event.type === 'error') setStatus('unavailable', 'Não foi possível reproduzir a voz local', 6500);
    else if (status.dataset.state === 'speaking') showReady();
  };
  activeSpeech = utterance;
  voicePreview.textContent = 'Parar voz';
  try {
    speech.speak(utterance);
  } catch {
    activeSpeech = undefined;
    voicePreview.textContent = 'Ouvir Iris';
    setStatus('unavailable', 'Não foi possível reproduzir a voz local', 6500);
  }
}

if (supportsVoice) speech.getVoices();
voicePreview.hidden = false;
voiceToggle.hidden = !supportsVoice;
const previewButtonLabel = voicePreview.textContent;
const previewAudio = new Audio('./iris-voice-preview.wav');
previewAudio.preload = 'none';
let previewAttempt = 0;
let previewPlaying = false;

function finishRecordedPreview(attempt, failed = false) {
  if (!previewPlaying || attempt !== previewAttempt) return;
  previewPlaying = false;
  previewAttempt++;
  previewAudio.pause();
  if (previewAudio.readyState) previewAudio.currentTime = 0;
  voicePreview.textContent = previewButtonLabel;
  if (failed) setStatus('unavailable', 'Não foi possível tocar o áudio da demonstração', 6500);
  else if (status.dataset.state === 'speaking') showReady();
}
previewAudio.addEventListener('ended', () => finishRecordedPreview(previewAttempt));
previewAudio.addEventListener('error', () => finishRecordedPreview(previewAttempt, true));

voicePreview.addEventListener('click', async () => {
  if (activeRequest) return;
  if (previewPlaying) return finishRecordedPreview(previewAttempt);
  if (activeSpeech) return stopSpeaking();
  if (supportsVoice && getPortugueseVoice()) return speak('Olá. Eu sou a Íris. Pronta para ajudar.');

  const attempt = ++previewAttempt;
  previewPlaying = true;
  if (microphone?.armed()) microphone.cancel();
  voicePreview.textContent = 'Parar voz';
  setStatus('speaking', 'Reproduzindo demonstração');
  try {
    await previewAudio.play();
  } catch {
    finishRecordedPreview(attempt, true);
  }
});
voiceToggle.addEventListener('click', () => {
  voiceEnabled = !voiceEnabled;
  voiceToggle.setAttribute('aria-pressed', String(voiceEnabled));
  if (!voiceEnabled) stopSpeaking();
});

function syncControls() {
  const busy = activeRequest !== null;
  microphone?.refresh();
  form.setAttribute('aria-busy', String(busy));
  sendButton.disabled = busy;
  voicePreview.disabled = busy;
  for (const button of quickButtons) button.disabled = busy;
  cancelRequest.hidden = !busy;
}

function cancelActiveRequest() {
  generation += 1;
  const pending = activeRequest;
  activeRequest = null;
  if (pending) {
    window.clearTimeout(pending.timeout);
    pending.controller.abort();
    pending.draft?.parentElement.remove();
  }
  syncControls();
  return Boolean(pending);
}

function unavailable(text) {
  appendMessage('assistant', text);
  setStatus('unavailable', 'IA local indisponível');
}

function responseError(code) {
  if (code === 408 || code === 504) return 'A resposta demorou demais. Você pode tentar novamente ou usar os comandos básicos.';
  if (code === 429 || code === 409) return 'A IA local está ocupada. Aguarde um momento e tente novamente.';
  if (code === 400 || code === 413 || code === 422) return 'A mensagem não pôde ser enviada. Confira o texto e tente novamente.';
  return 'Não consegui conversar com a IA local. Os comandos básicos continuam disponíveis.';
}


async function readChatStream(response, onDelta) {
  if (!response.body) throw new Error('Resposta sem corpo');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let rest = '';
  let text = '';
  let done = false;
  let size = 0;

  function consume(line) {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (!event || done || Object.keys(event).length !== 1) throw new Error('Fluxo inválido');
    if (event.done === true) { done = true; return; }
    if (event.error === 504) throw Object.assign(new Error('Fluxo expirado'), { status: 504 });
    if (typeof event.delta !== 'string') throw new Error('Fluxo interrompido');
    text += event.delta;
    if (text.length > 8000) throw new Error('Resposta longa demais');
    onDelta(text);
  }

  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 512 * 1024) throw new Error('Fluxo longo demais');
      const lines = (rest + decoder.decode(part.value, { stream: true })).split('\n');
      rest = lines.pop();
      for (const line of lines) consume(line);
    }
    consume(rest + decoder.decode());
    if (!done || !text.trim()) throw new Error('Resposta incompleta');
    return text;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// BEGIN IRIS WEATHER CHAT
function isWeatherQuestion(command) {
  const words = command.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[?!.,]+$/, '').trim().replace(/\s+/g, ' ');
  return /^(?:qual (?:e )?|como (?:esta|ta) )?(?:o |a )?(?:clima|tempo|temperatura|previsao do tempo)(?: agora| hoje| aqui| em santo andre){0,2}$/.test(words);
}

async function readWeatherAnswer(signal) {
  const missing = 'Não consegui consultar o clima de Santo André agora. Tente novamente em instantes.';
  try {
    const response = await fetch('/api/weather/today', {
      mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
    });
    if (!response.ok) return missing;
    const data = await response.json();
    const { city, current, source } = data?.forecast ?? {};
    if (data?.state !== 'ready' || source !== 'Open-Meteo' || city !== 'Santo André, SP' ||
        !Number.isFinite(current?.temperatureC) || typeof current?.condition !== 'string') return missing;
    const fmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
    const condition = current.condition.toLocaleLowerCase('pt-BR');
    const wind = Number.isFinite(current.windKmh) ? ' Vento a ' + fmt.format(current.windKmh) + ' quilômetros por hora.' : '';
    return 'Em Santo André, a temperatura agora é de ' + fmt.format(current.temperatureC) +
      ' graus Celsius. Condição atual: ' + condition + '.' + wind + ' Dados do Open-Meteo.';
  } catch {
    return missing;
  }
}
// END IRIS WEATHER CHAT

async function requestReply(command, weatherQuestion = false) {
  // The continuation flag is separate from model history and never contains events.
  const previousAgendaDay = agendaDay;
  agendaDay = undefined;
  const pending = { id: ++generation, controller: new AbortController(), timeout: undefined };
  activeRequest = pending;
  syncControls();
  setStatus('thinking', 'Pensando…');
  const isCurrent = () => activeRequest === pending && generation === pending.id;
  pending.timeout = window.setTimeout(() => {
    if (!isCurrent()) return;
    cancelActiveRequest();
    unavailable(responseError(504));
  }, TIME_LIMIT);

  try {
    if (weatherQuestion) {
      const answer = await readWeatherAnswer(pending.controller.signal);
      if (!isCurrent()) return;
      appendMessage('assistant', answer);
      showReady('Resposta enviada', 2100);
      if (supportsVoice && voiceEnabled) speak(answer);
      return;
    }
    const response = await fetch('/api/chat', {
      method: 'POST',
      mode: 'same-origin',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', Accept: 'text/plain' },
      body: JSON.stringify({ messages: [...modelHistory, { role: 'user', content: command }], agendaDay: previousAgendaDay }),
      signal: pending.controller.signal
    });
    if (!isCurrent()) return;
    if (!response.ok) {
      unavailable(responseError(response.status));
      return;
    }
    const type = response.headers.get('Content-Type')?.split(';', 1)[0].trim();
    const payload = type === 'application/json' ? await response.json() : null;
    const raw = type === 'text/plain'
      ? await readChatStream(response, text => {
        if (!isCurrent() || !text.trim()) return;
        if (!pending.draft) {
          pending.draft = appendMessage('assistant', '', new Date());
          pending.draft.parentElement.setAttribute('aria-hidden', 'true');
          setStatus('thinking', 'Respondendo…');
        }
        const follow = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 40;
        pending.draft.textContent = irisCalendar.plainModelReply(text);
        if (follow) messages.scrollTop = messages.scrollHeight;
      })
      : payload?.text;
    if (!isCurrent()) return;
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 8000) {
      unavailable(responseError(502));
      return;
    }
    const answer = irisCalendar.plainModelReply(raw) || 'Não recebi uma resposta em texto. Tente novamente.';
    if (payload?.source === 'calendar' && ['today', 'tomorrow'].includes(payload.agendaDay)) agendaDay = payload.agendaDay;
    // The full answer is visible. Only the bounded version goes back to the model.
    const contextAnswer = answer.slice(0, INPUT_LIMIT).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
    if (!['agenda-preview', 'calendar', 'gmail'].includes(payload?.source)) {
      modelHistory = [...modelHistory, { role: 'user', content: command }, { role: 'assistant', content: contextAnswer }]
        .slice(-PAIR_LIMIT * 2);
    }
    pending.draft?.parentElement.remove();
    pending.draft = null;
    appendMessage('assistant', answer);
    showReady('Resposta enviada', 2100);
    if (payload?.source !== 'gmail' && supportsVoice && voiceEnabled) speak(answer);
  } catch (error) {
    if (isCurrent()) {
      pending.draft?.parentElement.remove();
      unavailable(responseError(error?.status === 504 ? 504 : 503));
    }
  } finally {
    if (isCurrent()) {
      window.clearTimeout(pending.timeout);
      activeRequest = null;
      syncControls();
    }
  }
}

// BEGIN IRIS MAILBOX COMMAND
function mailboxCommand(value) {
  const words = value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  if (!/^\s*(?:(?:oi|ola)[\s,]+)?(?:iris[\s,:]+\s*)?(?:(?:voce\s+)?(?:pode|consegue)\s+)?(?:me\s+)?(?:abra|abre|abrir|mostre|mostra|mostrar|exiba|exibir)\b/.test(words)) return null;
  const gmail = /\b(?:g\s*mail|google)\b/.test(words);
  const outlook = /\b(?:out\s*look|locaweb|microsoft|corporativ[oa])\b/.test(words);
  const mailbox = /\b(?:card|caixa|e-?mails?|correio)\b/.test(words);
  if (!gmail && !outlook && !mailbox) return null;
  if (/\b(?:envi\w*|exclu\w*|apag\w*|encaminh\w*|arquiv\w*|marc\w*)\b/.test(words)) return null;
  if (gmail === outlook) return 'choose';
  return gmail ? 'gmail' : 'outlook';
}
// END IRIS MAILBOX COMMAND

function submitCommand(value) {
  const command = value.trim();
  if (!command || activeRequest) return false;
  if (command.length > INPUT_LIMIT) {
    input.setAttribute('aria-invalid', 'true');
    setStatus('unavailable', 'Use até 2.000 caracteres por mensagem', 6500);
    input.focus({ preventScroll: true });
    return false;
  }
  input.removeAttribute('aria-invalid');
  microphone?.noteInteraction();
  microphone?.cancel();
  stopSpeaking();
  const now = new Date();
  const mailbox = typeof window.irisOpenMailbox === 'function' ? mailboxCommand(command) : null;
  if (mailbox) {
    agendaDay = undefined;
    appendMessage('user', command, now);
    clear.disabled = false;
    const reply = mailbox === 'choose' ? 'Qual caixa você quer abrir: Gmail ou Outlook?'
      : (window.irisOpenMailbox(mailbox) ? 'Abri o card de não lidos do ' + (mailbox === 'gmail' ? 'Gmail' : 'Outlook') + '.'
        : 'Não consegui abrir essa caixa.');
    appendMessage('assistant', reply, now);
    showReady('Comando local', 2100);
    if (supportsVoice && voiceEnabled) speak(reply);
    return true;
  }
  const weatherQuestion = canChat && isWeatherQuestion(command);
  const reply = localReply(command, now);
  if (reply === null && canChat && !weatherQuestion && modelState !== 'ready') {
    showReady(); // Preserve the unsent text until the model is ready.
    return false;
  }
  appendMessage('user', command, now);
  clear.disabled = false;
  if (reply !== null) {
    agendaDay = undefined;
    appendMessage('assistant', reply, now);
    showReady('Resposta local enviada', 2100);
    if (supportsVoice && voiceEnabled) speak(reply);
  } else if (!canChat) {
    unavailable('Neste modo, posso responder aos comandos básicos. Para conversar com a IA, abra a Íris pelo servidor local.');
  } else {
    void requestReply(command, weatherQuestion);
  }
  return true;
}

input.addEventListener('input', () => {
  input.removeAttribute('aria-invalid');
  if (microphone?.listening()) {
    microphone.cancel();
    showReady();
  }
});
microphone = window.irisSetupMicrophone?.({
  button: document.querySelector('#microphone'),
  wakeButton: document.querySelector('#voice-wake'),
  indicator: document.querySelector('#voice-wake-indicator'),
  enabled: canChat,
  blocked: () => activeRequest !== null,
  wakeBlocked: () => Boolean(activeRequest || activeSpeech || previewPlaying || input.value.trim()),
  onStart: () => { stopSpeaking(); setStatus('thinking', 'Ouvindo uma pergunta.'); },
  onStatus: text => showReady(text, 7500),
  onText: text => {
    if (input.value.trim()) return showReady('Rascunho preservado. Limpe o campo para ditar.', 7500);
    if (!submitCommand(text)) {
      input.value = text;
      input.focus({ preventScroll: true });
      showReady('Confira a frase e clique em Enviar.', 7500);
    }
  },
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (submitCommand(input.value)) {
    input.value = '';
    input.focus({ preventScroll: true });
  }
});

for (const button of quickButtons) {
  button.addEventListener('click', () => submitCommand(button.dataset.command));
}

cancelRequest.addEventListener('click', () => {
  if (!cancelActiveRequest()) return;
  stopSpeaking();
  showReady('Resposta cancelada', 3000);
  input.focus({ preventScroll: true });
});

function clearConversation() {
  microphone?.pause();
  cancelActiveRequest();
  stopSpeaking();
  modelHistory = [];
  agendaDay = undefined;
  messages.replaceChildren(welcome.cloneNode(true));
  input.value = '';
  input.removeAttribute('aria-invalid');
  showReady();
  clear.disabled = true;
}

clear.addEventListener('click', () => {
  clearConversation();
  showReady('Conversa limpa', 3000);
  input.focus({ preventScroll: true });
});

// Do not retain a conversation in the browser's in-memory back/forward page cache.
window.addEventListener('pagehide', clearConversation);
showReady();
syncControls();
if (canChat) void watchModelStartup();


updateClock();
window.setInterval(updateClock, 1000);

let agendaSelected;
const agendaDateOpen = document.querySelector('#agenda-date-open');
const agendaDateDisplay = document.querySelector('#agenda-date-display');
const agendaWeekday = document.querySelector('#agenda-weekday');
const agendaEvents = document.querySelector('#agenda-events');
const weekdayFormat = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' });
const agendaFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' });
const calendarDateFormat = new Intl.DateTimeFormat('sv-SE');
const agendaTimeFormat = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const hasLocalAgenda = window.location.protocol === 'http:' && window.location.hostname === '127.0.0.1';
let currentAgendaRequest;

async function renderAgenda() {
  const selected = agendaSelected;
  if (!selected) return;

  const day = agendaDayIso(selected);
  agendaDateDisplay.dateTime = day;
  agendaDateOpen.setAttribute('aria-label', 'Escolher data dos compromissos: ' + fullDayFormat.format(selected));
  agendaDateDisplay.textContent = agendaFormat.format(selected);
  agendaWeekday.textContent = weekdayFormat.format(selected);
  currentAgendaRequest?.abort();
  if (!hasLocalAgenda) {
    renderAgendaRows((demoAgenda.get(day) ?? []).map(([time, title, description]) =>
      ({ time, start: day + 'T' + time, title, description })), 'Nenhum compromisso neste dia.');
    return;
  }

  const request = new AbortController();
  currentAgendaRequest = request;
  showAgendaMessage('Consultando o Google Calendar…');
  try {
    const response = await fetch('/api/agenda/day?date=' + encodeURIComponent(day), {
      headers: { 'X-Iris-Agenda': 'day' }, cache: 'no-store', mode: 'same-origin', signal: request.signal,
    });
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('invalid_calendar_response');
    const data = await response.json();
    if (request !== currentAgendaRequest || request.signal.aborted) return;
    if (data.state === 'reconnect') {
      showAgendaMessage('Conecte ou autorize novamente o Google Calendar na Íris.');
      return;
    }
    if (!response.ok || data.state !== 'ready' || data.source !== 'google' ||
        data.date !== day || !Array.isArray(data.events)) throw new Error('invalid_calendar_response');
    renderAgendaRows(data.events.map(event => ({
      time: event.allDay ? 'Dia inteiro' : agendaTimeFormat.format(new Date(event.start)),
      start: event.start, title: event.title,
    })), 'Nenhum compromisso neste dia no Google Calendar.');
  } catch (error) {
    if (request === currentAgendaRequest && !request.signal.aborted)
      showAgendaMessage('Não foi possível consultar o Google Calendar. Selecione a data novamente para tentar.');
  }
}

function showAgendaMessage(message) {
  const empty = document.createElement('p');
  empty.className = 'empty';
  empty.textContent = message;
  agendaEvents.replaceChildren(empty);
}

function renderAgendaRows(events, emptyMessage) {
  if (!events.length) {
    showAgendaMessage(emptyMessage);
    return;
  }

  const list = document.createElement('ul');
  list.className = 'events';
  for (const { time, start: dateTime, title, description } of events) {
    const item = document.createElement('li');
    const start = document.createElement('time');
    start.dateTime = dateTime;
    start.textContent = time;
    const details = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = title;
    details.append(name);
    if (description) {
      const subtitle = document.createElement('small');
      subtitle.textContent = description;
      details.append(subtitle);
    }
    item.append(start, details);
    list.append(item);
  }
  agendaEvents.replaceChildren(list);
}

const agendaStart = new Date();
const agendaTomorrow = new Date(agendaStart);
agendaTomorrow.setDate(agendaTomorrow.getDate() + 1);
const demoAgenda = new Map([
  [calendarDateFormat.format(agendaStart), [
    ['09:30', 'Planejamento da semana', 'Revisar prioridades'],
    ['14:00', 'Revisão do painel Iris', 'Conferir a interface'],
    ['17:30', 'Sessão de estudos', 'Leitura e anotações'],
  ]],
  [calendarDateFormat.format(agendaTomorrow), [
    ['10:00', 'Organizar materiais', 'Separar referências para o estudo'],
  ]],
]);

function agendaDayIso(day) {
  return day.toISOString().slice(0, 10);
}

function makeAgendaDay(year, month, day) {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

function validAgendaDay(day) {
  return day.getUTCFullYear() >= 1 && day.getUTCFullYear() <= 9999;
}

function todayForAgenda() {
  return new Date(calendarDateFormat.format(new Date()) + 'T00:00:00Z');
}

function setAgendaDay(day) {
  if (!validAgendaDay(day)) return;
  agendaSelected = day;
  renderAgenda();
}

function showToday() {
  setAgendaDay(todayForAgenda());
}

function shiftAgendaDay(date, days) {
  return makeAgendaDay(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days);
}

function shiftAgendaMonth(date, months) {
  const target = makeAgendaDay(date.getUTCFullYear(), date.getUTCMonth() + months, 1);
  const end = makeAgendaDay(target.getUTCFullYear(), target.getUTCMonth() + 1, 0);
  target.setUTCDate(Math.min(date.getUTCDate(), end.getUTCDate()));
  return target;
}

document.querySelector('#previous-day').addEventListener('click', () => setAgendaDay(shiftAgendaDay(agendaSelected, -1)));
document.querySelector('#next-day').addEventListener('click', () => setAgendaDay(shiftAgendaDay(agendaSelected, 1)));
document.querySelector('#agenda-today').addEventListener('click', showToday);

const calendarDialog = document.querySelector('#agenda-calendar');
const calendarMonth = document.querySelector('#calendar-month');
const calendarDays = document.querySelector('#calendar-days');
const calendarPrev = document.querySelector('#calendar-prev');
const calendarNext = document.querySelector('#calendar-next');
const monthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const fullDayFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeZone: 'UTC' });
let calendarCursor;

function renderCalendar(focusDay = false) {
  const { year, month } = { year: calendarCursor.getUTCFullYear(), month: calendarCursor.getUTCMonth() };
  const first = makeAgendaDay(year, month, 1);
  const title = monthFormat.format(first);
  if (calendarMonth.textContent !== title) calendarMonth.textContent = title;
  const selected = agendaDayIso(agendaSelected);
  const today = agendaDayIso(todayForAgenda());
  const active = agendaDayIso(calendarCursor);
  calendarPrev.disabled = !validAgendaDay(shiftAgendaMonth(calendarCursor, -1));
  calendarNext.disabled = !validAgendaDay(shiftAgendaMonth(calendarCursor, 1));
  calendarDays.replaceChildren();
  let focusTarget;
  for (let week = 0; week < 6; week++) {
    const row = document.createElement('div');
    row.className = 'calendar-row';
    row.setAttribute('role', 'row');
    for (let dow = 0; dow < 7; dow++) {
      const cell = document.createElement('div');
      cell.setAttribute('role', 'gridcell');
      row.append(cell);
      const date = shiftAgendaDay(first, week * 7 + dow - first.getUTCDay());
      if (!validAgendaDay(date)) continue;
      const iso = agendaDayIso(date);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = date.getUTCMonth() === month ? 'calendar-day' : 'calendar-day outside';
      button.dataset.date = iso;
      button.tabIndex = iso === active ? 0 : -1;
      button.textContent = date.getUTCDate();
      button.setAttribute('aria-label', fullDayFormat.format(date));
      cell.setAttribute('aria-selected', String(iso === selected));
      if (iso === today) button.setAttribute('aria-current', 'date');
      if (iso === active) focusTarget = button;
      cell.append(button);
    }
    calendarDays.append(row);
  }
  if (focusDay) focusTarget?.focus();
}

function selectCalendarDay(day) {
  setAgendaDay(day);
  calendarDialog.close();
}

agendaDateOpen.addEventListener('click', () => {
  calendarCursor = agendaSelected;
  renderCalendar();
  calendarDialog.showModal();
  calendarDays.querySelector('.calendar-day[tabindex="0"]')?.focus();
});
calendarDialog.addEventListener('close', () => agendaDateOpen.focus());
calendarDialog.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  calendarDialog.close();
});
calendarDialog.addEventListener('click', (event) => {
  if (event.target !== calendarDialog) return;
  const box = calendarDialog.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) calendarDialog.close();
});
calendarDays.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-date]');
  if (button) selectCalendarDay(new Date(button.dataset.date + 'T00:00:00Z'));
});
calendarDays.addEventListener('keydown', (event) => {
  const button = event.target.closest('button[data-date]');
  if (!button || event.altKey || event.ctrlKey || event.metaKey) return;
  const day = new Date(button.dataset.date + 'T00:00:00Z');
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    selectCalendarDay(day);
    return;
  }
  let next;
  switch (event.key) {
    case 'ArrowLeft': next = shiftAgendaDay(day, -1); break;
    case 'ArrowRight': next = shiftAgendaDay(day, 1); break;
    case 'ArrowUp': next = shiftAgendaDay(day, -7); break;
    case 'ArrowDown': next = shiftAgendaDay(day, 7); break;
    case 'Home': next = shiftAgendaDay(day, -day.getUTCDay()); break;
    case 'End': next = shiftAgendaDay(day, 6 - day.getUTCDay()); break;
    case 'PageUp': next = shiftAgendaMonth(day, event.shiftKey ? -12 : -1); break;
    case 'PageDown': next = shiftAgendaMonth(day, event.shiftKey ? 12 : 1); break;
    default: return;
  }
  event.preventDefault();
  if (!validAgendaDay(next)) return;
  calendarCursor = next;
  renderCalendar(true);
});
for (const [button, delta] of [[calendarPrev, -1], [calendarNext, 1]]) {
  button.addEventListener('click', () => {
    const next = shiftAgendaMonth(calendarCursor, delta);
    if (!validAgendaDay(next)) return;
    calendarCursor = next;
    renderCalendar();
    if (button.disabled) calendarDays.querySelector('.calendar-day[tabindex="0"]')?.focus();
  });
}
document.querySelector('#calendar-today').addEventListener('click', () => selectCalendarDay(todayForAgenda()));
showToday();

const emailDialog = document.querySelector('#email-dialog');
const emailButtons = [...document.querySelectorAll('[data-email]')];
const inboxCount = document.querySelector('#inbox-count');
const emailBodies = [
  'A equipe reuniu os pontos para revisar na proposta. Confira as prioridades antes da próxima reunião.',
  'Os materiais para a próxima sessão de estudos estão organizados. Comece pela leitura e anote as dúvidas para conversar com o grupo.',
];

if (hasLocalAgenda && inboxCount) initMailPanel();
else for (const button of emailButtons) {
  button.addEventListener('click', () => {
    emailDialog.querySelector('#email-subject').textContent = button.querySelector('strong').textContent;
    emailDialog.querySelector('#email-sender').textContent = button.querySelector('small').textContent;
    emailDialog.querySelector('#email-body').textContent = emailBodies[button.dataset.email];
    emailDialog.showModal();
    button.classList.add('read');
    const unread = emailButtons.filter((entry) => !entry.classList.contains('read')).length;
    inboxCount.textContent = unread === 1 ? '1 não lido' : `${unread} não lidos`;
  });
}

function initMailPanel() {
  const panel = inboxCount.closest('.inbox');
  const list = panel.querySelector('.module-list');
  const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const number = new Intl.NumberFormat('pt-BR');
  const services = [
    { id: 'gmail', label: 'Gmail', path: '/api/gmail/inbox?view=unread', headers: { 'X-Iris-Gmail': 'inbox' } },
    { id: 'outlook', label: 'Outlook', path: '/api/outlook/inbox?view=unread', headers: { 'X-Iris-Mail': 'outlook' } },
  ];
  function node(tag, css, text) {
    const item = document.createElement(tag);
    if (css) item.className = css;
    if (text !== undefined) item.textContent = text;
    return item;
  }
  function mailFetch(path, headers, signal) {
    return fetch(path, { headers, mode: 'same-origin', cache: 'no-store', signal });
  }
  const cards = node('div', 'iris-mail-cards');
  const refresh = node('button', 'text-button iris-mail-refresh', 'Atualizar');
  refresh.type = 'button';
  refresh.setAttribute('aria-label', 'Atualizar totais de e-mails não lidos de hoje');
  list.replaceWith(cards);
  inboxCount.replaceWith(refresh);
  panel.querySelector('.module-heading').after(node('p', 'iris-mail-range', 'Não lidos de hoje'));
  const notificationTools = node('div', 'iris-mail-notification-tools');
  const notifyToggle = node('button', 'text-button iris-mail-notify', 'Ativar avisos');
  notifyToggle.type = 'button';
  notifyToggle.setAttribute('role', 'switch');
  notifyToggle.setAttribute('aria-label', 'Avisos de novos e-mails');
  notifyToggle.setAttribute('aria-checked', 'false');
  const noticeStatus = node('p', 'iris-mail-notification-status');
  noticeStatus.setAttribute('role', 'status');
  notificationTools.append(notifyToggle, noticeStatus);
  cards.after(notificationTools);

  const dialog = node('dialog', 'iris-mail-dialog');
  dialog.id = 'iris-unread-dialog';
  dialog.setAttribute('aria-labelledby', 'iris-unread-title');
  const content = node('div', 'iris-mail-dialog-layout');
  const heading = node('header', 'iris-mail-dialog-header');
  const title = node('h2');
  title.id = 'iris-unread-title';
  const close = node('button', 'text-button iris-mail-close', '×');
  close.setAttribute('aria-label', 'Fechar');
  close.title = 'Fechar';
  close.type = 'button';
  close.autofocus = true;
  close.addEventListener('click', () => dialog.close());
  heading.append(title, close);
  const status = node('p', 'iris-mail-dialog-status');
  status.setAttribute('role', 'status');
  const messages = node('ul', 'module-list iris-mail-dialog-list');
  messages.tabIndex = 0;
  messages.setAttribute('aria-label', 'Mensagens não lidas de hoje');
  const more = node('button', 'text-button iris-mail-more', 'Carregar mais');
  more.type = 'button';
  more.hidden = true;
  content.append(heading, node('p', 'iris-mail-range iris-mail-dialog-range', 'Não lidos de hoje'), status, messages, more);
  dialog.append(content);
  document.body.append(dialog);

  const accountState = new Map();
  const countLabels = new Map();
  const placeholders = {
    not_connected: 'Não conectado',
    reconnect: 'Autorize novamente',
    unavailable: 'Indisponível',
    stale: 'Reinicie a Íris',
  };
  let summaryRequest, mailbox, opener;
  function validatedAddress(value) {
    return typeof value === 'string' && value.length <= 254 &&
      /^[^\s\p{Cc}\p{Cf}<>@]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/iu.test(value) ? value : undefined;
  }
  function setState(id, value) {
    const validCount = Number.isSafeInteger(value?.unreadCount) && value.unreadCount >= 0;
    const state = value?.state === 'ready' && validCount ? value :
      { state: Object.hasOwn(placeholders, value?.state) ? value.state : 'unavailable' };
    const address = validatedAddress(value?.address);
    accountState.set(id, { ...state, address });
    if (mailbox?.service.id === id && dialog.open) title.textContent = address ?? mailbox.service.label;
    countLabels.get(id).textContent = state.state === 'ready'
      ? number.format(state.unreadCount) + (state.unreadCount === 1 ? ' não lido' : ' não lidos')
      : placeholders[state.state];
  }
  async function updateCounts() {
    summaryRequest?.abort();
    const request = new AbortController();
    summaryRequest = request;
    refresh.setAttribute('aria-busy', 'true');
    try {
      const response = await mailFetch('/api/mail/summary', { 'X-Iris-Mail': 'summary' }, request.signal);
      if (request !== summaryRequest) return;
      if (response.status === 404) {
        for (const { id } of services) setState(id, { state: 'stale' });
        return;
      }
      const body = await response.json();
      if (request !== summaryRequest) return;
      if (!response.ok || body.state !== 'ready' || !body.accounts) throw new Error();
      for (const { id } of services) setState(id, body.accounts[id]);
    } catch {
      if (request === summaryRequest && !request.signal.aborted)
        for (const { id } of services) setState(id, { state: 'unavailable' });
    } finally {
      if (request === summaryRequest) refresh.removeAttribute('aria-busy');
    }
  }
  function messageRow(message) {
    const row = node('li', 'iris-mail-message');
    const subject = node('strong', '', typeof message?.subject === 'string' ? message.subject : 'Sem assunto');
    const from = node('small', '', typeof message?.from === 'string' ? message.from : 'Remetente desconhecido');
    const time = node('time');
    const received = new Date(typeof message?.receivedAt === 'string' ? message.receivedAt : NaN);
    if (Number.isFinite(received.getTime())) {
      time.dateTime = received.toISOString();
      time.textContent = date.format(received);
    } else time.textContent = 'Data indisponível';
    row.append(subject, from, time);
    return row;
  }
  function setLoadControls(current) {
    more.hidden = !current?.next;
    if (current?.loading) more.setAttribute('aria-disabled', 'true');
    else more.removeAttribute('aria-disabled');
  }
  async function loadPage(current) {
    if (mailbox !== current || current.loading || !dialog.open || (current.loaded && !current.next)) return;
    const { service, controller } = current;
    const token = current.next;
    current.loading = true;
    setLoadControls(current);
    status.textContent = current.loaded ? 'Carregando mais e-mails…' : 'Consultando a caixa de entrada…';
    let succeeded = false;
    try {
      const path = service.path + (token ? '&pageToken=' + encodeURIComponent(token) : '');
      const response = await mailFetch(path, service.headers, controller.signal);
      if (mailbox !== current || !dialog.open) return;
      if (response.status === 404 && accountState.get(service.id)?.state === 'stale') {
        status.textContent = 'Reinicie a Íris no PowerShell para aplicar a atualização.';
        return;
      }
      const body = await response.json();
      if (mailbox !== current || !dialog.open) return;
      if (body.state === 'reconnect' || body.state === 'not_connected') {
        status.textContent = 'Conecte ou autorize o ' + service.label + ' na Íris para ver os não lidos.';
        return;
      }
      if (!response.ok || body.state !== 'ready' || !Array.isArray(body.messages)) throw new Error();
      const next = body.nextPageToken;
      if (next != null && (typeof next !== 'string' || !next || next.length > 4096 ||
          next === token || current.seen.has(next))) throw new Error();
      if (token) current.seen.add(token);
      current.next = next || undefined;
      current.loaded = true;
      current.retry = false;
      messages.append(...body.messages.map(messageRow));
      status.textContent = messages.children.length
        ? (current.next ? number.format(messages.children.length) + ' carregados.' : '')
        : (current.next ? 'Carregue mais para continuar.' : 'Nenhum e-mail não lido de hoje na caixa de entrada.');
      succeeded = true;
    } catch {
      if (mailbox === current && dialog.open && !controller.signal.aborted) {
        current.retry = true;
        status.textContent = current.loaded ? 'Não foi possível carregar mais. Tente novamente.' :
          'Não foi possível consultar o ' + service.label + ' agora.';
      }
    } finally {
      if (mailbox === current && dialog.open) {
        current.loading = false;
        if (!current.next && document.activeElement === more) (messages.children.length ? messages : close).focus();
        setLoadControls(current);
        if (succeeded && current.next) requestAnimationFrame(() => maybeLoadMore(current));
      }
    }
  }
  function maybeLoadMore(current) {
    if (!current?.next || current.retry || !dialog.open || mailbox !== current) return;
    if (messages.scrollHeight - messages.clientHeight - messages.scrollTop <= 48) void loadPage(current);
  }
  function openAccount(service, trigger) {
    mailbox?.controller.abort();
    const current = { service, controller: new AbortController(), seen: new Set() };
    mailbox = current;
    opener = trigger;
    title.textContent = accountState.get(service.id)?.address ?? service.label;
    status.textContent = '';
    messages.replaceChildren();
    messages.scrollTop = 0;
    setLoadControls(current);
    if (!dialog.open) dialog.showModal();
    close.focus();
    void loadPage(current);
    return true;
  }
  messages.addEventListener('scroll', () => maybeLoadMore(mailbox), { passive: true });
  more.addEventListener('click', () => { if (mailbox?.next) void loadPage(mailbox); });
  const accountCards = new Map();
  window.irisOpenMailbox = (key) => {
    const service = services.find(account => account.id === key);
    if (!service) return false;
    const trigger = document.activeElement instanceof HTMLElement && !dialog.contains(document.activeElement)
      ? document.activeElement : accountCards.get(key);
    return openAccount(service, trigger);
  };
  for (const service of services) {
    const card = node('button', 'iris-mail-card');
    card.type = 'button';
    card.setAttribute('aria-haspopup', 'dialog');
    card.setAttribute('aria-controls', dialog.id);
    const name = node('strong', '', service.label);
    const count = node('span', 'iris-mail-count', 'Consultando…');
    count.setAttribute('aria-live', 'polite');
    countLabels.set(service.id, count);
    card.append(name, count);
    cards.append(card);
    accountCards.set(service.id, card);
    card.addEventListener('click', () => openAccount(service, card));
  }
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    mailbox?.controller.abort();
    mailbox = undefined;
    messages.replaceChildren();
    status.textContent = '';
    setLoadControls();
    opener?.focus();
    opener = undefined;
  });
  let arrivalWatch;
  function setNoticeEnabled(enabled) {
    notifyToggle.setAttribute('aria-checked', String(enabled));
    notifyToggle.textContent = enabled ? 'Pausar avisos' : 'Ativar avisos';
  }
  function stopNotices(label) {
    if (arrivalWatch) {
      clearTimeout(arrivalWatch.timer);
      arrivalWatch.controller?.abort();
      arrivalWatch = undefined;
    }
    setNoticeEnabled(false);
    noticeStatus.textContent = label;
  }
  function newArrivals(state, service, day, result) {
    if (result?.state !== 'ready' || !Array.isArray(result.ids) ||
        result.ids.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id))) return 0;
    const ids = new Set(result.ids);
    const prior = state.seen.get(service.id);
    if (prior && day < prior.day) return 0;
    const seen = prior?.day === day ? prior.ids : new Set();
    let added = 0;
    for (const id of ids) {
      if (!seen.has(id) && prior) added++;
      seen.add(id);
    }
    state.seen.set(service.id, { day, ids: seen });
    return added;
  }
  async function pollArrivals(state) {
    if (arrivalWatch !== state || state.controller) return;
    const request = new AbortController();
    state.controller = request;
    try {
      const response = await mailFetch('/api/mail/arrivals', { 'X-Iris-Mail': 'arrivals' }, request.signal);
      const data = await response.json();
      if (arrivalWatch !== state) return;
      if (!response.ok || data.state !== 'ready' || typeof data.day !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}$/.test(data.day) || !data.accounts) {
        noticeStatus.textContent = response.status === 404 ? 'Reinicie a Íris para usar avisos.' : 'Avisos temporariamente indisponíveis.';
        return;
      }
      if (typeof data.generation === 'string') {
        if (state.generation !== undefined && state.generation !== data.generation) {
          state.seen.clear();
          state.hasNotice = false;
        }
        state.generation = data.generation;
      }
      const labels = services.flatMap(service => {
        const count = newArrivals(state, service, data.day, data.accounts[service.id]);
        return count ? [service.label + ': ' + number.format(count) + (count === 1 ? ' novo e-mail' : ' novos e-mails')] : [];
      });
      if (labels.length) {
        const text = labels.join(' · ');
        noticeStatus.textContent = text;
        if (window.Notification?.permission === 'granted') {
          try { new window.Notification('Novos e-mails na Íris', { body: text }); } catch {}
        }
        void updateCounts();
      } else if (state.seen.size && !state.hasNotice) {
        noticeStatus.textContent = window.Notification?.permission === 'granted' ? 'Avisos ativos enquanto a Íris estiver aberta.' : 'Avisos ativos no painel da Íris.';
      } else if (!state.seen.size) {
        noticeStatus.textContent = 'Aguardando a conexão de uma conta de e-mail.';
      }
      if (labels.length) state.hasNotice = true;
    } catch {
      if (arrivalWatch === state && !request.signal.aborted) noticeStatus.textContent = 'Avisos temporariamente indisponíveis.';
    } finally {
      if (arrivalWatch === state) {
        state.controller = undefined;
        state.timer = setTimeout(() => void pollArrivals(state), 60000);
      }
    }
  }
  notifyToggle.addEventListener('click', () => {
    if (arrivalWatch) {
      stopNotices('Avisos pausados.');
      return;
    }
    const state = { seen: new Map() };
    arrivalWatch = state;
    setNoticeEnabled(true);
    noticeStatus.textContent = 'Preparando avisos…';
    if (window.Notification?.permission === 'default') {
      try { void window.Notification.requestPermission().catch(() => {}); } catch {}
    }
    void pollArrivals(state);
  });
  window.addEventListener('pagehide', () => stopNotices(''), { capture: true });
  refresh.addEventListener('click', () => void updateCounts());
  void updateCounts();
}

const canvas = document.querySelector('#core');
const context = canvas.getContext('2d');
const motionButton = document.querySelector('#core-motion');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const fullTurn = 2 * Math.PI;
const goldenAngle = Math.PI * (3 - Math.sqrt(5));
const pointCount = 900;
const particleColors = Array.from({ length: 16 }, (_, index) => `rgba(255, 177, 109, ${.15 + index * .052})`);
const particles = Array.from({ length: pointCount }, (_, index) => {
  const y = 1 - 2 * (index + .5) / pointCount;
  const radius = Math.sqrt(1 - y * y);
  const angle = index * goldenAngle;
  return [Math.cos(angle) * radius, y, Math.sin(angle) * radius];
});

const mutedParticleColors = Array.from({ length: 16 }, (_, index) => 'rgba(197, 176, 164, ' + (.13 + index * .034) + ')');
let animationTime = 0;
let frameId = 0;
let lastFrame = 0;
let visualStateSince = 0;
let lastWordAt = -Infinity;

function arc(radius, start, end, color, width = 1) {
  context.beginPath();
  context.arc(0, 0, radius, start, end);
  context.strokeStyle = color;
  context.lineWidth = width;
  context.stroke();
}

function dot(angle, radius, size, color) {
  context.beginPath();
  context.arc(Math.cos(angle) * radius, Math.sin(angle) * radius, size, 0, fullTurn);
  context.fillStyle = color;
  context.fill();
}

function drawRing(muted) {
  const field = context.createRadialGradient(0, 0, 6, 0, 0, 222);
  field.addColorStop(0, muted ? '#7f625d21' : '#ff69293b');
  field.addColorStop(.58, muted ? '#7f625d0a' : '#e8562012');
  field.addColorStop(.84, muted ? '#80747517' : '#e856202a');
  field.addColorStop(1, '#e8562000');
  context.fillStyle = field;
  context.fillRect(-245, -245, 490, 490);

  arc(219, 0, fullTurn, muted ? '#93807b42' : '#ff7d3544', 1);
  arc(180, 0, fullTurn, muted ? '#93807b46' : '#ff7d353a', 1);

  for (let index = 0; index < 4; index += 1) {
    const angle = -Math.PI / 2 + index * Math.PI / 2;
    if (muted) {
      // Wider gaps and thin, still segments make this more than a color change.
      arc(196, angle - .27, angle + .27, '#b09e976a', 8);
      arc(203, angle - .26, angle + .26, '#b8a8a278', 1.5);
      arc(214, angle - .44, angle + .44, '#a18b8350', 1.5);
      continue;
    }
    arc(196, angle - .44, angle + .44, '#ff691f39', 37);
    arc(196, angle - .43, angle + .43, '#ff7f36', 19);
    arc(203, angle - .43, angle + .43, '#ffc193', 2.5);
    arc(187, angle - .43, angle + .43, '#ffbd827f', 1.4);
    arc(214, angle - .57, angle + .56, '#ffaf75d4', 2);
    arc(225, angle - .58, angle + .7, '#ff803e9e', 1.5);
    arc(196, angle + .53, angle + .97, '#ff925a94', 2.4);
  }

  for (let index = 0; index < 44; index += 1) {
    const marker = index % 11 === 0;
    if (muted && !marker && index % 2 !== 0) continue;
    dot(index * fullTurn / 44, 164, marker ? 3.6 : 1.65,
      muted ? (marker ? '#baaaa4b8' : '#a288806d') : (marker ? '#ffc095' : '#ff95569e'));
  }
}

function drawSphere(angle, muted) {
  const sine = Math.sin(angle);
  const cosine = Math.cos(angle);
  const radius = 128;
  const colors = muted ? mutedParticleColors : particleColors;
  for (const [x, y, z] of particles) {
    const rotatedX = x * cosine - z * sine;
    const rotatedZ = x * sine + z * cosine;
    const tiltedY = y * .92 - rotatedZ * .392;
    const depth = y * .392 + rotatedZ * .92;
    const size = 1.15 + (depth + 1) * .66;
    context.fillStyle = colors[Math.round((depth + 1) * 7.5)];
    context.fillRect(rotatedX * radius - size / 2, tiltedY * radius - size / 2, size, size);
  }
}

function drawThinkingOrbit(elapsed, moving) {
  const angle = -Math.PI * .35 + (moving ? elapsed / 3500 * fullTurn : 0);
  const strength = moving ? .68 + .24 * (1 + Math.sin(elapsed * .0034)) / 2 : .85;
  context.save();
  context.lineCap = 'round';
  arc(234, 0, fullTurn, '#ffd0a64d', 1);
  for (const offset of [0, Math.PI]) {
    const tip = angle + offset;
    arc(234, tip - 1.06, tip, 'rgba(255, 137, 71, ' + (strength * .23) + ')', 8);
    arc(234, tip - .92, tip, 'rgba(255, 207, 160, ' + strength + ')', 2.2);
    arc(234, tip - .25, tip, '#ffe2bd', 3.4);
    dot(tip, 234, 3.2, '#fff0d5');
  }
  context.restore();
}

function drawSpeakingRings(elapsed, moving) {
  const voiceImpulse = moving ? Math.max(0, 1 - (animationTime - lastWordAt) / 360) : 0;
  // Corrections from local speech word boundaries supplement a slow fallback rhythm.
  const breath = moving ? Math.sin(elapsed / 910 * Math.PI) ** 2 : .55;
  const emphasis = Math.min(1, .2 + .5 * breath + .6 * voiceImpulse);
  const sweep = moving ? (elapsed % 1080) / 1080 : .63;
  context.save();
  context.lineCap = 'round';
  arc(138 + sweep * 9, 0, fullTurn, 'rgba(255, 158, 105, ' + (.3 + emphasis * .42) + ')', 3);
  arc(154 + sweep * 5, 0, fullTurn, 'rgba(255, 217, 173, ' + (.49 + emphasis * .35) + ')', 1.8);
  arc(232, 0, fullTurn, 'rgba(255, 155, 100, ' + (.18 + emphasis * .23) + ')', 1);
  for (let index = 0; index < 8; index += 1) {
    const angle = index * fullTurn / 8 - Math.PI / 8;
    const width = .08 + emphasis * .11;
    arc(232, angle - width, angle + width, 'rgba(255, 172, 124, ' + (.47 + emphasis * .44) + ')', 2.1 + emphasis * 1.7);
  }
  context.restore();
}

function renderCore() {
  const size = Math.round(canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 2));
  if (!size) return;
  if (canvas.width !== size || canvas.height !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  const state = coreVisual.dataset.state;
  const muted = state === 'unavailable';
  const moving = frameId !== 0 && !muted;
  const elapsed = Math.max(0, animationTime - visualStateSince);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, size, size);
  context.setTransform(size / 500, 0, 0, size / 500, size / 2, size / 2);
  drawRing(muted);
  drawSphere(muted ? .62 : (.62 + animationTime * .00044) % fullTurn, muted);
  if (state === 'thinking') drawThinkingOrbit(elapsed, moving);
  if (state === 'speaking') drawSpeakingRings(elapsed, moving);
}

function animateScene(now) {
  if (now - lastFrame >= 30) {
    animationTime += Math.min(now - lastFrame, 60);
    lastFrame = now;
    if (coreVisual.classList.contains('is-avatar-visible')) avatarFace.draw(now);
    else if (coreVisual.dataset.state !== 'unavailable') renderCore();
    renderBackdrop(animationTime);
  }
  frameId = window.requestAnimationFrame(animateScene);
}

function setSceneMotion(running) {
  window.cancelAnimationFrame(frameId);
  frameId = 0;
  motionButton.textContent = running ? 'Ⅱ' : '▶';
  motionButton.title = running ? 'Pausar animações' : 'Retomar animações';
  motionButton.setAttribute('aria-label', motionButton.title);
  coreVisual.parentElement.classList.toggle('motion-enabled', running);
  if (!running) avatarFace.reset();
  if (running) {
    lastFrame = performance.now();
    frameId = window.requestAnimationFrame(animateScene);
  }
  renderCore();
}

if (context) {
  refreshCoreFrame = () => {
    visualStateSince = animationTime;
    lastWordAt = coreVisual.dataset.state === 'speaking' ? animationTime : -Infinity;
    renderCore();
  };
  noteCoreSpeechWord = () => { lastWordAt = animationTime; };
  window.addEventListener('resize', renderCore);
  motionButton.hidden = false;
  motionButton.addEventListener('click', () => setSceneMotion(!frameId));
  reducedMotion.addEventListener('change', () => setSceneMotion(!reducedMotion.matches));
  setSceneMotion(!reducedMotion.matches);
}
