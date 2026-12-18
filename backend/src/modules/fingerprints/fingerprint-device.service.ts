import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { access, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface LiveFingerprintCaptureResult {
  provider: 'zk9500-poc';
  capturedAt: string;
  quality: number | null;
  templateSize: number;
  templateType: string;
  templateData: string;
  imagePath: string;
  imageDataUrl: string;
  identifiedMemberId: string | null;
  matchScore: number | null;
}

export type FingerprintTemplateCandidate = {
  id: number;
  memberId: string;
  templateData: string;
};

export class FingerprintDeviceError extends Error {
  constructor(
    message: string,
    public readonly code = 'FINGERPRINT_DEVICE_ERROR',
    public readonly statusCode = 500,
    public readonly details: Array<{ field: string; reason: string }> = [],
  ) {
    super(message);
    this.name = 'FingerprintDeviceError';
  }
}

function getDeviceBridgeBaseUrl(): string | null {
  const raw = process.env.FINGERPRINT_DEVICE_BRIDGE_URL?.trim();
  if (!raw) return null;
  return raw.replace(/\/$/, '');
}

async function resolveExecutablePath(): Promise<string> {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  // backend/src/modules/fingerprints → backend/
  const backendRoot = path.resolve(moduleDir, '../../..');
  const envPath = process.env.ZK9500_POC_EXE?.trim();

  const candidates = [
    ...(envPath ? [envPath] : []),
    path.resolve(process.cwd(), 'tools', 'zk9500-poc', 'bin', 'Release', 'net8.0-windows', 'Zk9500Poc.exe'),
    path.resolve(process.cwd(), 'backend', 'tools', 'zk9500-poc', 'bin', 'Release', 'net8.0-windows', 'Zk9500Poc.exe'),
    path.resolve(backendRoot, 'tools', 'zk9500-poc', 'bin', 'Release', 'net8.0-windows', 'Zk9500Poc.exe'),
    path.resolve(backendRoot, 'tools', 'zk9500-poc', 'bin', 'Debug', 'net8.0-windows', 'Zk9500Poc.exe'),
  ];

  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try the next location.
    }
  }

  throw new FingerprintDeviceError(
    'ไม่พบโปรแกรม ZK9500 บนเซิร์ฟเวอร์นี้ — เครื่องสแกนต้องรันบน Windows ที่เสียบ ZK9500 (ตั้ง FINGERPRINT_DEVICE_BRIDGE_URL ชี้ไปเครื่องนั้น)',
    'FINGERPRINT_DEVICE_NOT_FOUND',
    500,
    [
      {
        field: 'executablePath',
        reason: candidates.join(' | '),
      },
    ],
  );
}

async function captureViaBridge(
  timeoutMs: number,
  signal: AbortSignal | undefined,
  templates: FingerprintTemplateCandidate[],
  enrollCount: number,
): Promise<LiveFingerprintCaptureResult> {
  const base = getDeviceBridgeBaseUrl();
  if (!base) {
    throw new FingerprintDeviceError('Fingerprint device bridge is not configured', 'FINGERPRINT_DEVICE_BRIDGE_MISSING', 500);
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = process.env.FINGERPRINT_DEVICE_BRIDGE_TOKEN?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    const init: RequestInit = {
      method: 'POST',
      headers,
      body: JSON.stringify({ timeoutMs, enrollCount, templates }),
    };
    if (signal) init.signal = signal;
    response = await fetch(`${base}/fingerprints/device/raw-capture`, init);
  } catch (error) {
    throw new FingerprintDeviceError(
      `เชื่อมต่อเครื่องสแกนไม่สำเร็จ: ${error instanceof Error ? error.message : 'unknown error'}`,
      'FINGERPRINT_DEVICE_BRIDGE_UNREACHABLE',
      502,
      [{ field: 'bridgeUrl', reason: base }],
    );
  }

  const payload = (await response.json().catch(() => null)) as
    | { data?: LiveFingerprintCaptureResult; error?: { code?: string; message?: string; details?: Array<{ field: string; reason: string }> } }
    | null;

  if (!response.ok) {
    throw new FingerprintDeviceError(
      payload?.error?.message ?? `Fingerprint device bridge failed (${response.status})`,
      payload?.error?.code ?? 'FINGERPRINT_DEVICE_BRIDGE_ERROR',
      response.status >= 400 && response.status < 600 ? response.status : 502,
      payload?.error?.details ?? [],
    );
  }

  if (!payload?.data?.templateData) {
    throw new FingerprintDeviceError('Fingerprint device bridge returned an empty capture', 'FINGERPRINT_DEVICE_BRIDGE_EMPTY', 502);
  }

  return payload.data;
}

