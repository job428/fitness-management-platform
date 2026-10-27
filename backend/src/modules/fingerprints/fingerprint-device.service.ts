import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { access, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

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

async function resolveExecutablePath(): Promise<string> {
  const candidates = [
    path.resolve(process.cwd(), 'tools', 'zk9500-poc', 'bin', 'Release', 'net8.0-windows', 'Zk9500Poc.exe'),
    path.resolve(process.cwd(), 'backend', 'tools', 'zk9500-poc', 'bin', 'Release', 'net8.0-windows', 'Zk9500Poc.exe'),
  ];

  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try the next location.
    }
  }

  throw new FingerprintDeviceError('ZK9500 console PoC executable not found', 'FINGERPRINT_DEVICE_NOT_FOUND', 500, [
    {
      field: 'executablePath',
      reason: candidates.join(' | '),
    },
  ]);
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

class PersistentFingerprintSession {
  private readonly child: ChildProcessWithoutNullStreams;
  private identifyPayload: Record<string, string> = {};
  private active = false;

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
  }

  capture(timeoutMs: number, signal?: AbortSignal): Promise<LiveFingerprintCaptureResult> {
    if (this.active) {
      return Promise.reject(new FingerprintDeviceError('เครื่องสแกนกำลังประมวลผลลายนิ้วมือก่อนหน้า', 'FINGERPRINT_DEVICE_BUSY', 409));
    }
    this.active = true;
    this.identifyPayload = {};
    return new Promise((resolve, reject) => {
      let settled = false;
      let buffer = '';
      const timeoutHandle = setTimeout(() => {
        finishReject(new FingerprintDeviceError('รอการสแกนลายนิ้วมือนานเกินไป', 'FINGERPRINT_CAPTURE_TIMEOUT', 504));
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timeoutHandle);
        signal?.removeEventListener('abort', onAbort);
        this.child.stdout.off('data', onStdoutData);
        this.child.off('error', onChildError);
        this.child.off('close', onChildClose);
        this.active = false;
      };
      const finishResolve = (value: LiveFingerprintCaptureResult) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };
      const finishReject = (error: FingerprintDeviceError) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const onAbort = () => {
        this.stop();
        finishReject(new FingerprintDeviceError('ยกเลิกการสแกนลายนิ้วมือ', 'FINGERPRINT_CAPTURE_ABORTED', 499));
      };
      const handleLine = async (line: string) => {
        const payload = parseKeyValuePayload(line);
        const normalized = stripConsolePrefix(line);
        if (normalized.includes('RESULT|status=ok|step=identify')) {
          this.identifyPayload = payload;
          return;
        }
        if (!normalized.includes('RESULT|')) return;
        if (payload.status !== 'ok' || payload.step !== 'capture') {
          if (payload.step === 'continuous-restart') finishReject(new FingerprintDeviceError(payload.message ?? 'ไม่สามารถเปิดเครื่องสแกนต่อได้', 'FINGERPRINT_CAPTURE_FAILED', 500));
          return;
        }
        try {
          const finalImagePath = payload.imagePath || this.imagePath;
          const image = await readFile(finalImagePath);
          finishResolve({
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
          });
          this.identifyPayload = {};
        } catch {
          finishReject(new FingerprintDeviceError('ไม่สามารถอ่านภาพลายนิ้วมือได้', 'FINGERPRINT_IMAGE_READ_FAILED', 500));
        }
      };
      const onStdoutData = (chunk: string) => {
        buffer += chunk;
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) void handleLine(line.trim());
      };
      const onChildError = (error: Error) => finishReject(new FingerprintDeviceError(`ไม่สามารถเริ่มเครื่องสแกนได้: ${error.message}`, 'FINGERPRINT_DEVICE_START_FAILED', 500));
      const onChildClose = (code: number | null) => finishReject(new FingerprintDeviceError(`เครื่องสแกนหยุดทำงาน (${code ?? 'unknown'})`, 'FINGERPRINT_DEVICE_NO_RESULT', 502));
      this.child.stdout.on('data', onStdoutData);
      this.child.once('error', onChildError);
      this.child.once('close', onChildClose);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  stop(): void {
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
    templates: Array<{ id: number; memberId: string; templateData: string }> = [],
    enrollCount = 1,
  ): Promise<LiveFingerprintCaptureResult> {
    return this.withDeviceLock(() => this.captureOnceUnlocked(timeoutMs, signal, templates, enrollCount));
  }

  private async captureContinuous(
    timeoutMs: number,
    signal: AbortSignal | undefined,
    templates: Array<{ id: number; memberId: string; templateData: string }>,
  ): Promise<LiveFingerprintCaptureResult> {
    const executablePath = await resolveExecutablePath();
    const sessionKey = JSON.stringify(templates.map(({ id, memberId, templateData }) => ({ id, memberId, templateData })));
    if (!persistentSession || persistentSessionKey !== sessionKey) {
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

  private async captureOnceUnlocked(timeoutMs = 95_000, signal?: AbortSignal, templates: Array<{ id: number; memberId: string; templateData: string }> = [], enrollCount = 1): Promise<LiveFingerprintCaptureResult> {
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
