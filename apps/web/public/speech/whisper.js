import { env, pipeline, LogitsProcessorList, TextStreamer } from './assets/transformers.min.js';

const root = new URL('./assets/', self.location.href).href;
env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = root;
env.useBrowserCache = !!self.caches;
env.backends.onnx.wasm.wasmPaths = root;
env.backends.onnx.wasm.numThreads = 1;
let asr, device, excluded;
const sizes = new Map();
let lastPercent = -1;
function progress(event) {
  if (event.status !== 'progress') return;
  sizes.set(event.file, event.loaded);
  const total = [...sizes.values()].reduce((a,b) => a+b, 0);
  const percent = Math.min(99, Math.floor(total / 798000));
  if (percent !== lastPercent) postMessage({ type: 'loading', percent });
  lastPercent = percent;
}

async function load(backend) {
  if (asr && device === backend) return;
  asr = await pipeline('automatic-speech-recognition', 'MaybeSomeone19/whisper-tiny-hinglish-onnx', {
    device: backend, dtype: 'q8', progress_callback: progress,
  });
  // Exclude unrelated scripts for the English, Tamil and Hindi recognizer.
  // Byte-level tokens can be partial UTF-8 sequences, so keep continuation bytes.
  excluded = [];
  asr.tokenizer.model.vocab.forEach((token, i) => {
    if (i < 50257 && [...token].some(c => {
      const b = asr.tokenizer.decoder.byte_decoder[c];
      return b >= 0xc2 && b !== 0xe0 && b !== 0xe2 && b !== 0xc2;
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
  const options = { ...inputs, max_new_tokens: 96, do_sample: false };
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

    const id = code => cfg.lang_to_id['<|' + code + '|>'];
    processors.push((ids, scores) => {
      const n = ids[0].length;
      if (n > 3) return scores;
      const logits = scores.data;
      if (n === 1) detected = languages.reduce((a,b) => logits[id(a)] >= logits[id(b)] ? a : b);
      const token = n === 1 ? id(detected) : n === 2 ? cfg.task_to_id.transcribe : cfg.no_timestamps_token_id;
      logits.fill(-Infinity);
      logits[token] = 0;
      return scores;
    });
    options.decoder_input_ids = [cfg.decoder_start_token_id];
  } else {
    options.language = 'en';
    options.task = 'transcribe';
  }
  processors.push((ids,scores) => {
    for (const i of excluded) scores.data[i] = -Infinity;
    return scores;
  });
  const tokens = await asr.model.generate(options);
  const text = asr.tokenizer.batch_decode(tokens, { skip_special_tokens: true })[0].trim();
  return { text, detected };
}

async function run(data) {
  if (data.type === 'init') {
    if (!asr) {
      try {
        const gpu = await navigator.gpu?.requestAdapter();
        if (gpu && !gpu.isFallbackAdapter && !gpu.info?.isFallbackAdapter) await load('webgpu');
      } catch { /* CPU fallback below */ }
      if (!asr) await load('wasm');
    }
    postMessage({ type: 'ready', device, id:data.id });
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
