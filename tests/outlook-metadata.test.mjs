import assert from 'node:assert/strict';
import test from 'node:test';
import { createOutlookMetadataProvider, OUTLOOK_MAIL_SCOPE } from '../mail/outlook-metadata.mjs';

const json = (data, status=200) => new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
const instance = (fetchImpl, token='mock-token') => createOutlookMetadataProvider({ getAccessToken:async () => token, fetchImpl });

test('reads exact Inbox unread count through fixed Graph URL with minimal field projection', async () => {
  const graph = instance(async (url, config) => {
    assert.equal(url.origin,'https://graph.microsoft.com');
    assert.equal(url.pathname,'/v1.0/me/mailFolders/inbox');
    assert.deepEqual([...url.searchParams],[['$select','unreadItemCount']]);
    assert.equal(config.method,'GET');
    assert.equal(config.redirect,'error');
    assert.equal(config.headers.Authorization,'Bearer mock-token');
    return json({unreadItemCount:42,totalItemCount:999});
  });
  assert.equal(OUTLOOK_MAIL_SCOPE,'https://graph.microsoft.com/Mail.ReadBasic');
  assert.equal(await graph.unreadCount(),42);
});

test('lists only unread Inbox messages and projects headers, not bodies, attachments, links or ids', async () => {
  const visible = {isRead:false, from:{emailAddress:{name:'Teste',address:'teste@example.test'}}, subject:'Reunião',
    receivedDateTime:'2026-12-04T11:00:00.0000000Z', body:{content:'secret'}, attachments:[{name:'secret'}], id:'secret'};
  let calls = 0;
  const graph = instance(async (url, config) => {
    calls++;
    assert.equal(url.href.startsWith('https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?'),true);
    assert.equal(url.searchParams.get('$filter').endsWith('and isRead eq false'),true);
    assert.equal(url.searchParams.get('$orderby'),'receivedDateTime desc');
    assert.equal(url.searchParams.get('$select'),'from,subject,receivedDateTime,isRead');
    assert.equal(url.searchParams.get('$top'),'25');
    assert.equal(config.method,'GET');
    return json({value:[visible,{...visible,isRead:true,subject:'Lido'}],'@odata.nextLink':'https://example.test/private'});
  });
  assert.deepEqual(await graph.listInbox(),[{
    from:'Teste <teste@example.test>', subject:'Reunião', receivedAt:'2026-12-04T11:00:00.000Z',
  }]);
  assert.equal(calls,1);
});

test('does not treat a disconnected or failed account as an empty inbox', async () => {
  await assert.rejects(instance(async () => assert.fail(), null).unreadCount(),{code:'not_connected'});
  await assert.rejects(instance(async () => json({error:'private detail'},403)).listInbox(),
    error => error.code === 'reconnect' && error.message === 'reconnect');
  await assert.rejects(instance(async () => json({error:'private detail'},429)).unreadCount(),{code:'unavailable'});
  await assert.rejects(instance(async () => json({unreadItemCount:'1'})).unreadCount(),{code:'invalid_response'});
  await assert.rejects(instance(async () => json({value:[{isRead:false}]})).listInbox(),{code:'invalid_response'});
  assert.equal(await instance(async () => json({unreadItemCount:0})).unreadCount(),0);
  assert.deepEqual(await instance(async () => json({value:[]})).listInbox(),[]);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(instance(async () => assert.fail()).unreadCount({signal: controller.signal}),{code:'cancelled'});
});

test('uses the server paging cursor unchanged on the fixed, read-only Graph query', async () => {
  const seen = [];
  const graph = instance(async (url,options) => {
    seen.push(new URL(url));
    assert.equal(options.redirect,'error');
    if (seen.length === 1) {
      const nextLink = new URL(url);
      nextLink.searchParams.append('$skip','97');
      return json({value:[],'@odata.nextLink':nextLink.href});
    }
    return json({value:[{isRead:false,subject:'Segunda página',receivedDateTime:'2026-12-04T11:00:00Z'}]});
  });
  const first = await graph.listInboxPage();
  assert.deepEqual(first.messages,[]);
  assert.match(first.nextPageToken,/^[A-Za-z0-9_-]{24}$/);
  await assert.rejects(graph.listInboxPage({pageToken:'a'.repeat(24)}),{code:'invalid_page'});
  const second = await graph.listInboxPage({pageToken:first.nextPageToken});
  assert.equal(second.messages[0].subject,'Segunda página');
  assert.equal(second.nextPageToken,undefined);
  assert.equal(seen.length,2);
  assert.equal(seen[1].searchParams.get('$skip'),'97');
  seen[1].searchParams.delete('$skip');
  assert.equal(seen[1].href,seen[0].href);
});

test('does not follow Graph links that change destination, broaden the query or repeat a cursor', async () => {
  const tampering = [
    url => {url.hostname = 'example.test';},
    url => {url.pathname = '/v1.0/me/messages';},
    url => {url.username = 'unexpected';},
    url => {url.searchParams.append('$expand','attachments');},
    url => {url.searchParams.set('$filter','isRead eq true');},
    url => {url.searchParams.append('$select','body');},
    url => {url.searchParams.set('$skip','99999999999');},
  ];
  for (const tamper of tampering) {
    const graph = instance(async url => {
      const nextLink = new URL(url);
      nextLink.searchParams.append('$skip','25');
      tamper(nextLink);
      return json({value:[],'@odata.nextLink':nextLink.href});
    });
    await assert.rejects(graph.listInboxPage(),{code:'invalid_response'});
  }
  const repeated = instance(async url => {
    const nextLink = new URL(url);
    nextLink.searchParams.set('$skiptoken','opaque+cursor=');
    return json({value:[],'@odata.nextLink':nextLink.href});
  });
  const first = await repeated.listInboxPage();
  await assert.rejects(repeated.listInboxPage({pageToken:first.nextPageToken}),{code:'invalid_response'});
});

