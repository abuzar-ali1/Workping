// Hidden page that plays the reminder alarm (service workers cannot play sound).
// The sound is generated, so no audio file is needed.
// THE WorkPing alarm (sound #11): a clear two-tone chime (A5 then E6), 3 times, repeated every 2.5 seconds
// for 5 seconds – or until the employee cancels it (clicks the notification or the report page, or sends).
// The same sound for every employee and all 3 warnings; after the 3rd warning there is no more alarm.

const ALARM_SECONDS = 5;
const CYCLE = 2.5; // the chime twice -> about 5 seconds

let ctx = null;
let nodes = [];
let endTimer = null;

function stop() {
  for (const n of nodes) {
    try { n.stop(); } catch { /* already stopped */ }
  }
  nodes = [];
  clearTimeout(endTimer);
}

function tone(start, freq, dur, vol) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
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

function chime(t0) {
  for (let i = 0; i < 3; i++) {
    tone(t0 + i * 0.9, 880, 0.22, 0.25);
    tone(t0 + i * 0.9 + 0.25, 1320, 0.32, 0.25);
  }
}

// seconds: how long to ring (5 for a warning).
async function play(seconds) {
  stop();
  ctx = ctx || new AudioContext();
  if (ctx.state === "suspended") await ctx.resume();
  const t0 = ctx.currentTime + 0.05;
  const times = Math.max(1, Math.round(seconds / CYCLE));
  for (let i = 0; i < times; i++) chime(t0 + i * CYCLE);
  endTimer = setTimeout(stop, times * CYCLE * 1000);
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.target !== "offscreen") return;
  if (msg.type === "PLAY") play(Number(msg.seconds) || ALARM_SECONDS);
  if (msg.type === "STOP") stop();
});