export async function fetchBridgeFingerprintProgress(): Promise<{ completed: number; total: number; active: boolean; status: string; updatedAt: string } | null> {
  const base = getDeviceBridgeBaseUrl();
  if (!base) return null;

  const headers: Record<string, string> = {};
  const token = process.env.FINGERPRINT_DEVICE_BRIDGE_TOKEN?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const response = await fetch(`${base}/fingerprints/device/progress`, { headers });
    if (!response.ok) return null;
    const payload = (await response.json().catch(() => null)) as { data?: { completed: number; total: number; active: boolean; status: string; updatedAt: string } } | null;
    return payload?.data ?? null;
  } catch {
    return null;
  }
}

function stripConsolePrefix(line: string): string {
  const marker = '] ';
  const markerIndex = line.indexOf(marker);
  return markerIndex >= 0 ? line.slice(markerIndex + marker.length) : line;
}

function parseKeyValuePayload(line: string): Record<string, string> {
  const payload = stripConsolePrefix(line).trim();
  const result: Record<string, string> = {};

  for (const token of payload.split('|')) {
    const separatorIndex = token.indexOf('=');
    if (separatorIndex <= 0) continue;
    const key = token.slice(0, separatorIndex).trim();
    const value = token.slice(separatorIndex + 1).trim();
    if (key) result[key] = value;
  }

  return result;
}

interface PendingCapture {
  resolve: (value: LiveFingerprintCaptureResult) => void;
  reject: (error: FingerprintDeviceError) => void;
  timeoutHandle: ReturnType<typeof setTimeout>;
  signal: AbortSignal | undefined;
  onAbort: () => void;
}

// ถ้าเครื่องอ่านจับลายนิ้วมือได้ตอนที่ยังไม่มีคำขอรอผลอยู่ (เช่น หน้าจอกำลังโชว์การ์ดผล
// หรือหน้าต่างไม่ได้โฟกัส) ให้เก็บผลไว้แล้วส่งให้คำขอถัดไปแทนการทิ้ง
const MAX_BUFFERED_CAPTURE_AGE_MS = 30_000;

class PersistentFingerprintSession {
  private readonly child: ChildProcessWithoutNullStreams;
  private identifyPayload: Record<string, string> = {};
  private active = false;
  private dead = false;
  private deadReason = '';
  private deadCode = 'FINGERPRINT_DEVICE_NO_RESULT';
  private lineBuffer = '';
  private pending: PendingCapture | null = null;
  private buffered: { capturedAtMs: number; result: LiveFingerprintCaptureResult } | null = null;

  constructor(
    executablePath: string,
    private readonly imagePath: string,
    templatesPath: string,
  ) {
    this.child = spawn(executablePath, [], {
      windowsHide: true,
      env: {
        ...process.env,
        ZK9500_CAPTURE_IMAGE_PATH: imagePath,
        ZK9500_IDENTIFY_TEMPLATES_PATH: templatesPath,
        ZK9500_CONTINUOUS: '1',
        ZK9500_ENROLL_COUNT: '1',
      },
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk: string) => this.onStdoutData(chunk));
    this.child.on('error', (error: Error) =>
      this.fail(`ไม่สามารถเริ่มเครื่องสแกนได้: ${error.message}`, 'FINGERPRINT_DEVICE_START_FAILED'),
    );
    this.child.on('close', (code: number | null) =>
      this.fail(`เครื่องสแกนหยุดทำงาน (${code ?? 'unknown'})`, 'FINGERPRINT_DEVICE_NO_RESULT'),
    );
  }

  isDead(): boolean {
    return this.dead;
  }

  private fail(message: string, code: string): void {
    this.dead = true;
    this.deadReason = message;
    this.deadCode = code;
    this.settleReject(new FingerprintDeviceError(message, code, 502));
  }

  private onStdoutData(chunk: string): void {
    this.lineBuffer += chunk;
    const lines = this.lineBuffer.split(/\r?\n/);
    this.lineBuffer = lines.pop() ?? '';
    for (const line of lines) void this.handleLine(line.trim());
  }

