import assert from 'node:assert/strict';
import test from 'node:test';
import { createGmailMetadataProvider } from '../mail/gmail-metadata.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
test('uses Gmail metadata GETs and never returns body, attachment, snippet or id', async () => {
  const calls = [];
  const provider = createGmailMetadataProvider({ getAccessToken: async () => 'synthetic-token', fetchImpl: async (url, config) => {
    calls.push([url, config]);
    if (calls.length === 1) return json({ messages: [{ id: 'message1' }] });
    return json({ internalDate: '1760000000000', snippet: 'not for Iris', payload: {
      parts: [{ body: { attachmentId: 'mock-attachment' } }],
      headers: [{ name:'Subject', value:'Reunião fictícia' }, { name:'From', value:'Teste <teste@example.test>' }],
    } });
  } });
  assert.deepEqual(await provider.listInbox(), [{
    subject:'Reunião fictícia', from:'Teste <teste@example.test>', receivedAt:new Date(1760000000000).toISOString(),
  }]);
  const [[list, first], [detail, second]] = calls;
  assert.equal(list.origin, 'https://gmail.googleapis.com');
  assert.equal(list.pathname, '/gmail/v1/users/me/messages');
  assert.deepEqual(list.searchParams.getAll('labelIds'), ['INBOX','UNREAD']);
  assert.equal(list.searchParams.get('maxResults'), '5');
  assert.equal(list.searchParams.has('q'), false);
  assert.equal(detail.searchParams.get('format'), 'metadata');
  assert.deepEqual(detail.searchParams.getAll('metadataHeaders'), ['From','Subject']);
  assert.equal(detail.searchParams.get('fields'), 'internalDate,payload(headers(name,value))');
  assert.equal(first.method, 'GET');
  assert.equal(second.method, 'GET');
  assert.equal(second.redirect, 'error');
});

test('missing consent or malformed message id makes no detail request', async () => {
  let calls = 0;
  const provider = token => createGmailMetadataProvider({ getAccessToken: async () => token, fetchImpl: async () => {
    calls++;
    return json({ messages:[{id:'../unexpected'}] });
  } });
  await assert.rejects(provider(null).listInbox(), {code:'not_connected'});
  assert.equal(calls, 0);
  await assert.rejects(provider('test').listInbox(), {code:'invalid_response'});
  assert.equal(calls, 1);
});

test('empty, denied and cancelled are distinct', async () => {
  const provider = (status) => createGmailMetadataProvider({ getAccessToken: async () => 'test', fetchImpl: async () => json({},status) });
  assert.deepEqual(await provider(200).listInbox(), []);
  await assert.rejects(provider(403).listInbox(), {code:'access_denied'});
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(provider(200).listInbox({signal:controller.signal}), {code:'cancelled'});
});
