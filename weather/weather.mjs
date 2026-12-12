// Local personal use only. Forecast data: Open-Meteo (CC BY 4.0).
const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const CITY = 'Santo André, SP';
const TIME_ZONE = 'America/Sao_Paulo';
const LOCAL_DATE = new Intl.DateTimeFormat('sv-SE', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const MAX_BYTES = 32 * 1024;
const CACHE_MS = 10 * 60 * 1000;
const TIME = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/;

function temperature(value) { return Number.isFinite(value) && value >= -90 && value <= 70; }
function amount(value, max) { return Number.isFinite(value) && value >= 0 && value <= max; }
function condition(code, isDay) {
  if (code === 0 || code === 1) return isDay ? 'Ensolarado' : 'Céu limpo';
  if (code === 2) return 'Parcialmente nublado';
  if (code === 3) return 'Nublado';
  if ([45, 48].includes(code)) return 'Nevoeiro';
  if ([51, 53, 55, 56, 57].includes(code)) return 'Garoa';
  if ([61, 63, 65, 66, 67].includes(code)) return 'Chuva';
  if ([80, 81, 82].includes(code)) return 'Pancadas de chuva';
  if ([95, 96, 97, 99].includes(code)) return 'Trovoadas';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'Neve';
  return 'Condição não informada';
}

function invalid() {
  throw new Error('weather_unavailable');
}

async function readJson(response) {
  if (!response.ok || !response.body ||
      !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel().catch(() => {});
    invalid();
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0, text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) invalid();
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function project(data, day) {
  const { current, current_units: currentUnits, daily, daily_units: dailyUnits, hourly, hourly_units: hourlyUnits } = data ?? {};
  const isLocalTime = time => typeof time === 'string' && TIME.test(time) && time.slice(0, 10) === day;
  if (data?.timezone !== TIME_ZONE || currentUnits?.temperature_2m !== '°C' ||
      currentUnits?.wind_speed_10m !== 'km/h' || hourlyUnits?.temperature_2m !== '°C' ||
      dailyUnits?.rain_sum !== 'mm' || dailyUnits?.showers_sum !== 'mm' ||
      !isLocalTime(current?.time) || !temperature(current.temperature_2m) ||
      !amount(current.wind_speed_10m, 500) || ![0, 1].includes(current.is_day) ||
      daily?.time?.[0] !== day || !amount(daily.rain_sum?.[0], 3000) || !amount(daily.showers_sum?.[0], 3000) ||
      !Array.isArray(hourly?.time) || !Array.isArray(hourly.temperature_2m) ||
      hourly.time.length < 1 || hourly.time.length > 25 || hourly.time.length !== hourly.temperature_2m.length) invalid();
  const series = hourly.time.map((time, i) => {
    const temperatureC = hourly.temperature_2m[i];
    if (!isLocalTime(time) || !time.endsWith(':00') || !temperature(temperatureC) ||
        (i > 0 && time <= hourly.time[i - 1])) invalid();
    return Object.freeze({ time, temperatureC });
  });
  const isDay = current.is_day === 1;
  return Object.freeze({
    city: CITY,
    current: Object.freeze({
      temperatureC: current.temperature_2m, condition: condition(current.weather_code, isDay),
      windKmh: current.wind_speed_10m, isDay,
    }),
    rainMm: Number((daily.rain_sum[0] + daily.showers_sum[0]).toFixed(2)),
    sunrise: isLocalTime(daily.sunrise?.[0]) ? daily.sunrise[0] : null,
    sunset: isLocalTime(daily.sunset?.[0]) ? daily.sunset[0] : null,
    hourly: Object.freeze(series),
    source: 'Open-Meteo',
  });
}

export function createWeatherReader({ fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  if (typeof fetchImpl !== 'function' || typeof now !== 'function') throw new TypeError('Configuração de clima inválida.');
  let cached, pending;
  return async function readWeather() {
    const instant = now();
    const day = LOCAL_DATE.format(instant);
    if (cached?.day === day && instant - cached.fetchedAt >= 0 && instant - cached.fetchedAt < CACHE_MS) return cached.weather;
    if (pending?.day === day) return pending.promise;
    const request = { day };
    request.promise = (async () => {
      // IBGE city seat, not the device or the user's location.
      const url = new URL(ENDPOINT);
      url.search = new URLSearchParams({
        latitude: '-23.66', longitude: '-46.53', timezone: TIME_ZONE, forecast_days: '1',
        temperature_unit: 'celsius', wind_speed_unit: 'kmh', precipitation_unit: 'mm',
        current: 'temperature_2m,weather_code,wind_speed_10m,is_day',
        hourly: 'temperature_2m', daily: 'rain_sum,showers_sum,sunrise,sunset',
      });
      try {
        const response = await fetchImpl(url, {
          method: 'GET', headers: { Accept: 'application/json' }, redirect: 'error',
          cache: 'no-store', signal: AbortSignal.timeout(8000),
        });
        const weather = project(await readJson(response), day);
        cached = { day, weather, fetchedAt: instant };
        return weather;
      } catch {
        invalid();
      }
    })().finally(() => { if (pending === request) pending = undefined; });
    pending = request;
    return request.promise;
  };
}
