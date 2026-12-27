class SpeechFrames extends AudioWorkletProcessor {
  frame = new Float32Array(512);
  used = 0;
  process(inputs) {
    const mono = inputs[0]?.[0];
    if (!mono) return true;
    for (const sample of mono) {
      this.frame[this.used++] = sample;
      if (this.used === this.frame.length) {
        this.port.postMessage(this.frame, [this.frame.buffer]);
        this.frame = new Float32Array(512);
        this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor('speech-frames', SpeechFrames);
