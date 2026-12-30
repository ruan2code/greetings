// All sounds are synthesised with Web Audio; there are no audio files.
export function createSound() {
  let ctx = null;
  let master, noise;
  let muted = false;

  function noiseSource(loop = false) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = loop;
    return source;
  }

  function filter(type, frequency) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    return f;
  }

  // Gain that jumps to `peak` at time `at` and fades out over `length` seconds
  function envelope(peak, at, length) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    return g;
  }

  function waves() {
    const swell = ctx.createGain();
    swell.gain.value = 0.09;
    for (const [rate, depth] of [[0.11, 0.05], [0.17, 0.025]]) {
      const lfo = ctx.createOscillator();
      const amount = ctx.createGain();
      lfo.frequency.value = rate;
      amount.gain.value = depth;
      lfo.connect(amount).connect(swell.gain);
      lfo.start();
    }
    const source = noiseSource(true);
    source.connect(filter('lowpass', 650)).connect(swell).connect(master);
    source.start();
  }

  return {
    // Must be called from a click or key press. Returns false if audio is unavailable.
    start() {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return false;
      try {
        ctx = new Context();
        ctx.resume();
        const limiter = ctx.createDynamicsCompressor();
        master = ctx.createGain();
        master.gain.value = 0.7;
        master.connect(limiter).connect(ctx.destination);
        noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        waves();
        return true;
      } catch {
        ctx = null;
        return false;
      }
    },

    whistle(duration, volume = 1) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const source = noiseSource();
      const band = filter('bandpass', 700);
      band.Q.value = 5;
      band.frequency.exponentialRampToValueAtTime(2400, t + duration);
      source.connect(band).connect(envelope(0.09 * volume, t, duration)).connect(master);
      source.start(t, Math.random() * 2);
      source.stop(t + duration);
    },

    bang(crackle, volume = 1) {
      if (!ctx) return;
      const t = ctx.currentTime + 0.12; // sound arrives a little after the light
      const boom = noiseSource();
      const low = filter('lowpass', 1100);
      low.frequency.setValueAtTime(1100, t);
      low.frequency.exponentialRampToValueAtTime(90, t + 0.9);
      boom.connect(low).connect(envelope(0.75 * volume, t, 1.2)).connect(master);
      boom.start(t, Math.random() * 2);
      boom.stop(t + 1.25);

      const thump = ctx.createOscillator();
      thump.frequency.setValueAtTime(95, t);
      thump.frequency.exponentialRampToValueAtTime(38, t + 0.4);
      thump.connect(envelope(0.5 * volume, t, 0.5)).connect(master);
      thump.start(t);
      thump.stop(t + 0.55);

      if (!crackle) return;
      for (let i = 0; i < 16; i++) {
        const at = t + 0.5 + Math.random() * 1.2;
        const pop = noiseSource();
        pop.connect(filter('highpass', 2500)).connect(envelope(0.1 * volume, at, 0.05)).connect(master);
        pop.start(at, Math.random() * 3);
        pop.stop(at + 0.06);
      }
    },

    toggleMute() {
      muted = !muted;
      if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.7, ctx.currentTime, 0.03);
      return muted;
    },

    pause(hidden) {
      if (ctx) hidden ? ctx.suspend() : ctx.resume();
    },
  };
}
