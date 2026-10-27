let audioContext: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  audioContext = audioContext ?? new Ctor();
  return audioContext;
}

/**
 * Browsers block audio until the user interacts with the page, so the admin
 * console calls this on the first click/keypress to unlock the chime.
 */
export function unlockNotificationSound(): void {
  try {
    const context = getContext();
    if (context && context.state === 'suspended') void context.resume();
  } catch {
    /* audio unavailable -> notifications stay visual only */
  }
}

/** Two-tone chime played when a LINE customer registers. */
export function playNotificationChime(): void {
  try {
    const context = getContext();
    if (!context) return;
    if (context.state === 'suspended') void context.resume();

    const start = context.currentTime + 0.01;
    [880, 1244].forEach((frequency, index) => {
      const at = start + index * 0.18;
      const oscillator = context!.createOscillator();
      const gain = context!.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.4, at + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.55);
      oscillator.connect(gain);
      gain.connect(context!.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.6);
    });
  } catch {
    /* audio unavailable -> notifications stay visual only */
  }
}
