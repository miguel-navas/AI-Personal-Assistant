import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { once } from 'node:events';
import { createIrisServer } from '../server.mjs';
import { createGmailMetadataProvider } from '../mail/gmail-metadata.mjs';

const json = value => new Response(JSON.stringify(value), {headers:{'content-type':'application/json'}});
const paging = 'real-provider-cursor?private';
test('Gmail exposes a safe local cursor and retains Inbox/Unread filters on the next page',async () => {
  const hits=[];
  const gmail=createGmailMetadataProvider({getAccessToken:async()=> 'mock-token', fetchImpl:async url => {
    hits.push(url);
    if (url.pathname.endsWith('/messages')) {
      assert.deepEqual(url.searchParams.getAll('labelIds'),['INBOX','UNREAD']);
      assert.equal(url.searchParams.get('maxResults'),'20');
      return url.searchParams.has('pageToken')
        ? json({messages:[{id:'b'}]})
        : json({messages:[{id:'a'}],nextPageToken:paging});
    }
    return json({internalDate:'1760000000000',payload:{headers:[{name:'Subject',value:url.pathname.endsWith('/a')?'Primeira':'Segunda'}]}});
  }});
  const first=await gmail.listInboxPage();
  assert.equal(first.messages[0].subject,'Primeira');
  assert.match(first.nextPageToken,/^[A-Za-z0-9_-]{24}$/);
  assert.notEqual(first.nextPageToken,paging);
  const second=await gmail.listInboxPage({pageToken:first.nextPageToken});
  assert.equal(second.messages[0].subject,'Segunda');
  assert.equal(second.nextPageToken,undefined);
  assert.equal(hits[2].searchParams.get('pageToken'),paging);
  await assert.rejects(gmail.listInboxPage({pageToken:'forged'}),{code:'invalid_page'});
  assert.equal(hits.length,4);
});

test('only a valid page option reaches the paginated local endpoint',async t => {
  const cursor='abcdefghijklmnopqrstuvwx';
  const server=createIrisServer({ollamaPort:1,gmail:{listInbox:async()=>assert.fail('unpaged'),
    listInboxPage:async({pageToken})=>pageToken===undefined ? {messages:[],nextPageToken:cursor} : {messages:[]}}});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const endpoint='http://127.0.0.1:'+server.address().port+'/api/gmail/inbox?view=unread';
  const headers={'Sec-Fetch-Site':'same-origin','X-Iris-Gmail':'inbox'};
  const first=await (await fetch(endpoint,{headers})).json();
  assert.equal(first.nextPageToken,cursor);
  assert.deepEqual(await (await fetch(endpoint+'&pageToken='+cursor,{headers})).json(),{state:'ready',messages:[]});
  for (const invalid of ['https://example.test','abc','abcdefghijklmnopqrstuvwx&view=recent'])
    assert.equal((await fetch(endpoint+'&pageToken='+invalid,{headers})).status,400);
});

test('local commands select a specific account without performing mail changes', () => {
  const script=readFileSync(new URL('../app.js',import.meta.url),'utf8');
  const code=script.split('// BEGIN IRIS MAILBOX COMMAND')[1].split('// END IRIS MAILBOX COMMAND')[0];
  const command=vm.runInNewContext(code+'\nmailboxCommand');
  assert.equal(command('Íris, abre minha caixa do Gmail'), 'gmail');
  assert.equal(command('Pode abrir o Outlook?'), 'outlook');
  assert.equal(command('Abre o e-mail corporativo'), 'outlook');
  assert.equal(command('Abre minha caixa de e-mail'), 'choose');
  assert.equal(command('Abre Gmail ou Outlook'), 'choose');
  assert.equal(command('Abra o card do Gmail'), 'gmail');
  assert.equal(command('Me mostre o card do Outlook'), 'outlook');
  assert.equal(command('Oi, Íris, abre o card do G Mail'), 'gmail');
  assert.equal(command('Abra o card Outlook e Gmail'), 'choose');
  assert.equal(command('Abre o Gmail e apaga tudo'), null);
  assert.equal(command('Qual é o Gmail?'), null);
});

test('a dictated card request opens the local modal without requiring Enviar', () => {
  const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
  const command=app.split('// BEGIN IRIS MAILBOX COMMAND')[1].split('// END IRIS MAILBOX COMMAND')[0];
  const submit=app.slice(app.indexOf('function submitCommand'),app.indexOf("input.addEventListener('input'"));
  const hook=app.slice(app.indexOf('microphone = window.irisSetupMicrophone'),app.indexOf("form.addEventListener('submit'"));
  const opened=[], replies=[];
  const input={value:'',removeAttribute(){},focus(){throw new Error('unexpected manual confirmation');}};
  const context={input,activeRequest:null,INPUT_LIMIT:2000,agendaDay:null,clear:{},stopSpeaking(){},showReady(){},canChat:true,
    appendMessage:(role,text)=>{if(role==='assistant') replies.push(text);},supportsVoice:false,
    document:{querySelector(){}},window:{irisSetupMicrophone:o=>({...o,noteInteraction(){},cancel(){}}), irisOpenMailbox:key=>{opened.push(key);return true;}}};
  vm.runInNewContext('let microphone;\n'+command+submit+hook+'\nmicrophone.onText("Abra o card do Outlook");\nmicrophone.onText("Mostre o card do Gmail");',context);
  assert.deepEqual(opened,['outlook','gmail']);
  assert.match(replies[0], /card.*Outlook/);
  assert.equal(input.value,'');
});
