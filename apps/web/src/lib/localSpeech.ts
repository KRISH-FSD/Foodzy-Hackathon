// Local audio never goes to the speech API. Only a completed transcript leaves this module.
type Callbacks = {
  status: (message: string) => void;
  listening: (active: boolean) => void;
  processing: (active: boolean) => void;
  result: (text: string, review: boolean) => void;
  error: (reason: string) => void;
};
let decoder: Worker | undefined;
let usingHindi = false;
let session = 0;
let idle: number | undefined;
let cpuMs = 0;

export function localSpeech(language: string, ui: Callbacks) {
  const id = ++session;
  let closed = false, pending = false, ending = false, truncated = false;
  let started = 0;
  let timeout: number;
  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  let node: AudioWorkletNode | undefined;
  let vad: Worker | undefined;
  clearTimeout(idle);
  function releaseMic() {
    node?.disconnect();
    stream?.getTracks().forEach(track => track.stop());
    stream = undefined;
    vad?.terminate();
    void context?.close().catch(() => {});
    context = undefined;
    ui.listening(false);
  }
  function close(dispose = false) {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    releaseMic();
    ui.processing(false);
    if (id !== session || !decoder) return;
    decoder.onmessage = decoder.onerror = null;
    const release = () => {
      decoder?.terminate();
      decoder = undefined;
    };
    if (dispose || pending) release();
    else idle = window.setTimeout(release, 120000);
  }
  function fail(message: string, dispose = false) {
    if (closed) return;
    close(dispose);
    ui.error(message);
  }
  function arm(ms: number, reason: string) {
    clearTimeout(timeout);
    timeout = window.setTimeout(() => fail(reason, true), ms);
  }
  const unavailable = 'Whisper unavailable. Choose browser speech or type instead.';
  async function capture() {
    ui.status('Waiting for microphone permission');
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
      });
      if (closed) return media.getTracks().forEach(track => track.stop());
      stream = media;
      context = new AudioContext({ sampleRate: 16000 });
      await context.resume();
      if (closed) return;
      await context.audioWorklet.addModule('/speech/frames.js');
      if (closed) return;
      node = new AudioWorkletNode(context, 'speech-frames');
      node.onprocessorerror = () => fail(unavailable);
      node.port.onmessage = ({data}) => {
        if (!closed && !ending) vad?.postMessage(data, [data.buffer]);
      };
      context.createMediaStreamSource(media).connect(node);
      node.connect(context.destination); // Worklet writes silence, never echo the mic.
      ui.status('');
      ui.listening(true);
      arm(45000, 'No speech detected. Start voice again when ready.');
    } catch (err) {
      fail(err instanceof DOMException && err.name === 'NotAllowedError'
        ? 'Allow microphone access to talk to Genie.' : 'Microphone unavailable');
    }
  }
  function startVad() {
    vad = new Worker('/speech/vad.js');
    vad.onerror = () => fail(unavailable);
    vad.onmessage = ({data}) => {
      if (closed || ending) return;
      if (data.error) return fail(unavailable);
      if (data.ready) return void capture();
      const { samples, final } = data;
      if (final) {
        truncated = data.truncated;
        ending = true;
        releaseMic();
        ui.processing(true);
        arm(60000, unavailable);
      } else if (pending || samples.length < Math.max(3, cpuMs / 500) * 16000) return;
      pending = true;
      started = performance.now();
      decoder?.postMessage({samples, language, id, final}, [samples.buffer]);
    };
    vad.postMessage('init');
  }
  try {
    const specialist = language === 'hi';
    if (usingHindi !== specialist) {
      decoder?.terminate();
      decoder = undefined;
      usingHindi = specialist;
      cpuMs = 0;
    }
    ui.status(decoder ? 'Connecting…' : specialist ? 'Loading Whisper · ~100 MB on first use' : 'Loading Whisper · ~115 MB on first use');
    arm(180000, unavailable);
    decoder ??= new Worker('/speech/whisper.js', {type:'module'});
    decoder.onerror = () => fail(unavailable, true);
    decoder.onmessage = ({data}) => {
      if (closed || (data.id !== undefined && data.id !== id)) return;
      if (data.type === 'loading') return ui.status('Whisper · ' + data.percent + '%');
      if (data.type === 'error') return fail(unavailable, true);
      if (data.type === 'ready') return vad ? undefined : startVad();
      if (data.type === 'partial') {
        if (data.final || !ending) ui.status(data.text);
        return;
      }
      if (!data.final && ending) return;
      cpuMs = performance.now() - started;
      pending = false;
      if (!data.final) return ui.status(data.text);
      close();
      // Never infer a count from a homophone or trust a cut-off request.
      const unclear = /\b(?:muj\w*|enakku)\s+(?:to|tu|too)\b|\d[-–]\d[-–]\d/iu.test(data.text);
      ui.result(data.text, truncated || unclear || data.incomplete);
    };
    decoder.postMessage({type:'init', id, specialist});
  } catch {
    fail(unavailable, true);
  }
  return () => close();
}
