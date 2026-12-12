import { createHmac, randomBytes } from 'node:crypto';

const dateFormat = new Intl.DateTimeFormat('sv-SE',{ timeZone:'America/Sao_Paulo' });
export const mailDay = (date = new Date()) => dateFormat.format(date);
const reauthorization = new Set(['not_connected','access_denied','authorization_expired','reconnect']);
const MAX_IDS = 10000;

export function createMailArrivals({ gmail, outlook, now = () => new Date() } = {}) {
  const key=randomBytes(32);
  const generation=randomBytes(12).toString('base64url');

  async function scan(service,provider,day,signal) {
    if (typeof provider?.listArrivalIds!=='function') return {state:'not_connected'};
    try {
      const ids=await provider.listArrivalIds({day,signal});
      if (!Array.isArray(ids) || ids.length > MAX_IDS || ids.some(id=>typeof id!=='string' || !id || id.length>256))
        return {state:'unavailable'};
      const opaque=[...new Set(ids)].map(id=>createHmac('sha256',key).update(service+'\0'+day+'\0'+id).digest('base64url'));
      return {state:'ready',ids:opaque};
    } catch (error) {
      return {state:reauthorization.has(error?.code)?'not_connected':'unavailable'};
    }
  }

  return async ({signal}={}) => {
    const day=mailDay(now());
    const [g,o]=await Promise.all([scan('gmail',gmail,day,signal),scan('outlook',outlook,day,signal)]);
    return {state:'ready',day,generation,accounts:{gmail:g,outlook:o}};
  };
}
