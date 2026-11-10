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

export function publishScannerEvent(event: ScannerEvent): void {
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of clients) {
    client.write(payload);
  }
}