  private async handleLine(line: string): Promise<void> {
    if (!line) return;
    const payload = parseKeyValuePayload(line);
    const normalized = stripConsolePrefix(line);
    if (normalized.includes('RESULT|status=ok|step=identify')) {
      this.identifyPayload = payload;
      return;
    }
    if (!normalized.includes('RESULT|')) return;
    if (payload.status !== 'ok' || payload.step !== 'capture') {
      if (payload.step === 'continuous-restart') {
        this.fail(payload.message ?? 'ไม่สามารถเปิดเครื่องสแกนต่อได้', 'FINGERPRINT_CAPTURE_FAILED');
      }
      return;
    }
    try {
      const finalImagePath = payload.imagePath || this.imagePath;
      const image = await readFile(finalImagePath);
      const result: LiveFingerprintCaptureResult = {
        provider: 'zk9500-poc',
        capturedAt: new Date().toISOString(),
        quality: payload.quality !== undefined ? Number(payload.quality) : null,
        templateSize: Number(payload.templateSize ?? 0),
        templateType: payload.templateType ?? 'unknown',
        templateData: payload.templateData ?? '',
        imagePath: finalImagePath,
        imageDataUrl: `data:image/png;base64,${image.toString('base64')}`,
        identifiedMemberId: this.identifyPayload.fid && this.identifyPayload.fid !== '-1' ? this.identifyPayload.fid : null,
        matchScore: this.identifyPayload.score ? Number(this.identifyPayload.score) : null,
      };
      this.identifyPayload = {};
      if (this.pending) {
        this.settleResolve(result);
      } else {
        this.buffered = { capturedAtMs: Date.now(), result };
      }
    } catch {
      this.settleReject(new FingerprintDeviceError('ไม่สามารถอ่านภาพลายนิ้วมือได้', 'FINGERPRINT_IMAGE_READ_FAILED', 500));
    }
  }

  private settleResolve(value: LiveFingerprintCaptureResult): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    this.active = false;
    clearTimeout(pending.timeoutHandle);
    pending.signal?.removeEventListener('abort', pending.onAbort);
    pending.resolve(value);
  }

  private settleReject(error: FingerprintDeviceError): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    this.active = false;
    clearTimeout(pending.timeoutHandle);
    pending.signal?.removeEventListener('abort', pending.onAbort);
    pending.reject(error);
  }

  capture(timeoutMs: number, signal?: AbortSignal): Promise<LiveFingerprintCaptureResult> {
    if (this.dead) {
      return Promise.reject(new FingerprintDeviceError(this.deadReason || 'เครื่องสแกนหยุดทำงาน', this.deadCode, 502));
    }
    if (this.active) {
      return Promise.reject(new FingerprintDeviceError('เครื่องสแกนกำลังประมวลผลลายนิ้วมือก่อนหน้า', 'FINGERPRINT_DEVICE_BUSY', 409));
    }
    if (this.buffered && Date.now() - this.buffered.capturedAtMs <= MAX_BUFFERED_CAPTURE_AGE_MS) {
      const result = this.buffered.result;
      this.buffered = null;
      return Promise.resolve(result);
    }
    this.buffered = null;
    this.active = true;
    this.identifyPayload = {};
    return new Promise((resolve, reject) => {
      const timeoutHandle = setTimeout(() => {
        this.settleReject(new FingerprintDeviceError('รอการสแกนลายนิ้วมือนานเกินไป', 'FINGERPRINT_CAPTURE_TIMEOUT', 504));
      }, timeoutMs);
      const onAbort = () => {
        // ไม่ฆ่าเครื่องอ่านทิ้ง เพราะ continuous session ยังต้องรับคนถัดไป
        this.settleReject(new FingerprintDeviceError('ยกเลิกการสแกนลายนิ้วมือ', 'FINGERPRINT_CAPTURE_ABORTED', 499));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.pending = { resolve, reject, timeoutHandle, signal, onAbort };
    });
  }

  stop(): void {
    this.dead = true;
    if (!this.child.killed) this.child.kill();
  }
}

let persistentSession: PersistentFingerprintSession | null = null;
let persistentSessionKey = '';

import { updateFingerprintProgress } from './fingerprint-progress.js';

export class FingerprintDeviceService {
  private operationTail: Promise<void> = Promise.resolve();

