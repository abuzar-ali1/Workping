// Hidden page that plays the reminder sound (service workers cannot play sound).
// The sound is generated, so no audio file is needed. It is always calm: low notes only
// (nothing higher than C5), a soft fade-in and a slow fade-out, no beeps and no siren.
// Two styles, chosen in the extension settings:
//   soft   - very quiet, low bell notes
//   normal - a calm, gentle ding-dong chime
// All 3 reminders play exactly the same peaceful sound; there are only 3 reminders in total.

let ctx = null;
let nodes = [];

function stop() {
  for (const n of nodes) {
    try { n.stop(); } catch { /* already stopped */ }
  }
  nodes = [];
}

// A soft bell note: gentle start, long natural fade-out.
function bell(start, freq, dur, vol) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(vol, start + 0.06);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
  nodes.push(osc);
}

const NOTES = {
  // E4 - G4 - C5, slow and very quiet
  soft: { notes: [330, 392, 523], gap: 0.45, dur: 1.8, vol: 0.07 },
  // G4 - C5 ding-dong, calm
  normal: { notes: [392, 523], gap: 0.5, dur: 1.6, vol: 0.13 },
};

// All 3 reminders play exactly the same sound: same notes, same volume, same length.
function chime(t0, style) {
  const s = NOTES[style] || NOTES.normal;
  s.notes.forEach((f, j) => bell(t0 + j * s.gap, f, s.dur, s.vol));
}

async function play(level, final, style) {
  stop();
  ctx = ctx || new AudioContext();
  if (ctx.state === "suspended") await ctx.resume();
  chime(ctx.currentTime + 0.05, style);
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.target !== "offscreen") return;
  if (msg.type === "PLAY") play(msg.level || 1, !!msg.final, msg.style || "normal");
  if (msg.type === "STOP") stop();
});
