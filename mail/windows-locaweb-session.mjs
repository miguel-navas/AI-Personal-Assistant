import { spawn } from 'node:child_process';
import { readFile, mkdir, writeFile, rename, unlink } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { randomUUID } from 'node:crypto';

function locations() {
  if (process.platform !== 'win32' || !isAbsolute(process.env.LOCALAPPDATA ?? ''))
    throw new Error('windows_profile_required');
  const directory = join(process.env.LOCALAPPDATA, 'Iris');
  return { directory, path:join(directory,'locaweb-mail.dpapi.json') };
}

export function validateEnvelope(value) {
  if (typeof value?.address !== 'string' || !/^[^@\s\x00-\x1f\x7f]{1,160}@[A-Za-z0-9.-]{1,80}\.[A-Za-z]{2,20}$/.test(value.address) ||
      typeof value?.sealed !== 'string' || !/^(?:[0-9a-fA-F]{2}){20,8192}$/.test(value.sealed))
    throw new Error('invalid_local_credential');
  return { address:value.address, sealed:value.sealed };
}

async function readEnvelope() {
  const { path } = locations();
  try {
    const bytes = await readFile(path);
    if (bytes.length > 17000) throw new Error('invalid_local_credential');
    return validateEnvelope(JSON.parse(bytes.toString('utf8')));
  } catch (e) {
    if (e?.code === 'ENOENT') return null;
    throw new Error('invalid_local_credential');
  }
}

export async function locawebAddress() {
  return (await readEnvelope())?.address;
}

function decrypt(sealed, signal) {
  const executable = join(process.env.SystemRoot ?? 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const command = '$ErrorActionPreference="Stop"; Add-Type -AssemblyName System.Security; '+
    '$hex=[Console]::In.ReadToEnd().Trim(); $bytes=New-Object byte[] ($hex.Length/2); '+
    'for($i=0;$i -lt $bytes.Length;$i++){$bytes[$i]=[Convert]::ToByte($hex.Substring($i*2,2),16)}; '+
    '$plain=[Security.Cryptography.ProtectedData]::Unprotect($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); '+
    'try {[Console]::Out.Write([Convert]::ToBase64String($plain))} '+
    'finally {[Array]::Clear($plain,0,$plain.Length)}';
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,['-NoProfile','-NonInteractive','-Command',command],{
      stdio:['pipe','pipe','ignore'],windowsHide:true,timeout:6000,signal,
    });
    let result='';
    const fail=()=>reject(new Error('invalid_local_credential'));
    child.stdout.setEncoding('ascii');
    child.stdout.on('data',part=>{result+=part;if(result.length>8192){child.kill();fail();}});
    child.on('error',fail);
    child.stdin.on('error',fail);
    child.on('close',code=>{
      if(code !== 0 || !/^[A-Za-z0-9+/]+=*$/.test(result)){fail();return;}
      const buffer=Buffer.from(result,'base64');
      const password=buffer.toString('utf16le');
      buffer.fill(0);
      if(!password || password.length>1024){fail();return;}
      resolve(password);
    });
    child.stdin.end(sealed);
  });
}

export async function credentialFor(envelope, signal) {
  const { address, sealed } = validateEnvelope(envelope);
  return { user:address, password:await decrypt(sealed,signal) };
}

export async function getLocawebCredential({signal}={}) {
  const envelope = await readEnvelope();
  return envelope ? credentialFor(envelope,signal) : null;
}

export async function saveLocawebEnvelope(envelope) {
  const safe = validateEnvelope(envelope);
  const { directory, path } = locations();
  await mkdir(directory,{recursive:true});
  const temp=join(directory,'locaweb-'+randomUUID()+'.tmp');
  try {
    await writeFile(temp,JSON.stringify(safe),{flag:'wx'});
    await rename(temp,path);
  } finally {
    await unlink(temp).catch(()=>{});
  }
}
