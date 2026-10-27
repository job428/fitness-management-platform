export type FingerprintProgress = {
  active: boolean;
  completed: number;
  total: number;
  status: string;
  updatedAt: string;
};

let progress: FingerprintProgress = {
  active: false,
  completed: 0,
  total: 7,
  status: 'idle',
  updatedAt: new Date().toISOString(),
};

export function getFingerprintProgress(): FingerprintProgress {
  return progress;
}

export function startFingerprintProgress(total: number): void {
  progress = { active: true, completed: 0, total, status: 'waiting-for-finger', updatedAt: new Date().toISOString() };
}

export function updateFingerprintProgress(completed: number, total: number): void {
  progress = { active: true, completed, total, status: 'finger-captured', updatedAt: new Date().toISOString() };
}

export function finishFingerprintProgress(status: string): void {
  progress = { ...progress, active: false, status, updatedAt: new Date().toISOString() };
}
