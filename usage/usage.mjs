import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

const cadence = 5 * 60_000;
const MAX_CLAUDE_AGE = 30 * 60_000;
const finite = (value, max) => Number.isFinite(value) && value >= 0 && value <= max;
const tokens = (n) => Number.isSafeInteger(n) && n >= 0 ? n : null;

export function limit(percent, seconds, now) {
  if (!finite(percent, 100) || !Number.isSafeInteger(seconds) || seconds * 1000 <= now || seconds * 1000 > now + 32 * 86400000) return null;
  return { percent, reset: seconds * 1000 };
}

export function codexUsage(rates, activity, now) {
  const bucket = rates?.rateLimitsByLimitId?.codex ?? rates?.rateLimits;
  const windows = (!bucket?.limitId || bucket.limitId === 'codex') ? [bucket?.primary, bucket?.secondary].flatMap((w) => {
    const v = limit(w?.usedPercent, w?.resetsAt, now);
    return v && Number.isInteger(w.windowDurationMins) && w.windowDurationMins > 0 && w.windowDurationMins <= 44640
      ? [{ ...v, minutes: w.windowDurationMins }] : [];
  }) : [];
  const daily = (Array.isArray(activity?.dailyUsageBuckets) ? activity.dailyUsageBuckets : [])
    .filter(d => typeof d?.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.startDate) && tokens(d.tokens) !== null)
    .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  if (!windows.length && !daily) return null;
  return { observedAt: now, windows, daily: daily ? { date: daily.startDate, tokens: daily.tokens } : null };
}

export function claudeUsage(snapshot, now) {
  if (!Number.isSafeInteger(snapshot?.observedAt) || snapshot.observedAt > now || now - snapshot.observedAt > MAX_CLAUDE_AGE) return null;
  const windows = [[300, snapshot.fiveHour], [10080, snapshot.sevenDay]].flatMap(([minutes, w]) => {
    const v = limit(w?.usedPercentage, w?.resetsAt, now);
    return v ? [{ ...v, minutes }] : [];
  });
  return windows.length ? { observedAt: snapshot.observedAt, windows, daily: null } : null;
}

async function readClaude(file) {
  if (!file) return null;
  const info = await stat(file);
  if (!info.isFile() || info.size > 2048) return null;
  return JSON.parse(await readFile(file, 'utf8'));
}

async function queryCodex(exe, now) {
  if (!exe || !(await stat(exe)).isFile()) return null;
  return new Promise((resolve) => {
    const child = spawn(exe, ['app-server', '--listen', 'stdio://'], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    });
    const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const results = new Map();
    const timer = setTimeout(() => finish(false), 8000);
    let finished = false, seen = 0;
    function finish(ok) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      rl.close();
      child.kill();
      resolve(ok ? codexUsage(results.get(2), results.get(3), now) : null);
    }
    const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
    child.on('error', () => finish(false));
    child.on('exit', () => finish(results.size > 0));
    child.stdin.on('error', () => finish(false));
    child.stdout.on('error', () => finish(false));
    child.stdout.on('data', chunk => { seen += chunk.length; if (seen > 1024 * 1024) finish(false); });
    rl.on('line', (line) => {
      if (finished) return;
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (msg?.id === 1 && msg.result) {
        send({ method: 'initialized' });
        send({ id: 2, method: 'account/rateLimits/read' });
        send({ id: 3, method: 'account/usage/read' });
      } else if (msg?.id === 2 || msg?.id === 3) {
        results.set(msg.id, msg.result);
        if (results.size === 2) finish(true);
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'iris_usage', version: '1.0.0' } } });
  });
}

export function createUsageReader({
  clock = Date.now,
  codex = process.platform === 'win32' && process.env.APPDATA
    ? join(process.env.APPDATA, 'npm', 'node_modules', '@openai', 'codex', 'node_modules', '@openai', 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe') : null,
  claude = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Iris', 'claude-usage.json') : null,
  query = queryCodex,
  read = readClaude,
} = {}) {
  let next = -Infinity, cached = null, pending;
  return async () => {
    const now = clock();
    if (now >= next && !pending) {
      next = now + cadence;
      pending = Promise.resolve().then(() => query(codex, now)).then((value) => { cached = value; }, () => { cached = null; }).finally(() => { pending = null; });
    }
    const [snapshot] = await Promise.all([Promise.resolve().then(() => read(claude)).catch(() => null), pending]);
    return { chatgpt: cached && { ...cached, windows: cached.windows.filter(w => w.reset > now) }, claude: claudeUsage(snapshot, now) };
  };
}
