/**
 * ZK9500 local device bridge — runs on the Windows PC with the scanner.
 * Browser on https://dragongym.kepsap.com talks to http://127.0.0.1:18787
 * for capture/progress; enroll/check-in data still goes to production API.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { access, mkdtemp, readFile, writeFile, appendFile } from 'node:fs/promises';
import { createWriteStream, existsSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.ZK9500_BRIDGE_PORT || 18787);
const HOST = process.env.ZK9500_BRIDGE_HOST || '127.0.0.1';
const DEFAULT_API = (process.env.ZK9500_BRIDGE_API_URL || 'https://dragongym.kepsap.com/api/v1').replace(/\/$/, '');
const ALLOWED_ORIGINS = (process.env.ZK9500_BRIDGE_CORS || 'https://dragongym.kepsap.com,http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:4173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const logPath = path.join(__dirname, 'bridge.log');

function log(line) {
  const msg = `[${new Date().toISOString()}] ${line}`;
  console.log(msg);
  appendFile(logPath, msg + '\n', 'utf8').catch(() => {});
}

function resolvePocExe() {
  const envPath = process.env.ZK9500_POC_EXE?.trim();
  const candidates = [
    ...(envPath ? [envPath] : []),
    path.join(__dirname, 'poc', 'Zk9500Poc.exe'),
    path.join(__dirname, '..', 'zk9500-poc', 'bin', 'Release', 'net8.0-windows', 'Zk9500Poc.exe'),
    path.join(__dirname, '..', 'zk9500-poc', 'bin', 'Debug', 'net8.0-windows', 'Zk9500Poc.exe'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

let progress = {
  active: false,
  completed: 0,
  total: 4,
  status: 'idle',
  updatedAt: new Date().toISOString(),
};

function setProgress( partial) {
  progress = { ...progress, ...partial, updatedAt: new Date().toISOString() };
}

function stripConsolePrefix(line) {
  const marker = '] ';
  const i = line.indexOf(marker);
  return i >= 0 ? line.slice(i + marker.length) : line;
}

function parseKeyValuePayload(line) {
  const payload = stripConsolePrefix(line).trim();
  const result = {};
  for (const token of payload.split('|')) {
    const sep = token.indexOf('=');
    if (sep <= 0) continue;
    result[token.slice(0, sep).trim()] = token.slice(sep + 1).trim();
  }
  return result;
}

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin)) return true;
  if (origin.startsWith('http://127.0.0.1') || origin.startsWith('http://localhost')) return true;
  if (origin.endsWith('.kepsap.com') || origin.includes('dragongym')) return true;
  return false;
}

/** CORS + Chrome Private Network Access (public HTTPS → 127.0.0.1). */
function applyCors(headers, origin, req) {
  if (!origin || !isAllowedOrigin(origin)) return;
  headers['Access-Control-Allow-Origin'] = origin;
  headers['Access-Control-Allow-Methods'] = 'GET,POST,OPTIONS';
  headers['Access-Control-Allow-Headers'] =
    req?.headers?.['access-control-request-headers'] || 'Content-Type, Authorization';
  headers['Access-Control-Max-Age'] = '86400';
  headers['Vary'] = 'Origin, Access-Control-Request-Headers';
  // Required for Chrome PNA preflight from https://dragongym.kepsap.com → localhost
  headers['Access-Control-Allow-Private-Network'] = 'true';
}

