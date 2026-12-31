export const KOKORO_VOICES = [
  { id: 'af_heart', label: 'Heart · Warm Female' },
  { id: 'af_bella', label: 'Bella · Expressive Female' },
  { id: 'af_nicole', label: 'Nicole · Soft Female' },
  { id: 'af_sarah', label: 'Sarah · Clear Female' },
  { id: 'am_adam', label: 'Adam · Natural Male' },
  { id: 'am_michael', label: 'Michael · Warm Male' },
  { id: 'bf_emma', label: 'Emma · British Female' },
  { id: 'bm_george', label: 'George · British Male' },
] as const;

export type KokoroVoiceId = (typeof KOKORO_VOICES)[number]['id'];

export const KOKORO_SUPPORTED_LANGS = new Set(['en', 'hi-Latn', 'ta-Latn']);

type StatusListener = (status: { ready: boolean; percent: number | null; error: string }) => void;

let worker: Worker | undefined;
let ready = false;
let initPromise: Promise<void> | undefined;
let reqId = 0;
let idleTimer: number | undefined;
const statusListeners = new Set<StatusListener>();

function notify(status: { ready: boolean; percent: number | null; error: string }) {
  for (const fn of statusListeners) fn(status);
}

export function isKokoroReady() {
  return ready;
}

export function subscribeKokoroStatus(listener: StatusListener) {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

function getWorker() {
  if (!worker) {
    worker = new Worker('/speech/kokoro.js', { type: 'module' });
    worker.onerror = () => {
      ready = false;
      initPromise = undefined;
      worker?.terminate();
      worker = undefined;
      notify({ ready: false, percent: null, error: 'Human AI voice failed to load.' });
    };
  }
  return worker;
}

export function preloadKokoro(): Promise<void> {
  if (ready) return Promise.resolve();
  if (initPromise) return initPromise;
  clearTimeout(idleTimer);
  const w = getWorker();
  initPromise = new Promise<void>((resolve, reject) => {
    const handler = (event: MessageEvent) => {
      const { type, percent, message } = event.data || {};
      if (type === 'loading') {
        notify({ ready: false, percent, error: '' });
      } else if (type === 'ready') {
        ready = true;
        w.removeEventListener('message', handler);
        notify({ ready: true, percent: 100, error: '' });
        resolve();
      } else if (type === 'error' && !event.data?.id) {
        initPromise = undefined;
        w.removeEventListener('message', handler);
        notify({ ready: false, percent: null, error: message || 'Human AI voice unavailable.' });
        reject(new Error(message || 'Human AI voice unavailable.'));
      }
    };
    w.addEventListener('message', handler);
    w.postMessage({ type: 'init' });
  });
  return initPromise;
}

export async function speakWithKokoro({
  text,
  voice = 'af_heart',
  speed = 1,
  signal,
}: {
  text: string;
  voice?: string;
  speed?: number;
  signal: AbortSignal;
}): Promise<void> {
  if (signal.aborted || !text.trim()) return;
  clearTimeout(idleTimer);
  const id = ++reqId;
  const w = getWorker();

  await new Promise<void>((resolve, reject) => {
    const queue: ArrayBuffer[] = [];
    let streamDone = false;
    let playing = false;
    let settled = false;
    let currentAudio: HTMLAudioElement | undefined;
    let currentUrl: string | undefined;

    const cleanup = () => {
      w.removeEventListener('message', onMessage);
      signal.removeEventListener('abort', onAbort);
      if (currentAudio) {
        currentAudio.pause();
        currentAudio.onended = null;
        currentAudio.onerror = null;
        currentAudio = undefined;
      }
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
        currentUrl = undefined;
      }
      idleTimer = window.setTimeout(() => {
        if (!ready) return;
        worker?.terminate();
        worker = undefined;
        ready = false;
        initPromise = undefined;
      }, 300000);
    };

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err);
      else resolve();
    };

    const onAbort = () => {
      w.postMessage({ type: 'cancel', id });
      finish();
    };

    const playNext = () => {
      if (settled || signal.aborted) return;
      if (playing) return;
      const next = queue.shift();
      if (!next) {
        if (streamDone) finish();
        return;
      }
      playing = true;
      const blob = new Blob([next], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      currentAudio = audio;
      currentUrl = url;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        currentUrl = undefined;
        currentAudio = undefined;
        playing = false;
        playNext();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        currentUrl = undefined;
        currentAudio = undefined;
        playing = false;
        finish(new Error('Audio playback failed'));
      };
      void audio.play().catch((err) => {
        finish(err instanceof Error ? err : new Error('Audio playback blocked'));
      });
    };

    const onMessage = (event: MessageEvent) => {
      const data = event.data || {};
      if (data.type === 'loading') {
        notify({ ready: false, percent: data.percent, error: '' });
        return;
      }
      if (data.type === 'ready') {
        ready = true;
        notify({ ready: true, percent: 100, error: '' });
        return;
      }
      if (data.id !== id) return;
      if (data.type === 'chunk' && data.buffer) {
        queue.push(data.buffer);
        playNext();
      } else if (data.type === 'done') {
        streamDone = true;
        if (!playing && !queue.length) finish();
      } else if (data.type === 'error') {
        finish(new Error(data.message || 'Kokoro synthesis failed'));
      }
    };

    signal.addEventListener('abort', onAbort, { once: true });
    w.addEventListener('message', onMessage);
    w.postMessage({ type: 'speak', id, text, voice, speed });
  });
}
