import { createLocawebProvider } from './locaweb-metadata.mjs';
import { credentialFor, saveLocawebEnvelope, validateEnvelope } from './windows-locaweb-session.mjs';

try {
  if (process.platform !== 'win32' || process.stdin.isTTY) throw new Error();
  let bytes=0;
  const chunks=[];
  for await (const chunk of process.stdin) {
    bytes+=chunk.length;
    if (bytes>17000) throw new Error();
    chunks.push(chunk);
  }
  const envelope=validateEnvelope(JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/,'')));
  const provider=createLocawebProvider({getCredential:({signal}={})=>credentialFor(envelope,signal)});
  const count=await provider.unreadCount();
  if (!Number.isSafeInteger(count) || count<0) throw new Error();
  await saveLocawebEnvelope(envelope);
  console.log('Locaweb conectada. Nenhum cabeçalho foi exibido.');
} catch (error) {
  console.error(error?.code==='reconnect'
    ? 'A Locaweb recusou o acesso. Confira seu e-mail e sua senha.'
    : 'Não foi possível conectar à Locaweb. A credencial não foi gravada.');
  process.exitCode=1;
}
