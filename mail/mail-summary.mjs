const disconnected = new Set(['not_connected','access_denied','authorization_expired','reconnect']);
const state = (error, fallback) => disconnected.has(error?.code) ? fallback : 'unavailable';

async function count(provider, missing, signal, day) {
  if (typeof provider?.unreadCount !== 'function') return { state:missing };
  try {
    const unreadCount = await provider.unreadCount({ signal, day });
    if (!Number.isSafeInteger(unreadCount) || unreadCount < 0) return { state:'unavailable' };
    return { state:'ready', unreadCount };
  } catch (error) {
    return { state:state(error, missing) };
  }
}

export async function mailSummary(gmail, outlook, signal, day) {
  const readAddress = async (provider) => {
    if (typeof provider?.accountAddress !== 'function') return {};
    try {
      const address = await provider.accountAddress({signal});
      if (typeof address === 'string' && address.length <= 254 && /^[^@\s\x00-\x1f\x7f]+@[^@\s\x00-\x1f\x7f]+\.[^@\s\x00-\x1f\x7f]+$/.test(address))
        return { address };
    } catch { /* A missing profile must not hide a working unread count. */ }
    return {};
  };
  const [g, o, google, corporate] = await Promise.all([
    count(gmail,'reconnect',signal,day), count(outlook,'not_connected',signal,day), readAddress(gmail), readAddress(outlook),
  ]);
  return { state:'ready', accounts:{ gmail:{...g,...google}, outlook:{...o,...corporate} } };
}

export async function outlookInbox(outlook, signal, pageToken, day) {
  if (!outlook) return { status:503, data:{ state:'not_connected' } };
  try {
    if (pageToken !== undefined && typeof outlook.listInboxPage !== 'function')
      return { status:400, data:{ state:'invalid_page' } };
    const result = outlook.listInboxPage ? await outlook.listInboxPage({ signal, pageToken, day })
      : { messages:await outlook.listInbox({ signal, day }) };
    const messages = result.messages.map(({ from, subject, receivedAt }) => ({ from, subject, receivedAt }));
    return { status:200, data:{ state:'ready', messages, ...(result.nextPageToken ? { nextPageToken:result.nextPageToken } : {}) } };
  } catch (error) {
    if (error?.code === 'invalid_page') return { status:400, data:{ state:'invalid_page' } };
    const status = state(error, 'not_connected');
    return { status:status === 'not_connected' ? 503 : 502, data:{ state:status } };
  }
}
