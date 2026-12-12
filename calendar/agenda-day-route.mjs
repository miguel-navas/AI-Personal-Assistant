import { localDayWindow } from './agenda-day.mjs';

export async function agendaDayResponse(date, readDay, signal) {
  const period = localDayWindow(date);
  if (!period) return { status: 400, data: { state: 'invalid_date' } };
  try {
    const events = await readDay(date, period, signal);
    return { status: 200, data: { state: 'ready', source: 'google', date, events } };
  } catch (error) {
    const reconnect = ['access_denied', 'not_connected', 'authorization_expired'].includes(error?.code);
    return { status: reconnect ? 503 : 502, data: { state: reconnect ? 'reconnect' : 'unavailable' } };
  }
}
