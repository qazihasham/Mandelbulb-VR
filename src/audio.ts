import type { Settings } from './settings';

export class AudioEngine {
  private ctx?: AudioContext;
  private master!: GainNode;
  private musicGain!: GainNode;
  private droneGain!: GainNode;
  private thrustGain!: GainNode;
  private thrustFilter!: BiquadFilterNode;
  private musicEl = new Audio();
  private musicSrc?: MediaElementAudioSourceNode;
  private objectUrl?: string;
  private currentTrack = '';

  constructor() {
    this.musicEl.loop = true;
    this.musicEl.crossOrigin = 'anonymous';
  }

  get started(): boolean {
    return !!this.ctx;
  }

  start(s: Settings): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);

    this.musicGain = ctx.createGain();
    this.musicGain.connect(this.master);
    this.musicSrc = ctx.createMediaElementSource(this.musicEl);
    this.musicSrc.connect(this.musicGain);

    this.droneGain = ctx.createGain();
    this.droneGain.connect(this.master);
    this.buildDrone(ctx);

    this.thrustGain = ctx.createGain();
    this.thrustGain.gain.value = 0;
    this.thrustFilter = ctx.createBiquadFilter();
    this.thrustFilter.type = 'bandpass';
    this.thrustFilter.frequency.value = 900;
    this.thrustFilter.Q.value = 0.7;
    const noise = this.noiseSource(ctx);
    noise.connect(this.thrustFilter).connect(this.thrustGain).connect(this.master);

    this.apply(s);
  }

  apply(s: Settings): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.audio.muted ? 0 : 1, t, 0.1);
    this.musicGain.gain.setTargetAtTime(s.audio.music, t, 0.1);
    this.droneGain.gain.setTargetAtTime(s.audio.drone * 0.5, t, 0.3);
    if (s.audio.track && s.audio.track !== this.currentTrack && !s.audio.track.startsWith('file:')) {
      this.playTrack(import.meta.env.BASE_URL + s.audio.track, s.audio.track);
    }
  }

  thrust(amount: number, boost: number, volume: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.thrustGain.gain.setTargetAtTime(amount * volume * 0.05, t, 0.15);
    this.thrustFilter.frequency.setTargetAtTime(380 + 420 * boost + 120 * amount, t, 0.2);
  }

  playFile(file: File): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = URL.createObjectURL(file);
    this.playTrack(this.objectUrl, 'file:' + file.name);
  }

  private playTrack(url: string, id: string): void {
    this.currentTrack = id;
    this.musicEl.src = url;
    void this.musicEl.play().catch((e) => console.warn('Music playback failed', e));
  }

  private buildDrone(ctx: AudioContext): void {
    const out = ctx.createBiquadFilter();
    out.type = 'lowpass';
    out.frequency.value = 900;
    out.connect(this.droneGain);

    const freqs = [55, 82.41, 110.0, 164.81, 220.6];
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i < 2 ? 'sine' : 'triangle';
      osc.frequency.value = f;
      osc.detune.value = (i % 2 ? 1 : -1) * (3 + i * 2);
      const g = ctx.createGain();
      g.gain.value = 0.12 / (1 + i * 0.6);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.03 + i * 0.017;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = g.gain.value * 0.8;
      lfo.connect(lfoGain).connect(g.gain);
      osc.connect(g).connect(out);
      osc.start();
      lfo.start();
    });

    const wind = this.noiseSource(ctx);
    const wf = ctx.createBiquadFilter();
    wf.type = 'bandpass';
    wf.frequency.value = 400;
    wf.Q.value = 0.4;
    const wg = ctx.createGain();
    wg.gain.value = 0.04;
    const sweep = ctx.createOscillator();
    sweep.frequency.value = 0.05;
    const sweepGain = ctx.createGain();
    sweepGain.gain.value = 250;
    sweep.connect(sweepGain).connect(wf.frequency);
    sweep.start();
    wind.connect(wf).connect(wg).connect(out);
  }

  private noiseSource(ctx: AudioContext): AudioBufferSourceNode {
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = (last + 0.08 * (Math.random() * 2 - 1)) / 1.08;
      data[i] = last * 3;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.start();
    return src;
  }
}
