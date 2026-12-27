import { env, pipeline, LogitsProcessorList, TextStreamer } from './assets/transformers.min.js';

const root = new URL('./assets/', self.location.href).href;
env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = root;
env.useBrowserCache = !!self.caches;
env.backends.onnx.wasm.wasmPaths = root;
env.backends.onnx.wasm.numThreads = 1;
let asr, device, excluded, indic, specialist;
const sizes = new Map();
let lastPercent = -1;
function progress(event) {
  if (event.status !== 'progress') return;
  sizes.set(event.file, event.loaded);
  const total = [...sizes.values()].reduce((a,b) => a+b, 0);
  const percent = Math.min(99, Math.floor(total / (specialist ? 644000 : 798000)));
  if (percent !== lastPercent) postMessage({ type: 'loading', percent });
  lastPercent = percent;
}

async function load(backend) {
  if (asr && device === backend) return;
  asr = await pipeline('automatic-speech-recognition', specialist ? 'MaybeSomeone19/whisper-tiny-hinglish-onnx' : 'onnx-community/whisper-base', {
    device: backend, dtype: 'q8', progress_callback: progress,
  });
  // Exclude unrelated scripts for the English, Tamil and Hindi recognizer.
  // Byte-level tokens can be partial UTF-8 sequences, so keep continuation bytes.
  excluded = [];
  indic = [];
  asr.tokenizer.model.vocab.forEach((token, i) => {
    // The tokenizer represents the Indic UTF-8 lead byte 0xE0 with this symbol.
    if (i < 50257 && token.includes('à')) indic.push(i);
    if (i < 50257 && [...token].some(c => {
      const b = Number(asr.tokenizer.decoder.byte_decoder[c]);
      return b > 0xc2 && b !== 0xe0 && b !== 0xe2;
    })) excluded.push(i);
  });
  device = backend;
}

// Transformers.js 3 defaults to English when language is omitted. Compare the
// three language logits in the first decoding step, reusing the encoder output.
async function decode({ samples, language, id, final }) {
  const inputs = await asr.processor(samples);
  const cfg = asr.model.generation_config;
  const languages = ['en','hi','ta'];
  const options = { ...inputs, max_new_tokens: 128, no_repeat_ngram_size: 6, do_sample: false };
  let detected = language.split('-')[0];
  const processors = new LogitsProcessorList();
  options.logits_processor = processors;
  let partial = '';
  options.streamer = new TextStreamer(asr.tokenizer, {
    skip_prompt:true, skip_special_tokens:true,
    callback_function(chunk) {
      partial += chunk;
      postMessage({type:'partial',id,final,text:partial.trim()});
    }
  });
  if (language === 'auto') {
    const languageToken = code => cfg.lang_to_id['<|' + code + '|>'];
    processors.push((ids, scores) => {
      const n = ids[0].length;
      if (n > 3) return scores;
      const logits = scores.data;
      if (n === 1) detected = languages.reduce((a,b) => logits[languageToken(a)] >= logits[languageToken(b)] ? a : b);
      const token = n === 1 ? languageToken(detected) : n === 2 ? cfg.task_to_id.transcribe : cfg.no_timestamps_token_id;
      logits.fill(-Infinity);
      logits[token] = 0;
      return scores;
    });
    options.decoder_input_ids = [cfg.decoder_start_token_id];
  } else {
    options.language = specialist ? 'en' : detected;
    options.task = 'transcribe';
  }
  processors.push((ids,scores) => {
    if (ids[0].length >= 4) scores.data.fill(-Infinity, 50258);
    if (language.endsWith('-Latn') || specialist) {
      for (const i of indic) scores.data[i] = -Infinity;
    }
    for (const i of excluded) scores.data[i] = -Infinity;
    return scores;
  });
  const tokens = await asr.model.generate(options);
  const text = asr.tokenizer.batch_decode(tokens, { skip_special_tokens: true })[0].trim();
  // All output modes here are left-to-right. Drop stray bidi control tokens.
  const clean = text.replace(/[\u202a-\u202e\u2066-\u2069]/gu, '').trim();
  const transcript = specialist ? clean.replace(/\bmasala do (sa|se)\b/gi, 'masala dosa') : clean;
  const ambiguous = /\btoo\b/i.test(transcript) && language.endsWith('-Latn');
  return { text: transcript, detected, incomplete: ambiguous || tokens.dims[1] >= 128 };
}

async function run(data) {
  if (data.type === 'init') {
    specialist = data.specialist;
    if (!asr) {
      try {
        const gpu = await navigator.gpu?.requestAdapter();
        if (gpu && !gpu.isFallbackAdapter && !gpu.info?.isFallbackAdapter) await load('webgpu');
      } catch { /* CPU fallback below */ }
      if (!asr) await load('wasm');
    }
    postMessage({ type: 'ready', device, id: data.id });
    return;
  }
  let result;
  try {
    result = await decode(data);
  } catch (error) {
    if (device !== 'webgpu') throw error;
    await asr.dispose().catch(() => {});
    await load('wasm');
    result = await decode(data);
  }
  postMessage({ type: 'result', id: data.id, final: data.final, device, ...result });
}
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(() => run(data)).catch(error => {
    console.error('Whisper inference failed', error);
    postMessage({ type: 'error', id: data.id });
  });
};
