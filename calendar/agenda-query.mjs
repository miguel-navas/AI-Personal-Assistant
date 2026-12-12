import { createGoogleCalendarProvider } from './google-calendar.mjs';
import { windowsAccessToken } from './windows-calendar-session.mjs';

const time = new Intl.DateTimeFormat('pt-BR', { hour:'2-digit', minute:'2-digit' });
const periodWords = '(?:de manha|pela manha|a tarde|da tarde|de tarde|a noite|da noite|de noite)';
const continuation = new RegExp('^(?:e\\s+)?(?:(?:hoje|amanha)(?:\\s+' + periodWords + ')?|' + periodWords + ')[?.!]*$');
const periods = [[/\b(?:de|pela) manha\b/,0,12,' de manhã'],
  [/\b(?:a|da|de) tarde\b/,12,18,' à tarde'],
  [/\b(?:a|da|de) noite\b/,18,24,' à noite']];

export function createAgendaQuery({ provider = createGoogleCalendarProvider({getAccessToken: windowsAccessToken()}), now = () => new Date() } = {}) {
  return async function query(question, signal, previousDay) {
    const words = question.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
    const topic = /\b(agenda|compromissos?|reunioes?|reuniao)\b/.test(words);
    const explicit = topic && /\b(minha|meu|meus|minhas|tenho|mostre|consulte|hoje|amanha)\b/.test(words) &&
      !/\b(como funciona|explica|o que e)\b/.test(words);
    const followup = !topic && ['today', 'tomorrow'].includes(previousDay) && continuation.test(words);
    if (!explicit && !followup) return null;
    if (/\b(outlook|microsoft)\b/.test(words)) return 'O Outlook ainda não está conectado à Iris.';
    if (/\b(criar|marcar|agendar|remarcar|cancelar|excluir|alterar|adicionar)\b/.test(words))
      return 'Posso consultar sua agenda do Google, mas não criar, cancelar nem alterar compromissos.';
    const today = /\bhoje\b/.test(words);
    const tomorrow = /\bamanha\b/.test(words);
    if (/\b(ontem|semana|mes|depois|segunda|terca|quarta|quinta|sexta|sabado|domingo)\b|\d/.test(words) ||
        (today && tomorrow)) return 'Por enquanto posso consultar um dia por vez: hoje ou amanhã.';
    const selections = periods.filter(([match]) => match.test(words));
    if (selections.length > 1) return 'Qual período você quer consultar: manhã, tarde ou noite?';
    const [, from, until, period] = selections[0] ?? [null,0,24,''];
    const date = now();
    const offset = tomorrow || (followup && !today && previousDay === 'tomorrow') ? 1 : 0;
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, from);
    const end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, until);
    const day = offset ? 'tomorrow' : 'today';
    const when = (offset ? 'amanhã' : 'hoje') + period;
    try {
      const events = (await provider.listEvents({ start:start.toISOString(), end:end.toISOString(), signal }))
        .filter(event => !period || (!event.allDay && Date.parse(event.start) < +end && Date.parse(event.end) > +start));
      if (!events.length) return { text:'Não encontrei compromissos para ' + when + ' no seu Google Calendar.', day };
      const limit = 20;
      const text = ['Google Calendar, ' + when + ':',
        ...events.slice(0, limit).map(event => (event.allDay ? 'Dia inteiro' : time.format(new Date(event.start)))
          + ' - ' + event.title + '.'),
        ...(events.length > limit ? ['Mostrei os primeiros 20 compromissos.'] : []),
      ].join('\n');
      return { text, day };
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      if (error?.code === 'not_connected' || error?.code === 'access_denied')
        return 'Não consegui consultar sua agenda: conecte ou autorize novamente o Google Calendar na Iris.';
      return 'Não consegui consultar o Google Calendar agora. Não posso confirmar sua agenda.';
    }
  };
}
