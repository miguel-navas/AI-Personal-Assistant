import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createLocawebProvider } from '../mail/locaweb-metadata.mjs';

function fixture(overrides = {}, credential = async () => ({user:'mock@example.test',password:'synthetic-password'})) {
  const calls = [];
  const client = Object.assign(new EventEmitter(),{
    tls:{authorized:true},
    mailbox:{readOnly:true,uidValidity:42n},
    async connect() { calls.push('connect'); },
    async getMailboxLock(name,options) { calls.push(['lock',name,options]); return {release() { calls.push('release'); }}; },
    async status(name,options) { calls.push(['status',name,options]); return {unseen:29}; },
    async search(query,options) {
      calls.push(['search',query,options]);
      return Array.from({length:query.uid ? 4 : 29},(_,i)=> i+1);
    },
    async *fetch(uids,query,options) {
      calls.push(['fetch',uids,query,options]);
      for (const uid of [...uids].reverse()) yield {
        uid, flags:new Set(uid === 29 ? ['\\Seen'] : []), internalDate:new Date('2026-12-04T12:00:00Z'),
        headers:Buffer.from('Subject: =?UTF-8?Q?Reuni=C3=A3o?=\r\nFrom: Nome\r\n <teste@example.test>\r\nX-Test: não incluir\r\n\r\nBODY SECRET'),
        body:'never requested or returned',
      };
    },
    close() {calls.push('close');},
  },overrides);
  const provider = createLocawebProvider({
    getCredential:credential,
    clientFactory(options) { calls.push(['options',options]); return client; },
    decodeWords: value => value.replace('=?UTF-8?Q?Reuni=C3=A3o?=','Reunião'),
  });
  return {provider,calls,client};
}

test('uses fixed, certificate-validated implicit TLS, read-only Inbox and metadata-only count', async () => {
  const {provider,calls} = fixture();
  assert.equal(await provider.unreadCount(),29);
  const [,options] = calls[0];
  assert.equal(options.host,'email-ssl.com.br');
  assert.equal(options.port,993);
  assert.equal(options.secure,true);
  assert.deepEqual(options.tls,{servername:'email-ssl.com.br',rejectUnauthorized:true,minVersion:'TLSv1.2'});
  assert.equal(options.logger,false);
  assert.equal(options.logRaw,false);
  assert.deepEqual(calls.slice(1),['connect',['lock','INBOX',{readOnly:true}],['status','INBOX',{unseen:true}],'release','close']);
});

test('lists only unseen UIDs; requests only flags, received date and sender/subject header fields; pages via a local cursor', async () => {
  const {provider,calls} = fixture();
  const first = await provider.listInboxPage();
  assert.equal(first.messages.length,24);
  assert.match(first.nextPageToken,/^[A-Za-z0-9_-]{24}$/);
  assert.deepEqual(first.messages[0],{
    from:'Nome <teste@example.test>',subject:'Reunião',receivedAt:'2026-12-04T12:00:00.000Z',
  });
  const second = await provider.listInboxPage({pageToken:first.nextPageToken});
  assert.equal(second.messages.length,4);
  assert.equal(second.nextPageToken,undefined);
  assert.deepEqual(calls.filter(x=>x[0]==='search'),[
    ['search',{seen:false},{uid:true}],['search',{seen:false,uid:'1:4'},{uid:true}],
  ]);
  const fetches = calls.filter(x=>x[0]==='fetch');
  assert.deepEqual(fetches[0].slice(2),[{uid:true,flags:true,internalDate:true,headers:['From','Subject']},{uid:true}]);
  assert.deepEqual(fetches[1][1],[4,3,2,1]);
});

test('distinguishes failed login from missing credentials and never selects an unvalidated connection', async () => {
  await assert.rejects(fixture({},async()=>null).provider.unreadCount(),{code:'not_connected'});
  const denied=fixture({async connect(){throw Object.assign(new Error('private server text'),{authenticationFailed:true});}});
  await assert.rejects(denied.provider.unreadCount(),error=>error.code==='reconnect' && error.message==='reconnect');
  const tls = fixture({tls:{authorized:false}});
  await assert.rejects(tls.provider.unreadCount(),{code:'unavailable'});
  assert.ok(!tls.calls.some(x=>x[0]==='lock'));
  const mailbox=fixture({mailbox:{readOnly:false}});
  await assert.rejects(mailbox.provider.unreadCount(),{code:'unavailable'});
  assert.ok(!mailbox.calls.some(x=>x[0]==='status'));
});

