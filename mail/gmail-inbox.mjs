const fmt = new Intl.DateTimeFormat('pt-BR', { dateStyle:'short', timeStyle:'short' });

export async function inboxResponse(gmail, signal, { paged = false, pageToken, day } = {}) {
  try {
    if (pageToken !== undefined && typeof gmail.listInboxPage !== 'function')
      return { status:400, data:{ state:'invalid_page' } };
    const result = paged && gmail.listInboxPage
      ? await gmail.listInboxPage({ signal, pageToken, day })
      : { messages:await gmail.listInbox({ signal, day }) };
    const messages = result.messages.map(({ from, subject, receivedAt }) => ({ from, subject, receivedAt }));
    return { status:200, data:{ state:'ready', messages, ...(result.nextPageToken ? { nextPageToken:result.nextPageToken } : {}) } };
  } catch (error) {
    if (error?.code === 'invalid_page') return { status:400, data:{ state:'invalid_page' } };
    const reconnect = ['not_connected','access_denied'].includes(error?.code);
    return { status: reconnect ? 503 : 502, data: { state: reconnect ? 'reconnect' : 'unavailable' } };
  }
}

export async function queryGmail(gmail, question, signal, day) {
  const words = question.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  if (!/\b(gmail|e-?mails?|caixa de entrada)\b/.test(words)) return null;
  if (/\b(outlook|microsoft)\b/.test(words)) return 'Abra o cartão Outlook para consultar os não lidos dessa conta.';
  if (/\b(enviar|mande|responda|responder|excluir|apagar|marcar|resumir|resuma|corpo|anexo|conteudo)\b/.test(words))
    return 'No Gmail, posso mostrar remetente, assunto e data. Não abro conteúdo, baixo anexos nem altero mensagens.';
  if (!/\b(meus|minha|mostre|consultar|consulte|liste|quais|algum|recebi|nao lidos?|recentes|ultimos|o que chegou)\b/.test(words)) return null;
  const { data } = await inboxResponse(gmail, signal, {day});
  if (data.state === 'reconnect') return 'Conecte ou autorize o Gmail na Íris.';
  if (data.state !== 'ready') return 'Não foi possível consultar o Gmail agora.';
  if (!data.messages.length) return 'Não há e-mails não lidos de hoje na caixa de entrada.';
  const heading = 'Gmail · até cinco não lidos de hoje:';
  return [heading, ...data.messages.map(row => [fmt.format(new Date(row.receivedAt)), row.from, row.subject].join(' · '))].join('\n');
}