function sendJson(res, status, body, origin, req) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  applyCors(headers, origin, req);
  res.writeHead(status, headers);
  res.end(status === 204 ? '' : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

let captureTail = Promise.resolve();
let killCurrentCapture = null;

function preemptCurrentCapture() {
  if (!killCurrentCapture) return false;
  try {
    killCurrentCapture('replaced-by-newer-capture');
  } catch {}
  killCurrentCapture = null;
  return true;
}

function withLock(fn, { preempt = false } = {}) {
  if (preempt) preemptCurrentCapture();
  const prev = captureTail;
  let release;
  captureTail = new Promise((r) => {
    release = r;
  });
  return prev.then(() => fn()).finally(() => release());
}

async function captureOnce({ timeoutMs = 95000, enrollCount = 1, templates = [] }) {
  const exe = resolvePocExe();
  if (!exe) {
    const err = new Error('ไม่พบ Zk9500Poc.exe — ติดตั้ง bridge ให้ครบหรือตั้ง ZK9500_POC_EXE');
    err.code = 'FINGERPRINT_DEVICE_NOT_FOUND';
    err.statusCode = 500;
    throw err;
  }

  const runDirectory = await mkdtemp(path.join(os.tmpdir(), 'zk9500-bridge-'));
  const imagePath = path.join(runDirectory, 'fingerprint.png');
  const templatesPath = path.join(runDirectory, 'templates.tsv');
  if (templates.length > 0) {
    const lines = templates
      .filter((t) => t && t.templateData)
      .map((t) => {
        const id = Number(t.id) || 0;
        const raw = Buffer.from(String(t.templateData), 'base64').toString('utf8');
        return `${id}\t${raw}`;
      });
    await writeFile(templatesPath, lines.join('\n'), 'utf8');
  }

  const count = Math.max(1, Math.min(10, Math.round(Number(enrollCount) || 1)));
  setProgress({ active: true, completed: 0, total: count, status: 'waiting-for-finger' });

  const stdoutLines = [];
  const stderrLines = [];
  let progressCount = 0;

  return await new Promise((resolve, reject) => {
      const pocDir = path.dirname(exe);
      const child = spawn(exe, [], {
        cwd: pocDir,
        windowsHide: true,
        shell: false,
        env: {
          ...process.env,
          // Prefer DLLs next to the exe (interop + any native deps)
          PATH: `${pocDir}${path.delimiter}${process.env.PATH || ''}`,
          ZK9500_CAPTURE_IMAGE_PATH: imagePath,
          ZK9500_ENROLL_COUNT: String(count),
          ...(templates.length > 0 ? { ZK9500_IDENTIFY_TEMPLATES_PATH: templatesPath } : {}),
        },
      });

    let settled = false;
    const settle = (fn) => (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killCurrentCapture === killSelf) killCurrentCapture = null;
      fn(value);
    };
    const done = settle(resolve);
    const fail = settle(reject);
    const killSelf = (reason = 'aborted') => {
      try {
        child.kill();
      } catch {}
      const err = new Error(
        reason === 'replaced-by-newer-capture'
          ? 'คำขอสแกนก่อนหน้าถูกยกเลิกเพื่อเริ่มงานใหม่'
          : 'ยกเลิกการสแกนลายนิ้วมือ',
      );
      err.code = 'FINGERPRINT_CAPTURE_ABORTED';
      err.statusCode = 499;
      fail(err);
    };
    killCurrentCapture = killSelf;

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      const err = new Error(`รอสแกนลายนิ้วมือนานเกินไป (${timeoutMs}ms)`);
      err.code = 'FINGERPRINT_CAPTURE_TIMEOUT';
      err.statusCode = 504;
      fail(err);
    }, timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      for (const line of chunk.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        stdoutLines.push(trimmed);
        if (count > 1 && trimmed.includes('QUALITY|')) {
          const quality = Number(trimmed.match(/lastQuality=(\d+)/)?.[1] ?? 0);
          if (quality >= 70) {
            progressCount += 1;
            setProgress({
              active: true,
              completed: Math.min(progressCount, count),
              total: count,
              status: 'finger-captured',
            });
          }
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      for (const line of chunk.split(/\r?\n/)) {
        const t = line.trim();
        if (t) stderrLines.push(t);
      }
    });
    child.on('error', (error) => {
          const raw = error?.message || String(error);
          log(`spawn error exe=${exe} msg=${raw}`);
          let hint = raw;
          if (/spawn\s+unknown/i.test(raw) || /unknown/i.test(raw)) {
            hint =
              'spawn UNKNOWN (ZK-E10): ตรวจ .NET 8 Desktop Runtime x86, ZKFinger SDK 5.3 ActiveX, และลองดับเบิลคลิก poc\\Zk9500Poc.exe';
          } else if (/enoent/i.test(raw)) {
            hint = `ไม่พบไฟล์ exe: ${exe}`;
          } else if (/eacces|eperm/i.test(raw)) {
            hint = 'ถูกบล็อกสิทธิ์/แอนตี้ไวรัส ตอนเปิด Zk9500Poc.exe';
          }
          const err = new Error(`เริ่ม Zk9500Poc ไม่สำเร็จ: ${hint}`);
          err.code = 'FINGERPRINT_DEVICE_START_FAILED';
          err.statusCode = 500;
          err.details = [
            { field: 'exe', reason: exe },
            { field: 'cwd', reason: pocDir },
            { field: 'spawn', reason: raw },
          ];
          fail(err);
        });
    child.on('close', async (code) => {
      const resultLine = [...stdoutLines].reverse().find((l) => stripConsolePrefix(l).includes('RESULT|status='));
      if (!resultLine) {
        const err = new Error(`เครื่องสแกนปิดโดยไม่มีผลลัพธ์ (exit ${code ?? 'unknown'})`);
        err.code = 'FINGERPRINT_DEVICE_NO_RESULT';
        err.statusCode = 502;
        err.details = [
          { field: 'stdout', reason: stdoutLines.join(' || ') || 'empty' },
          { field: 'stderr', reason: stderrLines.join(' || ') || 'empty' },
        ];
        fail(err);
        return;
      }
      const payload = parseKeyValuePayload(resultLine);
      // Prefer the strongest positive identify hit (fid != -1), not merely the last line.
      // BeginEnroll emits identify on every sample; a later -1 must not wipe an earlier match.
      let identifyPayload = {};
      let bestIdentifyScore = -1;
      for (const line of stdoutLines) {
        const plain = stripConsolePrefix(line);
        if (!plain.includes('RESULT|status=ok|step=identify')) continue;
        const parsed = parseKeyValuePayload(line);
        const fid = parsed.fid;
        if (!fid || fid === '-1') continue;
        const score = Number(parsed.score ?? 0);
        if (score >= bestIdentifyScore) {
          bestIdentifyScore = score;
          identifyPayload = parsed;
        }
      }
      if (payload.status !== 'ok') {
        const err = new Error(payload.message || 'สแกนลายนิ้วมือไม่สำเร็จ');
        err.code = payload.code || 'FINGERPRINT_CAPTURE_FAILED';
        err.statusCode = payload.status === 'timeout' ? 504 : 500;
        fail(err);
        return;
      }
      const finalImagePath = payload.imagePath || imagePath;
      try {
        await access(finalImagePath);
        const image = await readFile(finalImagePath);
        setProgress({ active: false, completed: count, total: count, status: 'completed' });
        done({
          provider: 'zk9500-bridge',
          capturedAt: new Date().toISOString(),
          quality: payload.quality !== undefined ? Number(payload.quality) : null,
          templateSize: Number(payload.templateSize ?? 0),
          templateType: payload.templateType ?? 'unknown',
          templateData: payload.templateData ?? '',
          imagePath: finalImagePath,
          imageDataUrl: `data:image/png;base64,${image.toString('base64')}`,
          identifiedMemberId: identifyPayload.fid && identifyPayload.fid !== '-1' ? identifyPayload.fid : null,
          matchScore: identifyPayload.score ? Number(identifyPayload.score) : null,
        });
      } catch (e) {
        const err = new Error(`อ่านภาพลายนิ้วมือไม่สำเร็จ: ${e instanceof Error ? e.message : 'unknown'}`);
        err.code = 'FINGERPRINT_IMAGE_READ_FAILED';
        err.statusCode = 500;
        fail(err);
      }
    });
  });
}

