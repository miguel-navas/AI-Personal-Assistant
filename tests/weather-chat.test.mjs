import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app = readFileSync(new URL('../app.js',import.meta.url),'utf8');
const source = app.slice(app.indexOf('// BEGIN IRIS WEATHER CHAT'),app.indexOf('// END IRIS WEATHER CHAT'));
const load = fetch => vm.runInNewContext(source + '\n({isWeatherQuestion, readWeatherAnswer})', {fetch});
test('weather question selects the local forecast without hijacking other cities, dates or topics', () => {
  const {isWeatherQuestion: matches} = load();
  for (const text of ['Qual o clima','Como tá o tempo hoje em Santo André?', 'Qual a temperatura agora?']) assert.equal(matches(text),true,text);
  for (const text of ['qual o clima em Recife','qual a previsão do tempo para amanhã','o que é clima tropical','clima da banda Kiss']) assert.equal(matches(text),false,text);
});
test('chat reads the panel endpoint, uses speakable units and does not invent a response', async () => {
  const {readWeatherAnswer} = load(async (url, options) => {
    assert.equal(url,'/api/weather/today');
    assert.equal(options.mode,'same-origin');
    return {ok:true,async json(){return {state:'ready',forecast:{city:'Santo André, SP',source:'Open-Meteo',current:{temperatureC:23.5,windKmh:9,condition:'Nublado'}}};}};
  });
  assert.match(await readWeatherAnswer(), /Santo André.*23,5 graus Celsius.*nublado.*9 quilômetros por hora.*Open-Meteo/);
  assert.match(await load(async () => {throw Error('network');}).readWeatherAnswer(),/Não consegui consultar/);
});
