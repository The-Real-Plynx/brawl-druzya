// Короткие звуки, синтезированные прямо в браузере (без файлов).
let ctx = null;
let master = 1; // громкость из настроек, 0..1
export function setVolume(v) { master = Math.max(0, Math.min(1, v)); }
export function unlock() {
  if (!ctx) { try { ctx = new AudioContext(); } catch { return; } }
  if (ctx.state === 'suspended') ctx.resume();
}
function tone({ f0, f1, dur, type = 'square', vol = 0.12, noise = false }) {
  if (!ctx || ctx.state !== 'running' || master <= 0) return;
  vol *= master;
  const t = ctx.currentTime, g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  g.connect(ctx.destination);
  let src;
  if (noise) {
    const b = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    src = ctx.createBufferSource(); src.buffer = b;
    const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = f0;
    src.connect(fl); fl.connect(g);
  } else {
    src = ctx.createOscillator(); src.type = type;
    src.frequency.setValueAtTime(f0, t);
    src.frequency.exponentialRampToValueAtTime(f1, t + dur);
    src.connect(g);
  }
  src.start(t); src.stop(t + dur);
}
export const shoot = () => tone({ f0: 900, f1: 220, dur: 0.12, vol: 0.06 });
export const hit = () => tone({ f0: 1400, dur: 0.08, noise: true, vol: 0.12 });
export const hurt = () => tone({ f0: 220, f1: 90, dur: 0.18, type: 'sawtooth', vol: 0.1 });
export const kill = () => { tone({ f0: 660, f1: 990, dur: 0.15, type: 'triangle', vol: 0.15 }); setTimeout(() => tone({ f0: 990, f1: 1320, dur: 0.2, type: 'triangle', vol: 0.15 }), 120); };
export const die = () => tone({ f0: 400, f1: 60, dur: 0.6, type: 'sawtooth', vol: 0.1 });
export const gadget = () => { tone({ f0: 500, f1: 1500, dur: 0.18, type: 'triangle', vol: 0.12 }); setTimeout(() => tone({ f0: 1200, f1: 700, dur: 0.12, type: 'triangle', vol: 0.08 }), 90); };
export const thud = () => { tone({ f0: 160, f1: 50, dur: 0.3, type: 'sine', vol: 0.25 }); tone({ f0: 600, dur: 0.2, noise: true, vol: 0.12 }); };
export const tick = () => tone({ f0: 1100, f1: 1500, dur: 0.07, type: 'triangle', vol: 0.1 }); // круг заряда Доминика заполнился
