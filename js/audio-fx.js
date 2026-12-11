/**
 * Web Audio FX & Analyser engine for MP3/audio tracks.
 * Connects <audio> -> Tone Filter -> Warmth Shaper -> Master Gain -> Analyser -> Destination.
 */
export class AudioFXEngine {
  constructor(audioEl) {
    this.audioEl = audioEl;
    this.ctx = null;
    this.source = null;
    this.filter = null;
    this.shaper = null;
    this.gain = null;
    this.analyser = null;
    this.freqData = null;
    this.timeData = null;
  }

  ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.source = this.ctx.createMediaElementSource(this.audioEl);

    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'allpass';
    this.filter.frequency.value = 1000;

    this.shaper = this.ctx.createWaveShaper();
    this.shaper.curve = this.makeDriveCurve(0);
    this.shaper.oversample = '2x';

    this.gain = this.ctx.createGain();
    this.gain.gain.value = 0.9;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.82;

    this.source.connect(this.filter);
    this.filter.connect(this.shaper);
    this.shaper.connect(this.gain);
    this.gain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeData = new Uint8Array(this.analyser.fftSize);
  }

  makeDriveCurve(amount) {
    const k = amount * 1.4;
    const samples = 1024;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = k === 0 ? x : ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  /** value in [-100, 100]: <0 lowpass, 0 flat, >0 highpass */
  setToneFilter(value) {
    if (!this.filter || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (Math.abs(value) < 5) {
      this.filter.type = 'allpass';
    } else if (value < 0) {
      this.filter.type = 'lowpass';
      const norm = 1 - Math.abs(value) / 100;
      const freq = 240 * Math.pow(70, norm);
      this.filter.frequency.setTargetAtTime(freq, now, 0.02);
    } else {
      this.filter.type = 'highpass';
      const norm = value / 100;
      const freq = 60 * Math.pow(75, norm);
      this.filter.frequency.setTargetAtTime(freq, now, 0.02);
    }
  }

  setWarmth(amount) {
    if (!this.shaper) return;
    this.shaper.curve = this.makeDriveCurve(amount);
  }

  setVolume(vol) {
    this.audioEl.volume = vol;
    if (this.gain && this.ctx) {
      this.gain.gain.setTargetAtTime(vol, this.ctx.currentTime, 0.02);
    }
  }

  setSpeed(rate) {
    this.audioEl.playbackRate = rate;
    if ('preservesPitch' in this.audioEl) {
      this.audioEl.preservesPitch = false;
    }
  }

  sample() {
    if (!this.analyser) return { freq: null, time: null, level: 0, bass: 0 };
    this.analyser.getByteFrequencyData(this.freqData);
    this.analyser.getByteTimeDomainData(this.timeData);

    let sum = 0;
    let bassSum = 0;
    const len = this.freqData.length;
    for (let i = 0; i < len; i++) {
      const v = this.freqData[i] / 255;
      sum += v;
      if (i < 24) bassSum += v;
    }
    return {
      freq: this.freqData,
      time: this.timeData,
      level: sum / len,
      bass: bassSum / 24,
    };
  }
}
