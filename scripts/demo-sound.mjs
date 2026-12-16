// Original 16-bar score for the 43-second cut. All sounds are synthesized locally.
import { execFileSync } from "node:child_process";
import { mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ffmpeg from "ffmpeg-static";

const rate = 48000;
const seconds = 43;
const frames = rate * seconds;
const mix = new Float32Array(frames * 2);
const tau = Math.PI * 2;
const hz = (note) => 440 * 2 ** ((note - 69) / 12);
let seed = 721;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}

function voice(start, duration, pan, gain, sample) {
  const offset = Math.round(start * rate);
  const length = Math.min(Math.round(duration * rate), frames - offset);
  const left = gain * Math.sqrt(0.5 - pan / 2);
  const right = gain * Math.sqrt(0.5 + pan / 2);
  for (let i = 0; i < length; i++) {
    const s = sample(i / rate) * Math.min(1, (length - i) / 480);
    mix[2 * (offset + i)] += left * s;
    mix[2 * (offset + i) + 1] += right * s;
  }
}

// A gentle tine attack over a warm, slightly detuned body.
function keys(time, note, level, pan = 0, sustain = 1) {
  const w = tau * hz(note);
  voice(time, sustain * 4, pan, level, (t) => {
    const phase = w * t;
    const ring = Math.exp(-t / sustain);
    const hammer = Math.exp(-t * 13);
    return (
      (1 - Math.exp(-t * 155)) *
      ring *
      (0.72 * Math.sin(phase + 0.33 * hammer * Math.sin(2 * phase)) +
        0.28 * Math.sin(phase * 1.0016) +
        0.26 * ring * Math.sin(2.001 * phase) +
        0.09 * ring ** 2 * Math.sin(3.005 * phase) +
        0.06 * hammer * Math.sin(7.01 * phase))
    );
  });
}

function pluck(time, note, level, pan) {
  const w = tau * hz(note);
  voice(time, 1.1, pan, level, (t) => {
    const p = w * t + 0.08 * Math.exp(-75 * t);
    return (
      (1 - Math.exp(-440 * t)) *
      Math.exp(-4.8 * t) *
      (Math.sin(p) + Math.exp(-10 * t) * (0.32 * Math.sin(2 * p) + 0.21 * Math.sin(3 * p)))
    );
  });
}

// Bass, three inner voices, then the melody as [beat, MIDI pitch].
const score = [
  [
    38,
    54,
    57,
    64,
    [
      [0, 69],
      [1.5, 66],
      [2, 64],
      [3, 62],
    ],
  ],
  [
    37,
    52,
    57,
    61,
    [
      [0.5, 64],
      [2.5, 69],
    ],
  ],
  [
    35,
    54,
    57,
    62,
    [
      [0, 66],
      [1.5, 64],
      [2, 62],
    ],
  ],
  [
    43,
    50,
    59,
    62,
    [
      [0, 59],
      [2, 62],
      [3.5, 64],
    ],
  ],
  [
    42,
    50,
    57,
    62,
    [
      [0, 66],
      [1, 69],
      [2.5, 73],
    ],
  ],
  [
    40,
    52,
    55,
    59,
    [
      [0, 71],
      [1.5, 69],
      [2, 67],
      [3, 64],
    ],
  ],
  [
    43,
    50,
    54,
    59,
    [
      [0, 62],
      [1.5, 66],
      [3, 69],
    ],
  ],
  [
    45,
    52,
    55,
    62,
    [
      [0, 64],
      [2, 61],
    ],
  ],
  [
    35,
    54,
    57,
    62,
    [
      [0, 62],
      [2, 66],
      [3.5, 69],
    ],
  ],
  [
    42,
    52,
    57,
    61,
    [
      [0, 73],
      [1.5, 69],
      [2.5, 64],
    ],
  ],
  [
    43,
    50,
    54,
    59,
    [
      [0, 67],
      [1, 71],
      [2.5, 74],
    ],
  ],
  [
    45,
    54,
    57,
    62,
    [
      [0.5, 69],
      [2, 66],
      [3, 64],
    ],
  ],
  [
    40,
    50,
    55,
    59,
    [
      [0, 64],
      [1.5, 67],
      [2, 71],
    ],
  ],
  [
    43,
    50,
    54,
    59,
    [
      [0, 69],
      [1, 66],
      [2.5, 62],
    ],
  ],
  [
    45,
    52,
    57,
    61,
    [
      [0, 64],
      [1.5, 61],
      [2, 64],
      [3, 69],
    ],
  ],
  [
    38,
    54,
    57,
    64,
    [
      [0, 62],
      [0.5, 66],
      [1, 69],
      [1.5, 74],
    ],
  ],
];
const beat = 60 / 90;
for (const [bar, [bass, low, mid, high, melody]] of score.entries()) {
  const start = 0.065 + 4 * bar * beat;
  const level = bar === 8 || bar === 9 ? 0.79 : 1;
  keys(start, bass, 0.138 * level, 0, 1.08);
  [low, mid, high].forEach((note, i) => {
    keys(start + i * 0.027, note, 0.065 * level, [-0.38, 0.32, -0.15][i], 0.91);
  });
  for (const [at, note] of melody) {
    keys(start + beat * at + random() * 0.017, note, (at === 0 ? 0.142 : 0.114) * level, 0.13, 0.72);
  }
  if (bar > 0 && bar < 15) {
    const pattern = bar % 2 ? [mid, high, low, high] : [low, mid, high, mid];
    pattern.forEach((note, i) => {
      if (i === 3 && bar % 4 === 3) return;
      pluck(
        start + (i + 0.52) * beat + random() * 0.012,
        note,
        (i % 2 ? 0.044 : 0.064) * level,
        i % 2 ? 0.42 : -0.42,
      );
    });
  }
}