  private async withDeviceLock<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.operationTail;
    let release!: () => void;
    this.operationTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  async captureOnce(
    timeoutMs = 95_000,
    signal?: AbortSignal,
    templates: FingerprintTemplateCandidate[] = [],
    enrollCount = 1,
    options: { localOnly?: boolean } = {},
  ): Promise<LiveFingerprintCaptureResult> {
    return this.withDeviceLock(() => this.captureOnceUnlocked(timeoutMs, signal, templates, enrollCount, options));
  }

  private async captureContinuous(
    timeoutMs: number,
    signal: AbortSignal | undefined,
    templates: FingerprintTemplateCandidate[],
  ): Promise<LiveFingerprintCaptureResult> {
    const executablePath = await resolveExecutablePath();
    const sessionKey = JSON.stringify(templates.map(({ id, memberId, templateData }) => ({ id, memberId, templateData })));
    if (!persistentSession || persistentSessionKey !== sessionKey || persistentSession.isDead()) {
      persistentSession?.stop();
      const runDirectory = await mkdtemp(path.join(os.tmpdir(), 'fitness-fingerprint-session-'));
      const imagePath = path.join(runDirectory, 'fingerprint.png');
      const templatesPath = path.join(runDirectory, 'templates.tsv');
      await writeFile(templatesPath, templates.map((item) => `${item.id}\t${Buffer.from(item.templateData, 'base64').toString('utf8')}`).join('\n'), 'utf8');
      persistentSession = new PersistentFingerprintSession(executablePath, imagePath, templatesPath);
      persistentSessionKey = sessionKey;
    }
    try {
      return await persistentSession.capture(timeoutMs, signal);
    } catch (error) {
      if (error instanceof FingerprintDeviceError && error.code !== 'FINGERPRINT_CAPTURE_TIMEOUT') {
        persistentSession.stop();
        persistentSession = null;
        persistentSessionKey = '';
      }
      throw error;
    }
  }

