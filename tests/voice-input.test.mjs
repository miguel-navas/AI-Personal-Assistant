import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createIrisServer } from '../server.mjs';

const code = await readFile(new URL('../voice-input.js', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
async function harness({ state = 'available', enabled = true, supported = true } = {}) {
  const calls = { starts: [], texts: [], statuses: [], installs: 0, aborts: 0 };
  const makeButton = () => ({ setAttribute(key,value) { this[key]=value; }, addEventListener(_, cb) { this.click=cb; } });
  const button = makeButton(), wakeButton = makeButton(), indicator = {};
  const timers = new Map();
  let clock = 0, timerId = 0, busy = false;
  function advance(ms) {
    const end = clock + ms;
    for (;;) {
      const item = [...timers].filter(([, t]) => t.at <= end).sort((a,b) => a[1].at-b[1].at)[0];
      if (!item) break;
      clock = item[1].at;
      timers.delete(item[0]);
      item[1].run();
    }
    clock = end;
  }
  const documentEvents = {};
  const document = { hidden:false, addEventListener(k, f) { documentEvents[k]=f; } };
  class Engine {
    constructor() { this.processLocally = false; }
    static async available(options) {
      assert.equal(options.langs[0], 'pt-BR'); assert.equal(options.processLocally, true);
      return state;
    }
    static async install() { calls.installs++; state='available'; return true; }
    start() { calls.starts.push(this); this.onaudiostart?.(); }
    abort() { calls.aborts++; }
  }
  if (supported) Engine.prototype.processLocally = false;
  const window = { isSecureContext:true, SpeechRecognition:Engine,
    setTimeout(run, ms) { timers.set(++timerId,{at:clock+ms,run}); return timerId; },
    clearTimeout(id) { timers.delete(id); }, addEventListener(){} };
  runInNewContext(code,{window,document});
  const controls = window.irisSetupMicrophone({
    button, wakeButton, indicator, enabled, blocked:() => false, wakeBlocked:() => busy, now:() => clock, onStart(){},
    onText:value => calls.texts.push(value), onStatus:value => calls.statuses.push(value),
  });
  await flush();
  return { calls, button, wakeButton, indicator, controls, document, documentEvents, advance, setBusy:value => { busy=value; } };
}

test('microphone starts only after a click and recognizes one local pt-BR turn', async () => {
  const {calls,button,controls} = await harness();
  assert.equal(calls.starts.length,0);
  await button.click();
  assert.equal(controls.listening(),true);
  assert.equal(button['aria-pressed'],'true');
  const [session] = calls.starts;
  assert.equal(session.lang,'pt-BR');
  assert.equal(session.processLocally,true);
  assert.equal(session.continuous,false);
  const result = {resultIndex:0,results:[{isFinal:true,0:{transcript:'Que horas são?'}}]};
  session.onresult(result);
  session.onresult(result);
  assert.deepEqual(calls.texts,['Que horas são?']);
  assert.equal(calls.aborts,1);
  assert.equal(button['aria-pressed'],'false');
});

test('installing Portuguese does not activate the microphone; hidden tab aborts', async () => {
  const {calls,button,document,documentEvents} = await harness({state:'downloadable'});
  assert.equal(button.textContent,'Preparar voz');
  await button.click();
  assert.equal(calls.installs,1);
  assert.equal(calls.starts.length,0);
  await button.click();
  document.hidden=true;
  documentEvents.visibilitychange();
  assert.equal(calls.aborts,1);
  calls.starts[0].onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:'Ignorar'}}]});
  assert.deepEqual(calls.texts,[]);
});

test('unsupported browsers never fall back to cloud and public page hides the button', async () => {
  const noLocal = await harness({supported:false});
  await noLocal.button.click();
  assert.equal(noLocal.calls.starts.length,0);
  const publicPage = await harness({enabled:false});
  assert.equal(publicPage.button.hidden,true);
  assert.equal(publicPage.button.click,undefined);
});

