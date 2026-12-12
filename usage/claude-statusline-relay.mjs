// Relay the original status line verbatim while saving only Claude quota windows.
import { spawn } from 'node:child_process';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join, extname, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';

const original = process.argv[2];
if (!original || !isAbsolute(original) || !['.js', '.mjs', '.cjs'].includes(extname(original))) {
  process.exitCode = 1;
} else {
  const originalRenderer = spawn(process.execPath, [original], {
    windowsHide: true, stdio: ['pipe', 'inherit', 'inherit'],
  });
  originalRenderer.stdin.on('error', () => {});
  originalRenderer.on('error', () => { process.exitCode = 1; });
  originalRenderer.on('exit', code => { process.exitCode = code ?? 1; });
  let chunks = [], size = 0;

  process.stdin.on('data', chunk => {
    size += chunk.length;
    if (size <= 262144) chunks.push(chunk);
    else chunks = [];
    if (!originalRenderer.stdin.destroyed && !originalRenderer.stdin.write(chunk)) {
      process.stdin.pause();
      originalRenderer.stdin.once('drain', () => process.stdin.resume());
      originalRenderer.stdin.once('close', () => process.stdin.resume());
    }
  });
  process.stdin.on('end', () => {
    originalRenderer.stdin.end();
    if (size <= 262144) persist(Buffer.concat(chunks).toString('utf8')).catch(() => {});
    chunks = [];
  });
}

async function persist(raw) {
  if (!process.env.LOCALAPPDATA) return;
  const rates = JSON.parse(raw)?.rate_limits;
  const now = Date.now();
  const snapshot = { observedAt: now };
  for (const [key, prop] of [['fiveHour', 'five_hour'], ['sevenDay', 'seven_day']]) {
    const w = rates?.[prop];
    if (Number.isFinite(w?.used_percentage) && w.used_percentage >= 0 && w.used_percentage <= 100 &&
        Number.isSafeInteger(w.resets_at) && w.resets_at * 1000 > now && w.resets_at * 1000 <= now + 32 * 86400000) {
      snapshot[key] = { usedPercentage: w.used_percentage, resetsAt: w.resets_at };
    }
  }
  if (!snapshot.fiveHour && !snapshot.sevenDay) return;
  const dir = join(process.env.LOCALAPPDATA, 'Iris');
  await mkdir(dir, { recursive: true });
  const temp = join(dir, 'claude-usage-' + randomUUID() + '.tmp');
  try {
    await writeFile(temp, JSON.stringify(snapshot), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    await rename(temp, join(dir, 'claude-usage.json'));
  } finally {
    await unlink(temp).catch(() => {});
  }
}