  private async captureOnceUnlocked(
    timeoutMs = 95_000,
    signal?: AbortSignal,
    templates: FingerprintTemplateCandidate[] = [],
    enrollCount = 1,
    options: { localOnly?: boolean } = {},
  ): Promise<LiveFingerprintCaptureResult> {
    if (!options.localOnly && getDeviceBridgeBaseUrl()) {
      // Linux/cloud API host: forward capture to the Windows machine that has ZK9500.
      return captureViaBridge(timeoutMs, signal, templates, enrollCount);
    }

    const isContinuousCheckIn = templates.length > 0 && enrollCount === 1;
    if (!isContinuousCheckIn) {
      // Enrollment uses the same physical device. Release the persistent
      // check-in process before starting the one-shot enrollment process.
      persistentSession?.stop();
      persistentSession = null;
      persistentSessionKey = '';
    }

    if (isContinuousCheckIn) {
      return this.captureContinuous(timeoutMs, signal, templates);
    }
    const executablePath = await resolveExecutablePath();
    const runDirectory = await mkdtemp(path.join(os.tmpdir(), 'fitness-fingerprint-'));
    const imagePath = path.join(runDirectory, 'fingerprint.png');
    const templatesPath = path.join(runDirectory, 'templates.tsv');
    if (templates.length > 0) {
      await writeFile(templatesPath, templates.map((item) => `${item.id}\t${Buffer.from(item.templateData, 'base64').toString('utf8')}`).join('\n'), 'utf8');
    }
    const stdoutLines: string[] = [];
    const stderrLines: string[] = [];
    let progressCount = 0;

    return await new Promise<LiveFingerprintCaptureResult>((resolve, reject) => {
      if (signal?.aborted) {
        reject(
          new FingerprintDeviceError(
            'Fingerprint capture was cancelled',
            'FINGERPRINT_CAPTURE_ABORTED',
            499,
          ),
        );
        return;
      }

      const child = spawn(executablePath, [], {
        windowsHide: true,
        env: {
          ...process.env,
          ZK9500_CAPTURE_IMAGE_PATH: imagePath,
          ZK9500_ENROLL_COUNT: String(Math.max(1, Math.min(10, Math.round(enrollCount)))),
          ...(templates.length > 0 ? { ZK9500_IDENTIFY_TEMPLATES_PATH: templatesPath } : {}),
        },
      });

      let settled = false;
      const cleanupAbortListener = () => {
        signal?.removeEventListener('abort', onAbort);
      };
      const settleResolve = (value: LiveFingerprintCaptureResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutHandle);
        cleanupAbortListener();
        resolve(value);
      };
      const settleReject = (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutHandle);
        cleanupAbortListener();
        reject(error);
      };

      const onAbort = () => {
        child.kill();
        settleReject(
          new FingerprintDeviceError(
            'Fingerprint capture was cancelled',
            'FINGERPRINT_CAPTURE_ABORTED',
            499,
          ),
        );
      };

      signal?.addEventListener('abort', onAbort, { once: true });

      const timeoutHandle = setTimeout(() => {
        child.kill();
        settleReject(
          new FingerprintDeviceError(
            `Fingerprint capture timed out after ${timeoutMs}ms`,
            'FINGERPRINT_CAPTURE_TIMEOUT',
            504,
            [{ field: 'capture', reason: 'timeout waiting for finger on device' }],
          ),
        );
      }, timeoutMs);

      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');

      child.stdout.on('data', (chunk: string) => {
        for (const line of chunk.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          stdoutLines.push(trimmed);
          if (enrollCount > 1 && trimmed.includes('QUALITY|')) {
            const quality = Number(trimmed.match(/lastQuality=(\d+)/)?.[1] ?? 0);
            if (quality >= 70) {
              progressCount += 1;
              updateFingerprintProgress(Math.min(progressCount, enrollCount), enrollCount);
            }
          }
        }
      });

      child.stderr.on('data', (chunk: string) => {
        for (const line of chunk.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          stderrLines.push(trimmed);
        }
      });

      child.on('error', (error) => {
        settleReject(
          new FingerprintDeviceError(
            `Failed to start fingerprint device process: ${error instanceof Error ? error.message : 'unknown error'}`,
            'FINGERPRINT_DEVICE_START_FAILED',
            500,
            [{ field: 'process', reason: error instanceof Error ? error.message : 'unknown error' }],
          ),
        );
      });

      child.on('close', async (code) => {
        const resultLine = [...stdoutLines].reverse().find((line) => stripConsolePrefix(line).includes('RESULT|status='));
        if (!resultLine) {
          settleReject(
            new FingerprintDeviceError(
              `Fingerprint device process exited with code ${code ?? 'unknown'} without capture output`,
              'FINGERPRINT_DEVICE_NO_RESULT',
              502,
              [
                { field: 'exitCode', reason: String(code ?? 'unknown') },
                { field: 'stdout', reason: stdoutLines.join(' || ') || 'empty' },
                { field: 'stderr', reason: stderrLines.join(' || ') || 'empty' },
              ],
            ),
          );
          return;
        }

        const payload = parseKeyValuePayload(resultLine);
        const identifyLine = [...stdoutLines].reverse().find((line) => stripConsolePrefix(line).includes('RESULT|status=ok|step=identify'));
        const identifyPayload = identifyLine ? parseKeyValuePayload(identifyLine) : {};
        if (payload.status !== 'ok') {
          settleReject(
            new FingerprintDeviceError(
              payload.message ?? 'Fingerprint capture failed',
              payload.code ?? 'FINGERPRINT_CAPTURE_FAILED',
              payload.status === 'timeout' ? 504 : 500,
              [
                { field: 'status', reason: payload.status ?? 'unknown' },
                { field: 'stdout', reason: stdoutLines.join(' || ') || 'empty' },
                { field: 'stderr', reason: stderrLines.join(' || ') || 'empty' },
              ],
            ),
          );
          return;
        }

        const finalImagePath = payload.imagePath || imagePath;
        try {
          await access(finalImagePath);
        } catch {
          settleReject(
            new FingerprintDeviceError(
              `Fingerprint image was not written to ${finalImagePath}`,
              'FINGERPRINT_IMAGE_MISSING',
              500,
              [{ field: 'imagePath', reason: finalImagePath }],
            ),
          );
          return;
        }

        try {
          const image = await readFile(finalImagePath);
          settleResolve({
            provider: 'zk9500-poc',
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
        } catch (error) {
          settleReject(
            new FingerprintDeviceError(
              `Failed to read fingerprint image: ${error instanceof Error ? error.message : 'unknown error'}`,
              'FINGERPRINT_IMAGE_READ_FAILED',
              500,
              [{ field: 'imagePath', reason: finalImagePath }],
            ),
          );
        }
      });
    });
  }
}
