// Hidden page that plays the reminder alarm (service workers cannot play sound).
// The sound is generated, so no audio file is needed.
// Three styles, chosen in the extension settings:
//   soft   – quiet, gentle bell notes (same calm sound for every warning, a bit longer at the end)
//   normal – a clear, pleasant chime that repeats a little more with each warning
//   loud   – chime, then alarm-clock beeping, then a siren for the final warning

let ctx = null;
let nodes = [];

function stop() {
  for (const n of nodes) {
    try { n.stop(); } catch { /* already stopped */ }
  }
  nodes = [];
}

// A flat beep (used by the loud style).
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

// A bell-like note that fades out naturally (used by the soft and normal styles).
function bell(start, freq, dur, vol, type = "sine") {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(vol, start + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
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

function soft(t0, level, final) {
  // C5 – E5 – G5, quiet and slow. Played 2 times, 3 times for later warnings, 4 for the final one.
  const times = final ? 4 : level >= 2 ? 3 : 2;
  for (let i = 0; i < times; i++) {
    const t = t0 + i * 1.6;
    bell(t, 523, 1.2, 0.09);
    bell(t + 0.28, 659, 1.2, 0.09);
    bell(t + 0.56, 784, 1.4, 0.09);
  }
}

function normal(t0, level, final) {
  // Ding-dong chime, clear but not harsh. 3 times, 4 for later warnings, then a longer pattern for the final one.
  const times = final ? 6 : level >= 2 ? 4 : 3;
  const vol = final ? 0.24 : 0.2;
  for (let i = 0; i < times; i++) {
    const t = t0 + i * 1.1;
    bell(t, 784, 0.7, vol, "triangle");
    bell(t + 0.32, 1047, 0.9, vol, "triangle");
    if (final) bell(t + 0.64, 1319, 0.8, vol * 0.8, "triangle");
  }
}

function loud(t0, level, final) {
  if (level <= 1) {
    // Two-tone chime, 3 times.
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

async function play(level, final, style) {
  stop();
  ctx = ctx || new AudioContext();
  if (ctx.state === "suspended") await ctx.resume();
  const t0 = ctx.currentTime + 0.05;
  (style === "soft" ? soft : style === "loud" ? loud : normal)(t0, level, final);
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.target !== "offscreen") return;
  if (msg.type === "PLAY") play(msg.level || 1, !!msg.final, msg.style || "normal");
  if (msg.type === "STOP") stop();
});
