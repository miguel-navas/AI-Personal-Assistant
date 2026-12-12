import { readFile, stat } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { isAbsolute, join } from 'node:path';
import { desktopClient, authorizeDesktop } from '../calendar/google-oauth.mjs';
import { saveWindowsSession } from '../calendar/windows-calendar-session.mjs';
import { createGmailMetadataProvider, GMAIL_METADATA_SCOPE } from './gmail-metadata.mjs';

const messages = {
  authorization_timeout: 'A autorização do Gmail expirou. Abra uma nova solicitação.',
  authorization_denied: 'A autorização do Gmail não foi concedida.',
  access_denied: 'O Gmail recusou a consulta. Confira se a API está ativa e a conta foi autorizada.',
  invalid_token_response: 'O Google não confirmou somente o acesso aos cabeçalhos. A sessão não foi salva.',
};
function openBrowser(url) {
  return new Promise((resolve, reject) => {
    const program = join(process.env.SystemRoot ?? 'C:\\Windows','System32','rundll32.exe');
    const child = spawn(program, ['url.dll,FileProtocolHandler', url.href], { stdio:'ignore', windowsHide:true });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}
try {
  const file = process.argv[2];
  if (process.platform !== 'win32' || process.argv.length !== 3 || !isAbsolute(file) || !/\.json$/i.test(file))
    throw new Error('invalid_desktop_client');
  const fileInfo = await stat(file);
  if (!fileInfo.isFile() || fileInfo.size > 32768) throw new Error('invalid_desktop_client');
  const client = desktopClient(JSON.parse(await readFile(file, 'utf8')));
  console.log('Autorize apenas os cabeçalhos do Gmail no navegador.');
  const result = await authorizeDesktop(client, openBrowser, { scope: GMAIL_METADATA_SCOPE });
  await createGmailMetadataProvider({ getAccessToken: async () => result.access_token }).listInbox();
  await saveWindowsSession(client, result.refresh_token, 'gmail');
  console.log('Gmail conectado. Nenhum remetente, assunto ou data foi exibido aqui.');
} catch (error) {
  console.error(messages[error?.code ?? error?.message] ?? 'Não foi possível concluir a conexão do Gmail.');
  process.exitCode = 1;
}
