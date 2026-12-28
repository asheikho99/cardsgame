// The ticking clock. The sound is made here, so there is no file to load.
let audio: AudioContext | null = null;
let on = true;
try { on = localStorage.getItem('smudge:sound') !== 'off'; } catch { /* then it is on */ }

// Browsers only allow sound after the first click or key.
const wake = () => {
  try { audio ??= new AudioContext(); if (audio.state === 'suspended') void audio.resume(); } catch { /* this browser has no sound */ }
};
addEventListener('pointerdown', wake);
addEventListener('keydown', wake);

export const soundOn = () => on;
export function setSound(next: boolean) {
  on = next;
  try { localStorage.setItem('smudge:sound', on ? 'on' : 'off'); } catch { /* it still works for this visit */ }
}

/** One tick, `wait` seconds from now: they are planned ahead, so they stay even. Every other one is lower, like a clock. */
export function tick(wait: number, low: boolean, loud: boolean) {
  if (!on || audio?.state !== 'running') return;
  const at = audio.currentTime + wait, o = audio.createOscillator(), g = audio.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(low ? 1250 : 1700, at);
  o.frequency.exponentialRampToValueAtTime(low ? 520 : 700, at + 0.04);
  g.gain.setValueAtTime(loud ? 0.22 : 0.07, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
  o.connect(g).connect(audio.destination);
  o.start(at);
  o.stop(at + 0.07);
}
