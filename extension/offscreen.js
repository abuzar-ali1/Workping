// Hidden page that plays the reminder alarm (service workers cannot play sound).
// The sound is generated, so no audio file is needed. Higher warning level = louder and longer.

let ctx = null;
let stopAt = 0;
let nodes = [];

function stop() {
  for (const n of nodes) {
    try { n.stop(); } catch { /* already stopped */ }
  }
  nodes = [];
  stopAt = 0;
}

function beep(start, freq, dur, vol, type = "square") {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(vol, start + 0.02);
  gain.gain.setValueAtTime(vol, start + dur - 0.03);
  gain.gain.linearRampToValueAtTime(0, start + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + dur + 0.01);
  nodes.push(osc);
}

function siren(start, seconds, vol) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sawtooth";
  for (let t = 0; t < seconds; t += 1) {
    osc.frequency.setValueAtTime(650, start + t);
    osc.frequency.linearRampToValueAtTime(1250, start + t + 0.5);
    osc.frequency.linearRampToValueAtTime(650, start + t + 1);
  }
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(vol, start + 0.05);
  gain.gain.setValueAtTime(vol, start + seconds - 0.1);
  gain.gain.linearRampToValueAtTime(0, start + seconds);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + seconds + 0.05);
  nodes.push(osc);
}

async function play(level, final) {
  stop();
  ctx = ctx || new AudioContext();
  if (ctx.state === "suspended") await ctx.resume();
  const t0 = ctx.currentTime + 0.05;

  if (level <= 1) {
    // Friendly two-tone chime, 3 times.
    for (let i = 0; i < 3; i++) {
      beep(t0 + i * 0.9, 880, 0.22, 0.25, "sine");
      beep(t0 + i * 0.9 + 0.25, 1320, 0.32, 0.25, "sine");
    }
  } else if (level === 2 && !final) {
    // Alarm-clock beeping, ~5 seconds.
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) beep(t0 + i * 1 + j * 0.13, 1000, 0.08, 0.35);
  } else {
    // Final warning: siren then fast beeps, ~8 seconds.
    siren(t0, 5, 0.3);
    for (let i = 0; i < 12; i++) beep(t0 + 5.2 + i * 0.22, 1400, 0.12, 0.4);
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.target !== "offscreen") return;
  if (msg.type === "PLAY") play(msg.level || 1, !!msg.final);
  if (msg.type === "STOP") stop();
});
