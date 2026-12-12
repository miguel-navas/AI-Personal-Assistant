import assert from 'node:assert/strict';
import test from 'node:test';
import { createWeatherReader } from '../weather/weather.mjs';

const day = '2026-12-04';
const now = () => Date.parse(day + 'T19:05:00-03:00');
function forecast(sample = day) {
  return {
    timezone: 'America/Sao_Paulo',
    current_units: { temperature_2m: '°C', wind_speed_10m: 'km/h' },
    hourly_units: { temperature_2m: '°C' },
    daily_units: { rain_sum: 'mm', showers_sum: 'mm' },
    current: { time: sample + 'T19:00', temperature_2m: 21.1, weather_code: 80, wind_speed_10m: 12, is_day: 0 },
    daily: { time: [sample], rain_sum: [0.6], showers_sum: [0.1], sunrise: [sample + 'T05:10'], sunset: [sample + 'T18:41'] },
    hourly: { time: [sample + 'T00:00', sample + 'T01:00'], temperature_2m: [18, 17.9] },
  };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('uses only the public Santo André location and returns temperature, rain, wind and local forecast', async () => {
  const read = createWeatherReader({ now, fetchImpl: async (url, options) => {
    assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
    assert.equal(url.searchParams.get('latitude'), '-23.66');
    assert.equal(url.searchParams.get('longitude'), '-46.53');
    assert.equal(url.searchParams.get('timezone'), 'America/Sao_Paulo');
    assert.equal(url.searchParams.get('forecast_days'), '1');
    assert.equal(url.searchParams.has('apikey'), false);
    assert.deepEqual(options.headers, { Accept: 'application/json' });
    assert.equal(options.redirect, 'error');
    assert.equal(options.method, 'GET');
    return json(forecast());
  } });
  assert.deepEqual(await read(), {
    city: 'Santo André, SP', current: { temperatureC: 21.1, condition: 'Pancadas de chuva', windKmh: 12, isDay: false },
    rainMm: 0.7, sunrise: day + 'T05:10', sunset: day + 'T18:41',
    hourly: [{time: day + 'T00:00', temperatureC: 18}, {time: day + 'T01:00', temperatureC: 17.9}],
    source: 'Open-Meteo',
  });
});

test('distinguishes sunny and clear night, and tolerates unavailable sunrise', async () => {
  const data = forecast();
  data.current.weather_code = 0;
  data.current.is_day = 1;
  data.daily.sunrise = [null];
  const sunny = await createWeatherReader({ now, fetchImpl: async () => json(data) })();
  assert.equal(sunny.current.condition, 'Ensolarado');
  assert.equal(sunny.sunrise, null);
  data.current.is_day = 0;
  assert.equal((await createWeatherReader({ now, fetchImpl: async () => json(data) })()).current.condition, 'Céu limpo');
});

test('rejects invalid weather or failed provider rather than presenting fictional conditions', async () => {
  const stale = forecast('2026-12-03');
  const badUnit = forecast();
  badUnit.current_units.wind_speed_10m = 'mph';
  const oversized = { ...forecast(), ignored: 'x'.repeat(33 * 1024) };
  for (const makeResponse of [() => json(stale), () => json(badUnit), () => json(oversized), () => json({}, 503)]) {
    await assert.rejects(createWeatherReader({ now, fetchImpl: async () => makeResponse() })(), {message: 'weather_unavailable'});
  }
});

test('coalesces refreshes, and refreshes after cache expiration and local midnight', async () => {
  let instant = Date.parse(day + 'T23:58:00-03:00');
  let date = day;
  let count = 0;
  const read = createWeatherReader({ now: () => instant, fetchImpl: async () => {
    count++;
    return json(forecast(date));
  } });
  await Promise.all([read(), read()]);
  assert.equal(count, 1);
  await read();
  assert.equal(count, 1);
  instant += 3 * 60_000;
  date = '2026-12-05';
  await read();
  assert.equal(count, 2);
  instant += 11 * 60_000;
  await read();
  assert.equal(count, 3);
});