async function identifyCapturedTemplateOnly(templateDataB64, templates) {
  const exe = resolvePocExe();
  if (!exe || !templateDataB64 || !Array.isArray(templates) || templates.length === 0) return null;

  const runDirectory = await mkdtemp(path.join(os.tmpdir(), 'zk9500-identify-'));
  const templatesPath = path.join(runDirectory, 'templates.tsv');
  const probePath = path.join(runDirectory, 'probe.txt');
  const lines = templates
    .filter((t) => t && t.templateData)
    .map((t) => {
      const id = Number(t.id) || 0;
      const raw = Buffer.from(String(t.templateData), 'base64').toString('utf8');
      return `${id}\t${raw}`;
    });
  if (lines.length === 0) return null;
  await writeFile(templatesPath, lines.join('\n'), 'utf8');
  const probeRaw = Buffer.from(String(templateDataB64), 'base64').toString('utf8');
  await writeFile(probePath, probeRaw, 'utf8');

  const pocDir = path.dirname(exe);
  const stdoutLines = [];
  await new Promise((resolve, reject) => {
    const child = spawn(exe, [], {
      cwd: pocDir,
      windowsHide: true,
      shell: false,
      env: {
        ...process.env,
        PATH: `${pocDir}${path.delimiter}${process.env.PATH || ''}`,
        ZK9500_IDENTIFY_TEMPLATES_PATH: templatesPath,
        ZK9500_PROBE_TEMPLATE_PATH: probePath,
      },
    });
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      reject(Object.assign(new Error('identify-only timeout'), { code: 'FINGERPRINT_IDENTIFY_TIMEOUT', statusCode: 504 }));
    }, 20000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      for (const line of chunk.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed) stdoutLines.push(trimmed);
      }
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve();
    });
  });

  let best = null;
  let bestScore = -1;
  for (const line of stdoutLines) {
    const plain = stripConsolePrefix(line);
    if (!plain.includes('RESULT|status=ok|step=identify')) continue;
    const parsed = parseKeyValuePayload(line);
    if (!parsed.fid || parsed.fid === '-1') continue;
    const score = Number(parsed.score ?? 0);
    if (score >= bestScore) {
      bestScore = score;
      best = parsed;
    }
  }
  return best;
}