test('rejects fabricated cursor, UIDVALIDITY changes and caller cancellation', async () => {
  const {provider,client,calls} = fixture();
  await assert.rejects(provider.listInboxPage({pageToken:'a'.repeat(24)}),{code:'invalid_page'});
  assert.deepEqual(calls,[]);
  const first = await provider.listInboxPage();
  client.mailbox.uidValidity=43n;
  await assert.rejects(provider.listInboxPage({pageToken:first.nextPageToken}),{code:'invalid_page'});
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(provider.unreadCount({signal:controller.signal}),{code:'cancelled'});
});

test('daily count and Inbox list exclude yesterday, tomorrow and read messages in Sao Paulo', async () => {
  const {provider,client,calls} = fixture();
  const dates = {
    1:'2026-12-04T02:59:59Z', 2:'2026-12-04T03:00:00Z',
    3:'2026-12-05T02:59:59Z', 4:'2026-12-05T03:00:00Z', 5:'2026-12-04T20:00:00Z',
  };
  client.search = async (query,opts) => {
    calls.push(['daily search',query,opts]);
    return [1,2,3,4,5];
  };
  client.fetch = async function* (uids,projection,opts) {
    calls.push(['daily fetch',uids,projection,opts]);
    for (const uid of uids) yield {
      uid, internalDate:new Date(dates[uid]),
      ...(projection.flags ? {flags:new Set(uid===5 ? ['\\Seen'] : [])} : {}),
      ...(projection.headers ? {headers:Buffer.from('From: Teste\r\nSubject: ' + uid + '\r\n\r\n')} : {}),
    };
  };
  assert.equal(await provider.unreadCount({day:'2026-12-04'}),2);
  const messages = await provider.listInbox({day:'2026-12-04'});
  assert.deepEqual(messages.map(row=>row.subject),['3','2']);
  const ids = await provider.listArrivalIds({day:'2026-12-04'});
  assert.deepEqual(ids,['42:5','42:3','42:2']);
  const searches = calls.filter(x=>x[0]==='daily search');
  for (const [,query,options] of searches) {
    assert.equal(query.since.toISOString(),'2026-12-03T12:00:00.000Z');
    assert.equal(query.before.toISOString(),'2026-12-06T12:00:00.000Z');
    assert.deepEqual(options,{uid:true});
  }
  assert.equal(searches[0][1].seen,false);
  assert.equal(Object.hasOwn(searches[2][1],'seen'),false);
  const fetches = calls.filter(x=>x[0]==='daily fetch');
  assert.deepEqual(fetches[0][2],{uid:true,internalDate:true,flags:true});
  assert.deepEqual(fetches[2][1],[3,2]);
  assert.deepEqual(fetches[3][2],{uid:true,internalDate:true});
});

test('daily cursor cannot be reused on a different day and alert scans are bounded', async () => {
  const sample = fixture();
  const {provider,client,calls} = sample;
  client.search = async (query) => Array.from({length:query.uid ? 100 : 125},(_,i)=> i+1);
  client.fetch = async function* (uids,projection) {
    calls.push(['batch', uids.length]);
    for (const uid of uids) yield {
      uid, internalDate:new Date('2026-12-04T12:00:00Z'),
      ...(projection.flags ? {flags:new Set()} : {}),
      ...(projection.headers ? {headers:Buffer.from('From: Teste\r\nSubject: ' + uid + '\r\n\r\n')} : {}),
    };
  };
  const first = await provider.listInboxPage({day:'2026-12-04'});
  assert.equal(first.messages.length,25);
  await assert.rejects(provider.listInboxPage({day:'2026-12-05',pageToken:first.nextPageToken}),{code:'invalid_page'});
  await assert.rejects(provider.listInboxPage({pageToken:first.nextPageToken}),{code:'invalid_page'});
  const second = await provider.listInboxPage({day:'2026-12-04',pageToken:first.nextPageToken});
  assert.equal(second.messages[0].subject,'100');
  assert.equal((await provider.listArrivalIds({day:'2026-12-04'})).length,125);
  assert.ok(calls.filter(x=>x[0]==='batch').every(x=>x[1]<=100));
  await assert.rejects(provider.listArrivalIds({}),{code:'invalid_day'});
  await assert.rejects(provider.unreadCount({day:'2026-02-30'}),{code:'invalid_day'});
});