test('wake mode is opt-in, ignores room speech, and accepts follow-ups for 30 seconds', async () => {
  const h = await harness();
  const {calls,wakeButton,indicator,controls,advance,setBusy} = h;
  const say = (text) => calls.starts.at(-1).onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:text}}]});
  assert.equal(controls.armed(),false);
  assert.equal(calls.starts.length,0);
  wakeButton.click();
  assert.equal(wakeButton['aria-pressed'],'true');
  assert.match(indicator.textContent,/diga “Íris”/);
  say('A flor é uma íris.');
  advance(300);
  assert.match(indicator.textContent,/não reconheci/);
  assert.deepEqual(calls.texts,[]);
  say('Oi, Íris!');
  advance(300);
  assert.equal(indicator.textContent,'Conversa por voz ativa');
  say('Que horas são?');
  const starts = calls.starts.length;
  setBusy(true);
  advance(45_000);
  assert.equal(calls.starts.length,starts);
  setBusy(false);
  advance(300);
  say('E amanhã?');
  assert.deepEqual(calls.texts,['Que horas são?','E amanhã?']);
  advance(31_000);
  assert.match(indicator.textContent,/diga “Íris”/);
  say('Uma conversa sem o chamado');
  advance(300);
  assert.equal(calls.texts.length,2);
  say('Íris, qual é a data?');
  assert.equal(calls.texts.at(-1),'qual é a data?');
});

test('leaving the tab or denying microphone permission pauses activation until another click', async () => {
  const {calls,wakeButton,document,documentEvents,advance,controls} = await harness();
  wakeButton.click();
  calls.starts.at(-1).onerror({error:'not-allowed'});
  assert.equal(controls.armed(),false);
  advance(60_000);
  assert.equal(calls.starts.length,1);
  wakeButton.click();
  document.hidden=true;
  documentEvents.visibilitychange();
  document.hidden=false;
  advance(60_000);
  assert.equal(calls.starts.length,2);
  assert.equal(wakeButton['aria-pressed'],'false');
});

test('server enables the microphone only on the local app document', async t => {
  const app=createIrisServer({ollamaPort:1});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>{app.close();app.closeAllConnections();});
  const base='http://127.0.0.1:'+app.address().port;
  const document=await fetch(base);
  assert.match(document.headers.get('Permissions-Policy'),/microphone=\(self\)/);
  assert.match(document.headers.get('Permissions-Policy'),/on-device-speech-recognition=\(self\)/);
  assert.match(await document.text(),/id="microphone"/);
  const script=await fetch(base+'/voice-input.js');
  assert.equal(script.status,200);
  assert.match(script.headers.get('Permissions-Policy'),/microphone=\(\)/);
});

test('desktop delegates Falar to its local host, hides browser wake, and discards a canceled transcript', () => {
  const window = new EventTarget();
  window.irisNativeVoice = true;
  const document = new EventTarget();
  const button = { hidden: true, setAttribute(key, value) { this[key] = value; } };
  const wakeButton = {};
  const hears = [], texts = [], statuses = [];
  let blocked = false, cancels = 0;
  window.addEventListener('iris-native-voice-cancel', () => cancels++);
  runInNewContext(code, { window, document, Event });
  const input = window.irisSetupMicrophone({ button, wakeButton, enabled: true,
    blocked: () => blocked, onStart: () => hears.push(true),
    onText: value => texts.push(value), onStatus: value => statuses.push(value) });
  const fromHost = (state, text) => window.dispatchEvent(
    new CustomEvent('iris-native-voice', { detail: { state, text } }));
  assert.equal(button.hidden, false);
  assert.equal(wakeButton.hidden, true);
  assert.equal(input.listening(), false);
  fromHost('listening');
  assert.equal(input.listening(), true);
  assert.equal(button.textContent, 'Cancelar escuta');
  input.cancel();
  assert.equal(cancels, 1);
  assert.equal(button.textContent, 'Falar');
  fromHost('result', 'Não enviar este resultado atrasado');
  assert.deepEqual(texts, []);
  fromHost('preparing', 'Preparando');
  fromHost('listening');
  fromHost('result', 'Que horas são?');
  assert.deepEqual(hears, [true, true]);
  assert.deepEqual(statuses, ['Preparando']);
  assert.deepEqual(texts, ['Que horas são?']);
  blocked = true;
  input.refresh();
  assert.equal(button.disabled, true);
});
