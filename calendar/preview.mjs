import { createIrisServer } from '../server.mjs';
import { createGoogleCalendarProvider } from './google-calendar.mjs';

// Opt-in demo: the only token and events in this process are synthetic.
const provider = createGoogleCalendarProvider({
  getAccessToken: async () => 'preview-only',
  fetchImpl: async (url) => {
    const base = Date.parse(url.searchParams.get('timeMin'));
    const stamp = (hours, minutes) => new Date(base + (hours * 60 + minutes) * 60_000).toISOString();
    const sample = (summary, hour, minute) => ({
      summary, start: {dateTime: stamp(hour, minute)}, end: { dateTime: stamp(hour, minute + 45) },
    });
    return new Response(JSON.stringify({ items: [
      sample('Revisar o protótipo da Íris', 9, 30),
      sample('Planejar as próximas entregas', 15, 0),
    ] }), {headers: { 'Content-Type': 'application/json' }});
  },
});

const fmt = new Intl.DateTimeFormat('pt-BR', {hour: '2-digit', minute: '2-digit'});
async function preview(text, signal) {
  const message = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const calendar = /\b(agenda|compromissos?|reunioes?|reuniao)\b/.test(message);
  if (!calendar) return 'Esta é uma demonstração da agenda, sem acesso à sua conta. Experimente perguntar: “Como está minha agenda hoje?”';
  if (/\b(outlook|microsoft)\b/.test(message)) return 'O Outlook não está conectado. Esta demonstração usa apenas dados fictícios do Google Calendar.';
  if (/\b(cancelar|criar|marcar|agendar|remarcar|excluir|alterar|ontem|semana|mes)\b/.test(message)
      || /\d/.test(message)) return 'Esta demonstração só consulta compromissos fictícios de hoje ou de amanhã. Ela não altera eventos.';
  const now = new Date();
  const shift = /\bamanha\b/.test(message) ? 1 : 0;
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + shift);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + shift + 1);
  const events = await provider.listEvents({ start: midnight.toISOString(), end: end.toISOString(), signal });
  return [
    'Demonstração do Google Calendar. Estes compromissos são fictícios:',
    ...events.map(event => fmt.format(new Date(event.start)) + ' — ' + event.title + '.'),
  ].join('\n');
}

const server = createIrisServer({agendaPreview: preview});
server.on('error', () => { console.error('Não foi possível abrir a prévia na porta 43179.'); process.exitCode = 1; });
server.listen(43179, '127.0.0.1', () => {
  console.log('Íris · Agenda de demonstração: http://127.0.0.1:43179/');
  console.log('Sem conta Google e sem rede externa. Pressione Ctrl+C para encerrar.');
  setTimeout(() => { server.close(); server.closeAllConnections(); }, 20 * 60_000).unref();
});