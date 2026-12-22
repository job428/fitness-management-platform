import type { Response } from 'express';
import type { CheckInPreviewResult, CheckInRecord } from '../checkins/checkin.types.js';

export type ScannerEvent = {
  value: string;
  scannedAt: string;
  source: string;
  result?: 'accepted' | 'rejected';
  checkIn?: { preview?: CheckInPreviewResult; record?: CheckInRecord };
  error?: { code: string; message: string; member?: { name: string; code: string } };
};

const clients = new Set<Response>();

export function subscribeScannerEvents(res: Response): void {
  clients.add(res);
  res.on('close', () => clients.delete(res));
}

function slimScannerEvent(event: ScannerEvent): ScannerEvent {
  // Deep-clone then strip heavy fields so SSE stays small enough for nginx/browser.
  const cloned = JSON.parse(JSON.stringify(event)) as any;
  if (typeof cloned.value === 'string' && cloned.value.length > 120) {
    cloned.value = `${cloned.value.slice(0, 48)}…`;
  }
  if (cloned.checkIn?.record && 'avatarUrl' in cloned.checkIn.record) {
    cloned.checkIn.record.avatarUrl = '';
  }
  if (cloned.checkIn?.preview?.member && 'avatarUrl' in cloned.checkIn.preview.member) {
    cloned.checkIn.preview.member.avatarUrl = '';
  }
  return cloned as ScannerEvent;
}

export function publishScannerEvent(event: ScannerEvent): void {
  const payload = `data: ${JSON.stringify(slimScannerEvent(event))}\n\n`;
  for (const client of clients) {
    try {
      client.write(payload);
    } catch {
      clients.delete(client);
    }
  }
}
