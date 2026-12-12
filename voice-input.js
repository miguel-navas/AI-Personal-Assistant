'use strict';

window.irisSetupMicrophone = function ({
  button, wakeButton, indicator, enabled, blocked, wakeBlocked = blocked, onStart, onText, onStatus, now = Date.now,
}) {
  if (enabled && window.irisNativeVoice) {
    button.hidden = false;
    let listening = false;
    if (wakeButton) wakeButton.hidden = true;
    function refresh() {
      button.disabled = !listening && blocked();
      button.textContent = listening ? 'Cancelar escuta' : 'Falar';
      button.setAttribute('aria-pressed', String(listening));
    }
    function cancel() {
      if (!listening) return;
      window.dispatchEvent(new Event('iris-native-voice-cancel'));
      listening = false;
      refresh();
    }
    window.addEventListener('iris-native-voice', ({ detail }) => {
      if (!detail || (detail.state === 'result' && !listening)) return;
      listening = detail.state === 'listening' || detail.state === 'preparing';
      refresh();
      if (detail.state === 'listening') onStart();
      else if (detail.state === 'result' && typeof detail.text === 'string' && detail.text.trim()) onText(detail.text);
      else if (detail.text) onStatus(detail.text);
    });
    window.addEventListener('pagehide', cancel);
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') cancel(); });
    refresh();
    return { refresh, pause: cancel, cancel, noteInteraction() {}, armed: () => false, listening: () => listening };
  }

  const engine = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  const options = { langs: ['pt-BR'], processLocally: true };
  const supported = enabled && window.isSecureContext && typeof engine?.available === 'function' &&
    'processLocally' in engine.prototype;
  const name = /^(?:(?:oi|olá|ola|ei)[,\s]+)?[íi]ris(?=$|[\s,.!?;:—-])[\s,.!?;:—-]*/iu;
  const windowMs = 30_000;
  let availability, session, limit, restart;
  let preparing = false;
  let captureStatus = '';
  let phraseHints = true;
  let armed = false;
  let until = 0;
  let extendAfterReply = false;

  function refresh() {
    button.disabled = armed || preparing || (!session && blocked());
    button.textContent = !armed && session ? 'Cancelar escuta' : availability === 'downloadable' ? 'Preparar voz' : 'Falar';
    button.setAttribute('aria-pressed', String(!armed && Boolean(session)));
    if (wakeButton) {
      wakeButton.disabled = !armed && (preparing || Boolean(session));
      wakeButton.textContent = armed ? 'Pausar escuta' : 'Chamar por voz';
      wakeButton.setAttribute('aria-pressed', String(armed));
    }
    if (indicator) {
      indicator.hidden = !armed;
      const value = !session ? 'Escuta em espera' : captureStatus || (until > now() ? 'Conversa por voz ativa' : 'Ouvindo: diga “Íris”');
      if (indicator.textContent !== value) indicator.textContent = value;
    }
  }

  function close(release = true) {
    const previous = session;
    session = undefined;
    captureStatus = '';
    window.clearTimeout(limit);
    if (previous && release) { try { previous.abort(); } catch {} }
    refresh();
  }

  function pause(reason) {
    armed = false;
    until = 0;
    extendAfterReply = false;
    window.clearTimeout(restart);
    close();
    if (reason) onStatus(reason);
  }

  function schedule() {
    window.clearTimeout(restart);
    if (!armed) return;
    restart = window.setTimeout(() => {
      if (!armed || document.hidden) return pause();
      if (wakeBlocked()) return schedule();
      if (extendAfterReply) {
        extendAfterReply = false;
        until = now() + windowMs;
      }
      start(true);
    }, 300);
  }

  function start(auto) {
    if (session || document.hidden) return;
    const recognizer = new engine();
    recognizer.lang = 'pt-BR';
    recognizer.processLocally = true;
    if (recognizer.processLocally !== true) return pause('Não consegui garantir o reconhecimento local.');
    recognizer.continuous = auto;
    recognizer.interimResults = false;
    if (auto && until <= now()) {
      recognizer.maxAlternatives = 3;
      if (phraseHints && 'phrases' in recognizer && typeof window.SpeechRecognitionPhrase === 'function') {
        try { recognizer.phrases = [new window.SpeechRecognitionPhrase('Íris', 4)]; } catch {}
      }
    }
    recognizer.onaudiostart = () => {
      if (auto && recognizer === session) { captureStatus = ''; refresh(); }
    };
    recognizer.onspeechstart = () => {
      if (auto && recognizer === session) { captureStatus = 'Ouvindo sua fala…'; refresh(); }
    };
    recognizer.onresult = event => {
      if (recognizer !== session) return;
      const result = event.results[event.resultIndex];
      if (!result?.isFinal) return;
      let value = result[0]?.transcript?.normalize('NFC').trim();
      if (!auto) {
        close();
        return value ? onText(value) : onStatus('Não entendi. Tente de novo.');
      }
      if (value && !wakeBlocked()) {
        let call = name.exec(value);
        if (!call && until <= now()) {
          for (let i = 1; i < Math.min(result.length ?? 0, 3); i++) {
            const alternate = result[i]?.transcript?.normalize('NFC').trim();
            if (alternate && name.test(alternate)) { value = alternate; call = name.exec(value); break; }
          }
        }
        if (!call && until <= now()) {
          captureStatus = 'Ouvi uma fala, mas não reconheci “Íris”.';
          refresh();
          return;
        }
        close();
        if (call || until > now()) {
          until = now() + windowMs;
          const question = call ? value.slice(call[0].length).trim() : value;
          if (question) {
            extendAfterReply = true;
            onText(question);
          } else onStatus('Pode falar.');
        }
      } else close();
      schedule();
    };
    recognizer.onerror = ({ error }) => {
      if (recognizer !== session) return;
      if (error === 'language-not-supported') void check();
      if (auto && error === 'phrases-not-supported' && phraseHints) {
        phraseHints = false;
        close(); schedule();
      } else if (auto && error === 'no-speech') {
        close(); schedule();
      } else {
        pause(({
          'not-allowed':'O microfone não foi autorizado no navegador.',
          'service-not-allowed':'O navegador bloqueou o reconhecimento local.',
          'audio-capture':'Não encontrei um microfone disponível.',
          'no-speech':'Não ouvi nenhuma fala. Tente de novo.',
          'language-not-supported':'O português local não está pronto.',
        })[error] ?? 'Não consegui reconhecer a fala localmente. Você pode digitar.');
      }
    };
    recognizer.onend = () => {
      if (recognizer !== session) return;
      close(false);
      if (auto) schedule();
      else onStatus('Escuta encerrada sem uma frase reconhecida.');
    };
    session = recognizer;
    if (auto) captureStatus = 'Abrindo o microfone…';
    if (!auto) onStart();
    refresh();
    limit = window.setTimeout(() => {
      close();
      if (auto) schedule();
      else onStatus('Tempo de escuta encerrado.');
    }, auto ? (until > now() ? Math.min(30000, until - now()) : 60000) : 15000);
    try { recognizer.start(); } catch { pause('Não consegui abrir o microfone.'); }
  }

  async function check() {
    try { availability = await engine.available(options); }
    catch { availability = 'unavailable'; }
    refresh();
    return availability;
  }

  async function manual() {
    if (armed || preparing || blocked()) return;
    if (session) return pause('Escuta cancelada.');
    if (!supported) return onStatus('Este navegador não oferece reconhecimento local. Use o Chrome atualizado ou digite.');
    if (availability === 'downloadable' && typeof engine.install === 'function') {
      preparing = true;
      refresh();
      onStatus('Baixando o pacote de português. O microfone continua desligado.');
      try { if (await engine.install(options)) availability = 'available'; } catch {}
      preparing = false;
      refresh();
      return onStatus(availability === 'available' ? 'Português pronto. Clique em Falar ou em Chamar por voz.' : 'Não consegui instalar o pacote. Tente novamente.');
    }
    if (availability === 'available') return start(false);
    const value = await check();
    if (value === 'available') return onStatus('Português pronto. Clique em Falar ou em Chamar por voz.');
    if (value === 'downloadable') return onStatus('Clique em Preparar voz para baixar o pacote local de português.');
    onStatus(value === 'downloading' ? 'O pacote de português ainda está sendo baixado.' :
      'O reconhecimento local em português não está disponível. Você pode digitar.');
  }

  button.hidden = !enabled;
  if (wakeButton) wakeButton.hidden = !enabled;
  if (enabled) {
    button.addEventListener('click', manual);
    wakeButton?.addEventListener('click', () => {
      if (armed) return pause('Escuta pausada.');
      if (!supported || availability !== 'available') return onStatus('Prepare o português local no botão Falar ou Preparar voz primeiro.');
      if (session || preparing || document.hidden) return;
      armed = true;
      if (wakeBlocked()) { refresh(); schedule(); }
      else start(true);
    });
    window.addEventListener('pagehide', () => pause());
    document.addEventListener('visibilitychange', () => { if (document.hidden && (armed || session)) pause('Escuta pausada ao sair da aba.'); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && (armed || session)) pause('Escuta pausada.'); });
    if (supported) void check();
  }
  refresh();
  return {
    refresh, pause,
    cancel() { close(); if (armed) schedule(); },
    noteInteraction() { if (armed && until > now()) extendAfterReply = true; },
    armed: () => armed,
    listening: () => Boolean(session),
  };
};
