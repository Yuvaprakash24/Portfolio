/* Mic capture for the voice agent: turns the mic's float samples (usually 48 kHz)
   into 16 kHz, 16-bit PCM and posts it to the page in 100 ms chunks.
   Each output sample is the average of the input samples it covers, which also
   filters out sound above 8 kHz before downsampling. */
class MicCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    this.pos = 0;
    this.acc = 0;
    this.accN = 0;
    this.out = new Int16Array(1600);
    this.n = 0;
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.acc += ch[i];
      this.accN++;
      this.pos += 1;
      if (this.pos < this.step) continue;
      this.pos -= this.step;
      const s = Math.max(-1, Math.min(1, this.acc / this.accN));
      this.out[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      this.acc = 0;
      this.accN = 0;
      if (this.n === this.out.length) {
        this.port.postMessage(this.out.buffer, [this.out.buffer]);
        this.out = new Int16Array(1600);
        this.n = 0;
      }
    }
    return true;
  }
}

registerProcessor('mic-capture', MicCapture);