async function handleCapture(req, res, origin, body) {
  try {
    const timeoutMs = Number(body.timeoutMs) > 0 ? Number(body.timeoutMs) : 95000;
    const enrollCount = Number(body.enrollCount) >= 1 && Number(body.enrollCount) <= 10 ? Number(body.enrollCount) : 1;
    let templates = Array.isArray(body.templates) ? body.templates : [];
    // Enrollment must identify against existing templates to block duplicates.
    if (templates.length === 0) {
      try {
        templates = await fetchIdentifyTemplates();
        log(`capture auto-loaded templates=${templates.length}`);
      } catch (error) {
        log(`capture template fetch failed: ${error instanceof Error ? error.message : 'unknown'}`);
        templates = [];
      }
    }
    // Multi-sample enroll: do N separate BeginCapture passes (enrollCount=1).
    // Current Zk9500Poc BeginEnroll path does not reliably identify duplicates;
    // BeginCapture does (same path as check-in). Keep best quality + best identify.
    const captured = await withLock(async () => {
      if (enrollCount <= 1) {
        return captureOnce({ timeoutMs, enrollCount: 1, templates });
      }

      const perTryTimeout = Math.max(15000, Math.floor(timeoutMs / enrollCount));
      let best = null;
      let bestQuality = -1;
      let bestIdentifyFid = null;
      let bestIdentifyScore = -1;

      setProgress({ active: true, completed: 0, total: enrollCount, status: 'waiting-for-finger' });
      for (let i = 0; i < enrollCount; i += 1) {
        log(`capture multi-sample ${i + 1}/${enrollCount}`);
        const sample = await captureOnce({ timeoutMs: perTryTimeout, enrollCount: 1, templates });
        const quality = Number(sample.quality ?? 0);
        if (!best || quality >= bestQuality) {
          best = sample;
          bestQuality = quality;
        }
        const fid = sample.identifiedMemberId;
        const score = Number(sample.matchScore ?? 0);
        if (fid && fid !== '-1' && score >= bestIdentifyScore) {
          bestIdentifyFid = fid;
          bestIdentifyScore = score;
        }
        setProgress({
          active: true,
          completed: i + 1,
          total: enrollCount,
          status: i + 1 >= enrollCount ? 'completed' : 'finger-captured',
        });
      }

      if (!best) {
        const err = new Error('ไม่สามารถเก็บลายนิ้วมือได้');
        err.code = 'FINGERPRINT_CAPTURE_FAILED';
        err.statusCode = 500;
        throw err;
      }

      return {
        ...best,
        identifiedMemberId: bestIdentifyFid ?? best.identifiedMemberId ?? null,
        matchScore: bestIdentifyFid != null ? bestIdentifyScore : best.matchScore ?? null,
      };
    }, { preempt: true });

    let identifyFid = captured.identifiedMemberId;
    let identifyScore = captured.matchScore;
    // Fallback: probe final template offline if live identify missed (needs newer PoC).
    if ((!identifyFid || identifyFid === '-1') && captured.templateData && templates.length > 0) {
      try {
        const probed = await withLock(() => identifyCapturedTemplateOnly(captured.templateData, templates), { preempt: true });
        if (probed?.fid && probed.fid !== '-1') {
          identifyFid = probed.fid;
          identifyScore = probed.score ? Number(probed.score) : identifyScore;
          log(`capture post-identify hit fid=${identifyFid} score=${identifyScore}`);
        } else {
          log('capture post-identify no match');
        }
      } catch (error) {
        log(`capture post-identify failed: ${error instanceof Error ? error.message : 'unknown'}`);
      }
    }

    const matched = identifyFid ? templates.find((t) => String(t.id) === String(identifyFid)) : null;
    const data = {
      ...captured,
      matchScore: identifyScore ?? captured.matchScore ?? null,
      identifiedEnrollmentId: matched ? Number(matched.id) : identifyFid ? Number(identifyFid) || null : null,
      identifiedMemberId: matched?.memberId ?? null,
      identifiedMemberCode: matched?.memberCode ?? null,
      identifiedMemberName: matched?.memberName ?? null,
      identifiedFingerName: matched?.fingerName ?? null,
    };
    sendJson(res, 200, { data }, origin, req);
  } catch (error) {
    setProgress({ active: false, status: 'error' });
    sendJson(
      res,
      error.statusCode || 500,
      {
        error: {
          code: error.code || 'FINGERPRINT_DEVICE_ERROR',
          message: error.message || 'device error',
          details: error.details || [],
          requestId: randomUUID(),
        },
      },
      origin,
      req,
    );
  }
}

