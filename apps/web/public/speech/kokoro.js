import { KokoroTTS, env } from './assets/kokoro.web.js';

const root = new URL('./assets/', self.location.href).href;
env.wasmPaths = root;

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
let tts;
let loading;
let activeId = 0;
const cancelled = new Set();
const sizes = new Map();
let lastPercent = -1;

function onProgress(event) {
  if (event.status !== 'progress' || !event.file) return;
  sizes.set(event.file, { loaded: event.loaded || 0, total: event.total || 0 });
  let loaded = 0;
  let total = 0;
  for (const item of sizes.values()) {
    loaded += item.loaded;
    total += item.total;
  }
  if (!total) return;
  const percent = Math.min(99, Math.floor((loaded * 100) / total));
  if (percent !== lastPercent) {
    lastPercent = percent;
    postMessage({ type: 'loading', percent });
  }
}

async function ensureReady() {
  if (tts) return tts;
  if (!loading) {
    loading = KokoroTTS.from_pretrained(MODEL_ID, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: onProgress,
    })
      .then((instance) => {
        tts = instance;
        postMessage({ type: 'ready' });
        return instance;
      })
      .catch((err) => {
        loading = undefined;
        throw err;
      });
  }
  return loading;
}

function splitSentences(text) {
  const parts = String(text || '')
    .trim()
    .match(/[^.!?]+[.!?]*/g);
  return (parts || [text]).map((s) => s.trim()).filter(Boolean);
}

self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try {
      await ensureReady();
    } catch (err) {
      postMessage({ type: 'error', message: String(err?.message || err || 'Kokoro load failed') });
    }
    return;
  }

  if (data.type === 'cancel') {
    if (data.id) cancelled.add(data.id);
    return;
  }

  if (data.type === 'speak') {
    const { id, text, voice = 'af_heart', speed = 1 } = data;
    activeId = id;
    try {
      const engine = await ensureReady();
      if (cancelled.has(id) || id !== activeId) return;

      for (const sentence of splitSentences(text)) {
        if (cancelled.has(id) || id !== activeId) break;
        const audio = await engine.generate(sentence, { voice, speed });
        if (cancelled.has(id) || id !== activeId) break;
        const blob = await audio.toBlob();
        const buffer = await blob.arrayBuffer();
        if (cancelled.has(id) || id !== activeId) break;
        postMessage({ type: 'chunk', id, buffer }, [buffer]);
      }

      if (!cancelled.has(id) && id === activeId) {
        postMessage({ type: 'done', id });
      }
    } catch (err) {
      if (!cancelled.has(id) && id === activeId) {
        postMessage({
          type: 'error',
          id,
          message: String(err?.message || err || 'Kokoro synthesis failed'),
        });
      }
    } finally {
      cancelled.delete(id);
    }
  }
};