// Three small glassy notes as the flowers open, with a final reply on the cover.
for (const [time, note, pan] of [
  [27.91, 78, -0.28],
  [28.14, 81, 0],
  [28.39, 86, 0.28],
  [40.31, 81, 0.16],
]) {
  const w = tau * hz(note);
  voice(
    time,
    2.8,
    pan,
    0.048,
    (t) =>
      (1 - Math.exp(-120 * t)) *
      Math.exp(-2.2 * t) *
      (Math.sin(w * t) + 0.13 * Math.exp(-7 * t) * Math.sin(2.72 * w * t)),
  );
}

// Short stereo reflections only on the music, keeping interface sounds close.
for (const [delay, amount] of [
  [0.043, 0.12],
  [0.071, 0.09],
  [0.128, 0.08],
  [beat * 0.75, 0.095],
]) {
  const d = Math.round(delay * rate) * 2;
  for (let i = d; i < mix.length; i++) mix[i] += amount * mix[(i - d) ^ 1];
}

function tap(time, level, pitch, pan) {
  let smooth = 0;
  voice(time, 0.07, pan, level, (t) => {
    smooth += 0.44 * (random() * 2 - 1 - smooth);
    return (
      (1 - Math.exp(-2600 * t)) *
      (1.65 * smooth * Math.exp(-171 * t) +
        0.6 * Math.sin(tau * pitch * t) * Math.exp(-99 * t) +
        0.24 * Math.sin(tau * 2.73 * pitch * t) * Math.exp(-190 * t))
    );
  });
}
for (const [start, span, count] of [
  [3.46, 1.0, 6],
  [4.78, 1.05, 11],
  [21.54, 2.22, 18],
]) {
  for (let i = 0; i < count; i++) {
    tap(
      start + (i * span) / count + random() * 0.042,
      0.055 + random() * 0.035,
      295 + random() * 235,
      random() * 0.4 - 0.2,
    );
  }
}
for (const t of [6.48, 7.98, 9.02, 11.48, 16.49, 18.08, 19.34, 24.54, 35.22, 36.24, 37.02]) {
  tap(t, 0.16, 870, 0.06);
  tap(t + 0.041, 0.085, 608, -0.06);
}
for (const t of [2.88, 12, 21, 26, 31, 40]) {
  let slow = 0,
    fast = 0;
  voice(t - 0.23, 0.46, 0, 0.057, (u) => {
    const noise = random() * 2 - 1;
    fast += 0.13 * (noise - fast);
    slow += 0.045 * (noise - slow);
    return (fast - slow) * Math.sin((Math.PI * u) / 0.46) ** 3;
  });
}
for (let i = 0; i < frames; i++) {
  const fade = Math.min(1, (frames - i) / (rate * 0.73));
  for (const channel of [0, 1]) mix[i * 2 + channel] = Math.tanh(mix[i * 2 + channel] * 1.35) * fade;
}

// Encode once and reuse the exact same soundtrack for both languages and sizes.
// Mapping only the picture from each input keeps repeated runs idempotent.
const work = mkdtempSync(join(tmpdir(), "herbarium-audio-"));
const audio = join(work, "score.m4a");
const run = (args, input) =>
  execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args], { input });
try {
  run(
    ["-f", "f32le", "-ar", String(rate), "-ac", "2", "-i", "pipe:0", "-c:a", "aac", "-b:a", "192k", audio],
    Buffer.from(mix.buffer),
  );
  for (const folder of ["docs/demo", "public/demo"]) {
    for (const name of ["herbarium-demo", "herbarium-demo-en"]) {
      const file = join(folder, name + ".mp4");
      const output = join(folder, name + ".mix.mp4");
      run([
        "-i",
        file,
        "-i",
        audio,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        output,
      ]);
      renameSync(output, file);
      console.log("Stereo mix", file);
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
