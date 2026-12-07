// Writes public/workping-alarm.wav: the WorkPing alarm (sound #11, ~5 seconds) as a sound file,
// so Android phones can use it as WorkPing's notification sound. Run: node scripts/make-alarm-sound.mjs
import fs from "node:fs";

const RATE = 44100, SECONDS = 5, CYCLE = 2.5, VOL = 0.5;
const buf = new Float32Array(RATE * SECONDS);
function tone(start, freq, dur) {
  for (let i = 0; i < dur * RATE; i++) {
    const t = i / RATE;
    const env = Math.min(1, t / 0.02, (dur - t) / 0.03); // quick fade in/out, no clicks
    const j = Math.floor(start * RATE) + i;
    if (j < buf.length) buf[j] += VOL * Math.max(0, env) * Math.sin(2 * Math.PI * freq * t);
  }
}
for (let c = 0; c * CYCLE < SECONDS - 1; c++) {
  for (let i = 0; i < 3; i++) {
    tone(c * CYCLE + i * 0.9, 880, 0.22);
    tone(c * CYCLE + i * 0.9 + 0.25, 1320, 0.32);
  }
}
const data = Buffer.alloc(buf.length * 2);
buf.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
const h = Buffer.alloc(44);
h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8);
h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
h.write("data", 36); h.writeUInt32LE(data.length, 40);
fs.writeFileSync(new URL("../public/workping-alarm.wav", import.meta.url), Buffer.concat([h, data]));
console.log("Wrote public/workping-alarm.wav");
