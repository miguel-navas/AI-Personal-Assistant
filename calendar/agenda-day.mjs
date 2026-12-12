export function localDayWindow(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const calendar = new Date(day + 'T00:00:00Z');
  const year = calendar.getUTCFullYear();
  if (!Number.isFinite(year) || year < 1 || year > 9998 || calendar.toISOString().slice(0, 10) !== day) return null;
  const start = new Date(2000, 0, 1);
  start.setFullYear(year, calendar.getUTCMonth(), calendar.getUTCDate());
  const end = new Date(2000, 0, 1);
  end.setFullYear(year, calendar.getUTCMonth(), calendar.getUTCDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

export function createAgendaDayReader(provider) {
  return async (date, period, signal) => {
    const events = await provider.listEvents({ ...period, signal });
    return events
      .filter(event => !event.allDay || (event.start <= date && event.end > date))
      .map(({ title, start, end, allDay }) => ({ title, start, end, allDay }));
  };
}
