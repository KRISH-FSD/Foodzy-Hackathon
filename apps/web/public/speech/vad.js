// A separate worker keeps endpoint detection responsive while Whisper decodes.
importScripts('/vision/ort.wasm.min.js');
ort.env.wasm.wasmPaths = new URL('/vision/', self.location.href).href;
ort.env.wasm.numThreads = 1;
const rate = new ort.Tensor('int64', [16000n]);
let state = new ort.Tensor('float32', new Float32Array(256), [2,1,128]);
let session;
const frames = [];
let voiced = 0, quiet = 0, done = false;
function emit(final) {
  if (done) return;
  const samples = new Float32Array(frames.length * 512);
  frames.forEach((frame,i) => samples.set(frame, i * 512));
  postMessage({ samples, final, truncated: frames.length >= 850 }, [samples.buffer]);
  done = final;
}
async function processFrame(frame) {
  if (done) return;
  if (frame === 'init') {
    session = await ort.InferenceSession.create('./assets/vad.onnx', { executionProviders: ['wasm'] });
    postMessage({ ready: true });
    return;
  }
  const out = await session.run({
    input: new ort.Tensor('float32',frame,[1,512]), state, sr: rate
  });
  state = out.stateN;
  const speech = out.output.data[0] > (voiced ? 0.35 : 0.55);
  frames.push(frame);
  if (speech) { voiced++; quiet = 0; }
  else quiet++;
  // Retain 320 ms before speech to avoid losing a leading quantity.
  if (voiced < 5 && quiet > 8) voiced = 0;
  if (!voiced && frames.length > 10) frames.splice(0, frames.length - 10);
  if (voiced >= 5) {
    if (quiet >= 25 || frames.length >= 850) emit(true);
    else if (frames.length % 64 === 0 && quiet < 8) emit(false);
  }
}
let queue = Promise.resolve();
self.onmessage = ({data}) => {
  queue = queue.then(() => processFrame(data)).catch(() => {
    done = true;
    postMessage({error:true});
  });
};
