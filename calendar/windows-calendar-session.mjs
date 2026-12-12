import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { desktopClient, tokenRequest } from './google-oauth.mjs';

import { GMAIL_METADATA_SCOPE } from '../mail/gmail-metadata.mjs';
import { GOOGLE_CALENDAR_SCOPE } from './google-calendar.mjs';

function profileFile(service) {
  if (process.platform !== 'win32' || !isAbsolute(process.env.LOCALAPPDATA ?? ''))
    throw new Error('windows_profile_required');
  const root = join(process.env.LOCALAPPDATA, 'Iris');
  const filenames = { calendar: 'google-calendar-session.dpapi', gmail: 'gmail-metadata-session.dpapi' };
  if (!Object.hasOwn(filenames, service)) throw new Error('invalid_service');
  return { root, session: join(root, filenames[service]) };
}

function runDpapi(protect, data) {
  const operation = protect ? 'Protect' : 'Unprotect';
  const script = '$ErrorActionPreference="Stop"; Add-Type -AssemblyName System.Security; ' +
    '$data=[Convert]::FromBase64String([Console]::In.ReadToEnd()); ' +
    '$result=[Security.Cryptography.ProtectedData]::' + operation +
    '($data,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); ' +
    '[Console]::Out.Write([Convert]::ToBase64String($result))';
  return new Promise((resolve, reject) => {
    const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const child = spawn(ps, ['-NoProfile', '-NonInteractive', '-Command', script], {
      stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, timeout: 10000,
    });
    let output = '';
    const failure = () => reject(new Error('windows_protection_failed'));
    child.stdout.setEncoding('ascii');
    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (output.length > 65536) { failure(); child.kill(); }
    });
    child.on('error', failure);
    child.stdin.on('error', failure);
    child.on('close', (code) => {
      if (code === 0 && /^[A-Za-z0-9+/]+=*$/.test(output)) resolve(Buffer.from(output, 'base64'));
      else failure();
    });
    child.stdin.end(data.toString('base64'));
  });
}

export async function saveWindowsSession(client, refreshToken, service = 'calendar') {
  const { root, session } = profileFile(service);
  const encrypted = await runDpapi(true, Buffer.from(JSON.stringify({ client, refreshToken })));
  await mkdir(root, { recursive:true });
  const temp = join(root, 'calendar-' + randomUUID() + '.tmp');
  await writeFile(temp, encrypted, { flag:'wx' });
  await rename(temp, session);
}

export function windowsAccessToken(service = 'calendar') {
  let cache, pending;
  return async function getAccessToken() {
    if (cache && cache.expiresAt > Date.now() + 60000) return cache.token;
    if (!pending) pending = (async () => {
      const { session } = profileFile(service);
      let encrypted;
      try { encrypted = await readFile(session); } catch (e) {
        if (e?.code === 'ENOENT') return null;
        throw new Error('windows_session_unavailable');
      }
      if (encrypted.length > 32768) throw new Error('windows_session_unavailable');
      const value = JSON.parse((await runDpapi(false, encrypted)).toString('utf8'));
      const client = desktopClient({ installed:value.client });
      if (typeof value.refreshToken !== 'string' || !/^[A-Za-z0-9._~+/=-]{1,8192}$/.test(value.refreshToken))
        throw new Error('windows_session_unavailable');
      const result = await tokenRequest(client, { grant_type:'refresh_token', refresh_token:value.refreshToken },
        { scope: service === 'gmail' ? GMAIL_METADATA_SCOPE : GOOGLE_CALENDAR_SCOPE });
      cache = { expiresAt: Date.now() + result.expires_in * 1000, token: result.access_token };
      return cache.token;
    })().finally(() => { pending = undefined; });
    return pending;
  };
}