async function fetchIdentifyTemplates() {
  const headers = { Accept: 'application/json' };
  const token = process.env.FINGERPRINT_DEVICE_BRIDGE_TOKEN?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;

  const url = `${DEFAULT_API}/fingerprints/device/identify-templates`;
  const response = await fetch(url, { headers, cache: 'no-store' });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const err = new Error(payload?.error?.message || `โหลด template จาก API ไม่สำเร็จ (${response.status})`);
    err.code = payload?.error?.code || 'FINGERPRINT_TEMPLATE_FETCH_FAILED';
    err.statusCode = response.status >= 400 ? response.status : 502;
    throw err;
  }
  const list = Array.isArray(payload?.data) ? payload.data : [];
  return list.filter((t) => t && t.templateData && t.memberId != null && t.id != null);
}

async function checkInRecognizedMember(memberId, matchScore) {
  const response = await fetch(`${DEFAULT_API}/fingerprints/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ fingerprintToken: memberId }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const err = new Error(payload?.error?.message || `เช็กอินที่ API ไม่สำเร็จ (${response.status})`);
    err.code = payload?.error?.code || 'CHECKIN_NOT_ALLOWED';
    err.statusCode = response.status >= 400 ? response.status : 502;
    throw err;
  }
  return {
    data: payload?.data ?? null,
    checkIn: payload?.checkIn ?? null,
    preview: payload?.preview ?? null,
    matchScore: matchScore ?? null,
  };
}

async function handleScan(req, res, origin, body) {
  try {
    const timeoutMs = Number(body.timeoutMs) > 0 ? Number(body.timeoutMs) : 95000;
    const templates = await fetchIdentifyTemplates();
    if (templates.length === 0) {
      sendJson(
        res,
        409,
        {
          error: {
            code: 'NO_FINGERPRINT_TEMPLATES',
            message: 'ยังไม่มีลายนิ้วมือที่ลงทะเบียนในระบบ',
            details: [],
            requestId: randomUUID(),
          },
        },
        origin,
        req,
      );
      return;
    }

    log(`scan templates=${templates.length} timeoutMs=${timeoutMs}`);
    const capture = await withLock(() =>
      captureOnce({
        timeoutMs,
        enrollCount: 1,
        templates: templates.map((t) => ({
          id: t.id,
          memberId: t.memberId,
          templateData: t.templateData,
        })),
      }),
    );

    if (!capture.identifiedMemberId) {
      sendJson(
        res,
        404,
        {
          error: {
            code: 'FINGERPRINT_NOT_RECOGNIZED',
            message: 'ไม่พบลายนิ้วมือที่ตรงกันในระบบ',
            details: [],
            requestId: randomUUID(),
          },
        },
        origin,
        req,
      );
      return;
    }

    const matched = templates.find((t) => String(t.id) === String(capture.identifiedMemberId));
    if (!matched) {
      sendJson(
        res,
        404,
        {
          error: {
            code: 'FINGERPRINT_MAPPING_NOT_FOUND',
            message: 'ไม่พบข้อมูลการจับคู่ลายนิ้วมือในระบบ',
            details: [],
            requestId: randomUUID(),
          },
        },
        origin,
        req,
      );
      return;
    }

    const result = await checkInRecognizedMember(matched.memberId, capture.matchScore);
    sendJson(res, 201, result, origin, req);
  } catch (error) {
    setProgress({ active: false, status: 'error' });
    sendJson(
      res,
      error.statusCode || 500,
      {
        error: {
          code: error.code || 'FINGERPRINT_DEVICE_ERROR',
          message: error.message || 'device error',
          details: error.details || [],
          requestId: randomUUID(),
        },
      },
      origin,
      req,
    );
  }
}

const server = createServer(async (req, res) => {
  const origin = req.headers.origin || '';
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const p = url.pathname.replace(/\/+$/, '') || '/';

  if (req.method === 'OPTIONS') {
    // Answer PNA + CORS preflight before any real capture work.
    sendJson(res, 204, {}, origin, req);
    return;
  }

  if (req.method === 'GET' && (p === '/api/health' || p === '/health')) {
    const exe = resolvePocExe();
    sendJson(
      res,
      200,
      {
        status: 'ok',
        service: 'zk9500-bridge',
        pocExe: exe ? path.basename(exe) : null,
        pocFound: Boolean(exe),
        apiUrl: DEFAULT_API,
        port: PORT,
      },
      origin,
      req,
    );
    return;
  }

  if (req.method === 'GET' && p === '/api/v1/fingerprints/device/progress') {
    sendJson(res, 200, { data: progress }, origin, req);
    return;
  }

  if (req.method === 'POST' && (p === '/api/v1/fingerprints/device/capture' || p === '/api/v1/fingerprints/device/raw-capture')) {
    let body = {};
    try {
      body = await readBody(req);
    } catch {
      sendJson(res, 400, { error: { code: 'INVALID_JSON', message: 'body ต้องเป็น JSON', details: [], requestId: randomUUID() } }, origin, req);
      return;
    }
    log(`capture enrollCount=${body.enrollCount ?? 1} timeoutMs=${body.timeoutMs ?? 95000}`);
    await handleCapture(req, res, origin, body);
    return;
  }

  if (req.method === 'POST' && p === '/api/v1/fingerprints/device/scan') {
    let body = {};
    try {
      body = await readBody(req);
    } catch {
      sendJson(res, 400, { error: { code: 'INVALID_JSON', message: 'body ต้องเป็น JSON', details: [], requestId: randomUUID() } }, origin, req);
      return;
    }
    log(`scan timeoutMs=${body.timeoutMs ?? 95000}`);
    await handleScan(req, res, origin, body);
    return;
  }

  sendJson(res, 404, { error: { code: 'NOT_FOUND', message: `ไม่พบ ${p}`, details: [], requestId: randomUUID() } }, origin, req);
});

server.listen(PORT, HOST, () => {
  const exe = resolvePocExe();
  log(`ZK9500 bridge listening on http://${HOST}:${PORT}`);
  log(`poc=${exe || 'NOT FOUND'} api=${DEFAULT_API}`);
});

server.on('error', (err) => {
  log(`server error: ${err.message}`);
  process.exit(1);
});
