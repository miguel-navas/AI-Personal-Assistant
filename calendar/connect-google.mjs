import { readFile, stat } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { isAbsolute, join } from 'node:path';
import { desktopClient, authorizeDesktop } from './google-oauth.mjs';
import { createGoogleCalendarProvider } from './google-calendar.mjs';
import { saveWindowsSession } from './windows-calendar-session.mjs';

const labels = {
  invalid_desktop_client: 'Use o JSON de um cliente OAuth do tipo Aplicativo para computador.',
  authorization_denied: 'O acesso não foi autorizado no Google.',
  authorization_timeout: 'A autorização expirou. Inicie novamente quando estiver com o navegador pronto.',
  authorization_expired: 'O Google não aceitou esta autorização. Confira o cliente OAuth e o usuário de teste.',
  windows_protection_failed: 'O Windows não conseguiu proteger a sessão. Nenhuma credencial foi exibida.',
};
function openDefaultBrowser(url) {
  return new Promise((resolve,reject) => {
    const runner = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'rundll32.exe');
    const child = spawn(runner, ['url.dll,FileProtocolHandler', url.href], {
      stdio:'ignore', windowsHide:true,
    });
    child.once('error',reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}
try {
  const file = process.argv[2];
  if (process.platform !== 'win32' || process.argv.length !== 3 || !isAbsolute(file) ||
      !file.toLowerCase().endsWith('.json')) throw new Error('invalid_desktop_client');
  const meta = await stat(file);
  if (!meta.isFile() || meta.size > 32768) throw new Error('invalid_desktop_client');
  const client = desktopClient(JSON.parse(await readFile(file, 'utf8')));
  console.log('Selecione sua conta e autorize somente a leitura do Google Calendar no navegador.');
  const result = await authorizeDesktop(client, openDefaultBrowser);
  // Verify the scope against the Calendar API without printing any event.
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  await createGoogleCalendarProvider({getAccessToken: async () => result.access_token})
    .listEvents({ start: today.toISOString(), end: end.toISOString() });
  await saveWindowsSession(client, result.refresh_token);
  console.log('Google Calendar conectado em modo leitura. Nenhum compromisso foi exibido aqui.');
} catch (error) {
  console.error(labels[error?.message] ?? 'Não foi possível conectar ao Google Calendar. Nenhuma credencial foi exibida.');
  process.exitCode = 1;
}
