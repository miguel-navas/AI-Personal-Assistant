import assert from 'node:assert/strict';
import test from 'node:test';
import { createGmailMetadataProvider } from '../mail/gmail-metadata.mjs';

const day = '2026-12-04';
const epoch = value => String(typeof value === 'number' ? value : Date.parse(value));
const json = body => new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json'}});
const item = (id,time,unread = true) => ({id,time:epoch(time),unread});

function fixture(pages) {
  const calls = [];
  const byId = new Map(pages.flat().map(row => [row.id,row]));
  let current = 0, highest = 0;
  const provider = createGmailMetadataProvider({getAccessToken:async () => 'test',fetchImpl:async (url,options) => {
    calls.push(url);
    assert.equal(url.origin,'https://gmail.googleapis.com');
    assert.equal(options.method,'GET');
    assert.equal(url.searchParams.has('q'),false);
    if (url.pathname.endsWith('/messages')) {
      const labels = url.searchParams.getAll('labelIds');
      assert.equal(labels[0],'INBOX');
      const index = Number(url.searchParams.get('pageToken') ?? 0);
      const page = pages[index].filter(row => !labels.includes('UNREAD') || row.unread).map(({id}) => ({id}));
      return json({messages:page,...(index < pages.length-1 ? {nextPageToken:String(index+1)} : {})});
    }
    const id = url.pathname.slice(url.pathname.lastIndexOf('/')+1);
    const entry = byId.get(id);
    const fields = url.searchParams.get('fields');
    assert.equal(url.searchParams.get('format'),'metadata');
    assert.ok(entry);
    current++;
    highest = Math.max(highest,current);
    await new Promise(resolve=>setImmediate(resolve));
    current--;
    if (fields==='internalDate') {
      assert.equal(url.searchParams.has('metadataHeaders'),false);
      return json({internalDate:entry.time});
    }
    assert.equal(fields,'internalDate,payload(headers(name,value))');
    assert.deepEqual(url.searchParams.getAll('metadataHeaders'),['From','Subject']);
    return json({internalDate:entry.time,payload:{headers:[{name:'From',value:'Pessoa de teste'},{name:'Subject',value:'Fictício '+id}]}});
  }});
  return {provider,calls,maxConcurrency:()=>highest};
}

test('uses São Paulo date boundaries and scans all arrivals without reading headers',async () => {
  const {provider,calls} = fixture([
    [item('next-day','2026-12-05T03:00:00Z'),item('same-night','2026-12-05T02:59:59Z',false)],
    [item('same-midnight','2026-12-04T03:00:00Z'),item('previous-day','2026-12-04T02:59:59Z')],
    [item('unneeded-page','2026-12-01T03:00:00Z')],
  ]);
  assert.deepEqual(await provider.listArrivalIds({day}),['same-night','same-midnight']);
  assert.equal(calls.filter(url=>url.pathname.endsWith('/messages')).length,2);
  assert.ok(calls.every(url=>!url.searchParams.has('metadataHeaders')));
  assert.equal(await provider.unreadCount({day}),1);
  assert.ok(calls.every(url=>!url.searchParams.has('metadataHeaders')));
  assert.deepEqual(await provider.listInbox({day}),[{from:'Pessoa de teste',subject:'Fictício same-midnight',receivedAt:'2026-12-04T03:00:00.000Z'}]);
  assert.equal(calls.filter(url=>url.searchParams.has('metadataHeaders')).length,1);
});

test('uses bounded scans and day-scoped local pagination without handing provider ids to UI',async () => {
  const arrivals = Array.from({length:21},(_,i)=>item('x'+i,Date.parse('2026-12-04T23:00:00Z')-i*1000));
  const {provider,calls,maxConcurrency} = fixture([arrivals.slice(0,13),arrivals.slice(13)]);
  const first=await provider.listInboxPage({day});
  assert.equal(first.messages.length,20);
  assert.match(first.nextPageToken,/^[a-zA-Z0-9_-]{24}$/);
  assert.equal(first.messages.some(row=>'id' in row),false);
  assert.ok(maxConcurrency()<=8);
  await assert.rejects(provider.listInboxPage({day:'2026-12-03',pageToken:first.nextPageToken}),{code:'invalid_page'});
  await assert.rejects(provider.listInboxPage({pageToken:first.nextPageToken}),{code:'invalid_page'});
  const second = await provider.listInboxPage({day,pageToken:first.nextPageToken});
  assert.deepEqual(second,{messages:[{from:'Pessoa de teste',subject:'Fictício x20',receivedAt:'2026-12-04T22:59:40.000Z'}]});
  assert.equal(calls.filter(url=>url.pathname.endsWith('/messages')).length,2);
});

test('rejects invalid calendar dates before touching Gmail and fails rather than returning a truncated total',async () => {
  const many = Array.from({length:6},(_,i)=>[item('x'+i,Date.parse('2026-12-04T23:00:00Z')-i*1000)]);
  const {provider,calls} = fixture(many);
  for (const bad of [undefined,null,'2026-2-04','2026-02-30','0000-12-04'])
    await assert.rejects(provider.listArrivalIds({day:bad}),{code:'invalid_date'});
  assert.equal(calls.length,0);
  await assert.rejects(provider.unreadCount({day}),{code:'limit_exceeded'});
  assert.equal(calls.filter(url=>url.pathname.endsWith('/messages')).length,5);
});


test('same-day timestamps arriving out of order do not disable monitoring', async () => {
  const {provider}=fixture([[
    item('a','2026-12-04T23:00:00Z'),item('b','2026-12-04T23:00:10Z'),item('old','2026-12-03T22:00:00Z'),
  ]]);
  assert.deepEqual(await provider.listArrivalIds({day}),['b','a']);
});
