import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const begin = source.indexOf('// BEGIN IRIS LOCAL CALENDAR');
const end = source.indexOf('// END IRIS LOCAL CALENDAR');
assert(begin >= 0 && end > begin);
const calendar = vm.runInNewContext(source.slice(begin, end) + '\nirisCalendar');
const at = (iso, words = 'em que estacao estamos') => calendar.seasonReply(words, new Date(iso));

test('December 4 is astronomical spring in the Southern Hemisphere', () => {
  assert.equal(at('2026-12-04T19:37:00Z'), 'Estamos na primavera, pelo calendário astronômico do hemisfério sul.');
  assert.match(at('2026-12-04T19:37:00Z','qual e a estacao do ano atual no brasil'), /na primavera/);
});

test('changes at the published instant, not midnight or the first day of the month', () => {
  assert.match(at('2026-03-20T14:45:59Z'), /no verão/);
  assert.match(at('2026-03-20T14:46:00Z'), /no outono/);
  assert.match(at('2026-06-21T08:24:00Z'), /no inverno/);
  assert.match(at('2026-09-22T23:59:00Z'), /no inverno/);
  assert.match(at('2026-09-23T00:05:00Z'), /na primavera/);
  assert.match(at('2026-12-21T20:49:59Z'), /na primavera/);
  assert.match(at('2026-12-21T20:50:00Z'), /no verão/);
});

test('the northern hemisphere uses the opposite season at the same instant', () => {
  const north = 'em que estacao estamos no hemisferio norte';
  assert.match(at('2026-12-04T19:37:00Z','em que estacao do ano estamos no hemiferio norte'), /no outono/);
  assert.equal(at('2026-12-04T19:37:00Z',north), 'Estamos no outono, pelo calendário astronômico do hemisfério norte.');
  assert.match(at('2026-12-21T20:50:00Z',north), /no inverno/);
  assert.match(at('2026-06-21T08:24:00Z',north), /no verão/);
  assert.match(at('2026-03-20T14:46:00Z',north), /na primavera/);
  assert.match(at('2026-12-04T19:37:00Z','qual a estacao em 04/12/2026 no hemisferio norte'), /é o outono no hemisfério norte/);
});

test('dates supplied by the user are checked without guessing other regions', () => {
  assert.match(at('2026-12-04T19:37:00Z','qual a estacao em 04/12/2026'), /é a primavera/);
  assert.match(at('2026-12-04T19:37:00Z','qual a estacao em 31/11/2026'), /não é válida/);
  assert.match(at('2026-12-04T19:37:00Z','qual a estacao em 01/01/2040'), /2025 a 2035/);
  assert.match(at('2025-01-01T00:00:00Z'), /no verão/);
  assert.equal(at('2026-12-04T19:37:00Z','em que estacao estamos no canada'),null);
});

test('strips paired bold markers and preserves literal signs', () => {
  assert.equal(calendar.plainModelReply('Estamos **na primavera**.'), 'Estamos na primavera.');
  assert.equal(calendar.plainModelReply('Agora é \\*\\*primavera\\*\\*.'), 'Agora é primavera.');
  assert.equal(calendar.plainModelReply('2 * 3 e nome_de_arquivo'), '2 * 3 e nome_de_arquivo');
  assert.equal(calendar.plainModelReply('**Lua**, __oceano__.'), 'Lua, oceano.');
});

test('removes emojis without losing accents, numbers or ordinary symbols', () => {
  assert.equal(calendar.stripEmojis('Oi 😊, Miguel! 🇧🇷 👩🏽‍💻'), 'Oi, Miguel!');
  assert.equal(calendar.plainModelReply('📊 **IPCA:** 0,32% 📈'), 'IPCA: 0,32%');
  assert.equal(calendar.stripEmojis('hoje🙂amanhã'), 'hoje amanhã');
  assert.equal(calendar.stripEmojis('1️⃣, 👍🏽'), ',');
  assert.equal(calendar.stripEmojis('Atenção ⚠: R$ 10 × 2 © 2026'), 'Atenção: R$ 10 × 2 © 2026');
  assert.equal(calendar.stripEmojis('😊🇧🇷'), '');
});


test('recognizes the reported voice transcription without intercepting unrelated questions', () => {
  const time = '2026-12-07T21:20:00Z';
  const transcribed = 'em que estação do ano estãos'.normalize('NFD').replace(/\p{M}/gu,'');
  assert.match(at(time,transcribed), /na primavera/);
  assert.match(at(time,'em que estacao do ano estao no hemisferio norte'), /no outono/);
  assert.equal(at(time,'qual e a historia da banda kiss'),null);
  assert.equal(at(time,'em que estacao de trem estamos'),null);
});
