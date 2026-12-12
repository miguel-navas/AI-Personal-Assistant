(() => {
  const card = document.querySelector('#ai-usage');
  if (!card || location.origin !== 'http://127.0.0.1:' + location.port || !location.port) return;
  card.hidden = false;
  const message = card.querySelector('#usage-update');
  const button = card.querySelector('#usage-refresh');
  const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
  const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const dateOnly = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' });
  const stamp = (ms) => date.format(new Date(ms));
  const el = (name, text) => Object.assign(document.createElement(name), { textContent: text });
  const duration = (m) => m % 1440 === 0 ? m / 1440 + ' d' : m % 60 === 0 ? m / 60 + ' h' : m + ' min';
  let busy = false;
  function render(key, data, fallback) {
    const target = card.querySelector('#usage-' + key);
    target.replaceChildren();
    if (!data?.windows?.length && !data?.daily) {
      target.append(el('small', fallback));
      return;
    }
    for (const w of data.windows) {
      const row = el('div', '');
      row.className = 'usage-meter';
      const label = duration(w.minutes) + ': ' + number.format(100 - w.percent) + '% restante';
      const meter = document.createElement('progress');
      meter.max = 100;
      meter.value = 100 - w.percent;
      meter.setAttribute('aria-label', label);
      row.append(el('span', label), meter, el('small', 'Renova: ' + stamp(w.reset)));
      target.append(row);
    }
    if (data.daily) target.append(el('span', number.format(data.daily.tokens) + ' tokens em ' + dateOnly.format(new Date(data.daily.date + 'T00:00Z'))));
    target.append(el('small', 'Leitura: ' + stamp(data.observedAt)));
  }
  async function refresh() {
    if (busy) return;
    busy = true;
    button.disabled = true;
    try {
      const res = await fetch('/api/ai-usage', {
        headers: { 'X-Iris-Usage': 'dashboard' }, cache: 'no-store', signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      render('chatgpt', data.chatgpt, 'Dados indisponíveis. Consulte o painel oficial.');
      render('claude', data.claude, 'Sem leitura recente do Claude Code.');
      message.textContent = 'Consulta: ' + stamp(Date.now());
    } catch {
      render('chatgpt', null, 'Dados indisponíveis.');
      render('claude', null, 'Dados indisponíveis.');
      message.textContent = 'Não foi possível consultar a Íris local.';
    } finally {
      busy = false;
      button.disabled = false;
    }
  }
  button.addEventListener('click', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 60_000);
})();
