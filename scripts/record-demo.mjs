// Records the demo of docs/demo/SCENARIO.md with headless Edge, then edits it
// like a screen recorder would: a smoothed cursor with click ripples, zooms
// that follow the action, cuts over the waits, captions and an end card.
//   1. npx supabase start, then reset the demo data (npm run demo:reset)
//   2. npm run build && npx next start -p 3100
//   3. node scripts/record-demo.mjs        -> docs/demo/herbarium-demo.mp4
//   4. npm run demo                        -> web video, poster and README GIF
//   5. npm run demo:reset                  (removes the demo key and records)
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ffmpeg from "ffmpeg-static";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const W = 1440;
const H = 900;
const SCALE = 1.5; // capture density, so zoomed shots stay sharp
const FPS = 30;
const FADE = 0.25; // cross-fade over each cut
const OUT = path.resolve("docs/demo/herbarium-demo.mp4");
const DEMO = { email: "demo@herbarium.test", password: "demo-herbarium-2026" };
const FONT_SERIF = "C:/Windows/Fonts/georgia.ttf";
const FONT_SANS = "C:/Windows/Fonts/segoeui.ttf";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const work = await mkdtemp(path.join(os.tmpdir(), "herbarium-demo-"));
const frameDir = path.join(work, "frames");
await mkdir(frameDir);

// ---------------------------------------------------------------------------
// Browser and DevTools protocol

const browser = spawn(BROWSER, [
  "--headless=new",
  "--remote-debugging-port=9334",
  `--user-data-dir=${path.join(work, "profile")}`,
  "--hide-scrollbars",
  "--no-first-run",
  `--window-size=${W},${H}`,
  "about:blank",
]);

let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try {
    target = (await (await fetch("http://127.0.0.1:9334/json")).json()).find((t) => t.type === "page");
  } catch {
    // Still starting.
  }
}
if (!target) throw new Error("Browser did not start");

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map();
const listeners = new Set();
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  } else listeners.forEach((fn) => fn(msg));
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluate = async (expression) =>
  (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;

// ---------------------------------------------------------------------------
// Overlay injected in every page: the cursor, click ripples, no dev badge,
// and the new agent key hidden (it never appears in a frame).

const OVERLAY = `(() => {
  const css = document.createElement("style");
  css.textContent = "nextjs-portal{display:none!important}" +
    "#demo-cursor{position:fixed;left:0;top:0;width:26px;height:26px;z-index:2147483647;pointer-events:none;" +
    "transition:transform var(--d,300ms) cubic-bezier(.22,1,.36,1),opacity 200ms;filter:drop-shadow(0 2px 3px rgba(0,0,0,.28))}" +
    ".demo-ripple{position:fixed;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;border:2px solid #9a6a14;" +
    "z-index:2147483646;pointer-events:none;animation:demo-ripple 320ms ease-out forwards}" +
    "@keyframes demo-ripple{from{transform:scale(.3);opacity:.9}to{transform:scale(1.5);opacity:0}}" +
    "section[aria-labelledby=agents] [role=status] code{color:transparent!important;position:relative}" +
    "section[aria-labelledby=agents] [role=status] code::after{content:'hbm_\\\\2022\\\\2022\\\\2022\\\\2022\\\\2022\\\\2022\\\\2022\\\\2022\\\\2022\\\\2022\\\\2022\\\\2022\\\\2022\\\\2022\\\\2022\\\\2022';" +
    "position:absolute;left:.75rem;top:.5rem;color:#5c5a52}" +
    "section[aria-labelledby=agents] [role=status] > div[class~=border-t]{display:none!important}";
  const mount = () => {
    document.head.appendChild(css);
    const c = document.createElement("div");
    c.id = "demo-cursor";
    c.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l15 9.5-6.6 1.6-3.7 6.2z" fill="#221f19" stroke="#fbfaf4" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const last = JSON.parse(sessionStorage.getItem("demo-cursor") || "[720,450]");
    c.style.setProperty("--d", "0ms");
    c.style.transform = "translate(" + last[0] + "px," + last[1] + "px)";
    if (sessionStorage.getItem("demo-cursor-hidden")) c.style.opacity = "0";
    document.body.appendChild(c);
    window.__cursor = {
      move(x, y, ms) {
        c.style.setProperty("--d", ms + "ms");
        c.style.transform = "translate(" + x + "px," + y + "px)";
        sessionStorage.setItem("demo-cursor", JSON.stringify([x, y]));
      },
      ripple(x, y) {
        const r = document.createElement("div");
        r.className = "demo-ripple";
        r.style.left = x + "px";
        r.style.top = y + "px";
        document.body.appendChild(r);
        setTimeout(() => r.remove(), 400);
      },
      hide(hidden) {
        c.style.opacity = hidden ? "0" : "1";
        if (hidden) sessionStorage.setItem("demo-cursor-hidden", "1");
        else sessionStorage.removeItem("demo-cursor-hidden");
      },
    };
  };
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
})();`;

// ---------------------------------------------------------------------------
// Screencast. Frames are timed on the video's clock: time spent paused (page
// loads, MCP calls) is removed, and each pause becomes a cross-faded cut.

const frames = [];
const writes = [];
let clockOffset = null; // performance clock (s) minus screencast clock (s), minimum seen
let paused = true;
let pausedTotal = 0; // seconds removed so far
let pauseStarted = 0;
let recordStart = 0;
let resumedAt = 0; // performance clock (s) of the last resume
listeners.add((msg) => {
  if (msg.method !== "Page.screencastFrame") return;
  const { data, metadata, sessionId } = msg.params;
  send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  // Smallest delivery delay seen so far: the closest estimate of when a frame
  // was painted (frames are calibrated while the setup runs, before filming).
  clockOffset = Math.min(clockOffset ?? Infinity, performance.now() / 1000 - metadata.timestamp);
  if (paused) return;
  const at = metadata.timestamp + clockOffset; // on the performance clock
  // Frames painted during a pause can arrive after it: they belong to the cut.
  if (at < resumedAt) return;
  const t = at - recordStart / 1000 - pausedTotal;
  if (t < 0 || (frames.length && t <= frames.at(-1).t)) return;
  const file = path.join(frameDir, `${String(frames.length).padStart(5, "0")}.jpg`);
  frames.push({ file, t });
  writes.push(writeFile(file, Buffer.from(data, "base64")));
});
/** Video time now, in seconds. */
const now = () => (paused ? pauseStarted : performance.now() / 1000) - recordStart / 1000 - pausedTotal;
const cuts = [];
const captions = [];
const chapters = [];

function pause() {
  if (paused) return;
  pauseStarted = performance.now() / 1000;
  paused = true;
}

/** Resumes on a new shot; the screen is repainted so the shot has a first frame. */
async function resume({ cut = true, frame } = {}) {
  pausedTotal += performance.now() / 1000 - pauseStarted;
  resumedAt = performance.now() / 1000;
  paused = false;
  if (cut) cuts.push(now());
  if (frame) zooms.push({ t: now(), z: frame[0], cx: frame[1] / W, cy: frame[2] / H, d: 0 });
  await evaluate(`document.body.style.outline = document.body.style.outline ? "" : "0px solid transparent"`);
  await moveTo(cursor, 0);
}

function caption(text, seconds) {
  captions.push({ text, start: now(), end: now() + seconds });
}

// ---------------------------------------------------------------------------
// Actions

let cursor = [720, 450];
const zooms = []; // { t, z, cx, cy, d } keyframes, cx/cy in 0..1, d = ease seconds

function zoomTo(z, x = cursor[0], y = cursor[1], d = 0.58) {
  zooms.push({ t: now(), z, cx: x / W, cy: y / H, d });
}

async function open(url) {
  const loaded = new Promise((r) => {
    const fn = (msg) => msg.method === "Page.loadEventFired" && (listeners.delete(fn), r());
    listeners.add(fn);
  });
  await send("Page.navigate", { url: BASE + url });
  await loaded;
  await sleep(500);
}

async function waitFor(expression, label, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}; on ${await evaluate("location.pathname")}`);
}

async function waitForPath(match, timeout = 15000) {
  const test = typeof match === "string" ? (p) => p.startsWith(match) : (p) => match.test(p);
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (test(await evaluate("location.pathname"))) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${match}; on ${await evaluate("location.pathname")}`);
}

/** Centre of one element, scrolled into view if needed. */
async function center(selector) {
  const rect = await evaluate(`(() => {
    const el = ${selector};
    if (!el) return null;
    el.scrollIntoView({ block: "nearest" });
    const r = el.getBoundingClientRect();
    return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)];
  })()`);
  if (!rect) throw new Error(`Not found: ${selector}`);
  return rect;
}

async function moveTo([x, y], ms) {
  const distance = Math.hypot(x - cursor[0], y - cursor[1]);
  const d = ms ?? Math.round(Math.min(450, Math.max(180, 150 + distance * 0.32)));
  await evaluate(`window.__cursor && window.__cursor.move(${x}, ${y}, ${d})`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  cursor = [x, y];
  await sleep(d + 35);
}

async function click(selector, { zoom, d } = {}) {
  const point = await center(selector);
  if (zoom) zoomTo(zoom, ...point, d);
  await moveTo(point);
  await sleep(80);
  await evaluate(`window.__cursor && window.__cursor.ripple(${point[0]}, ${point[1]})`);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: point[0], y: point[1], button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point[0], y: point[1], button: "left", clickCount: 1 });
  await sleep(100);
}

async function type(text, delay = 26) {
  for (const ch of text) {
    await send("Input.insertText", { text: ch });
    await sleep(delay + Math.random() * 12);
  }
}

async function choose(selector, value) {
  const point = await center(selector);
  await moveTo(point);
  await evaluate(`window.__cursor && window.__cursor.ripple(${point[0]}, ${point[1]})`);
  await sleep(80);
  await evaluate(`(() => {
    const el = ${selector};
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
}

const q = (css) => `document.querySelector(${JSON.stringify(css)})`;
const byText = (tag, text) => `[...document.querySelectorAll(${JSON.stringify(tag)})].find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}))`;
const AGENTS = q('section[aria-labelledby="agents"]');
const ACTIVITY = `${AGENTS}.querySelector("ol")`;
const HISTORY = `[...document.querySelectorAll("main h2")].find((h) => h.textContent.trim() === "History")?.parentElement.querySelector("ol")`;
const centerScreen = (d) => zoomTo(1, W / 2, H / 2, d);

/** The agent: the official MCP client, using the key created on screen. */
async function agent(token) {
  const client = new Client({ name: "herbarium-demo", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/api/mcp", BASE), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }));
  return {
    async call(name, args) {
      const res = await client.callTool({ name, arguments: args });
      if (res.isError) throw new Error(`${name}: ${res.content?.[0]?.text}`);
      return JSON.parse(res.content[0].text);
    },
    close: () => client.close(),
  };
}

let mcp;
let endsAt = 0;
try {
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: SCALE, mobile: false });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: OVERLAY });
  // The video is in English, so anyone can follow it.
  await send("Network.setCookie", { name: "locale", value: "en", url: BASE });

  // Headless browsers render WebGL in software: use the recorded paintings,
  // which are the same p5.brush strokes. The home page is filmed signed out
  // (signed-in visitors go straight to the app); sign-in happens off camera.
  await open("/");
  await evaluate("localStorage.setItem('herbarium:brush-slow', '1'); sessionStorage.clear()");
  await open("/");
  await evaluate("window.__cursor.hide(true)");

  await send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W * SCALE, maxHeight: H * SCALE, everyNthFrame: 1 });
  await sleep(300);
  recordStart = performance.now();
  pauseStarted = recordStart / 1000;
  await resume({ cut: false });

  // 1. The home page paints itself.
  chapters.push(now());
  zoomTo(1.12, W * 0.62, H * 0.5, 0);
  zoomTo(1, W / 2, H / 2, 2.4);
  await sleep(2800);
  pause();

  await open("/login");
  await evaluate(`(() => {
    const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); };
    set(document.querySelector("#email"), ${JSON.stringify(DEMO.email)});
    set(document.querySelector("#password"), ${JSON.stringify(DEMO.password)});
    document.querySelector("button[value=signin]").click();
  })()`);
  await waitForPath("/app");
  await open("/app");
  await evaluate("window.__cursor.hide(false)");

  // 2. Overview: where applications stand.
  await resume({ frame: [1, W / 2, H / 2] });
  chapters.push(now());
  const pipeline = await center(q("#pipeline"));
  zoomTo(1.18, ...pipeline, 0.9);
  await moveTo(pipeline);
  await sleep(1300);
  centerScreen();
  await click(q("a.rail-ticket"), { zoom: 1.25 });
  await waitForPath("/app/applications/new");
  pause();
  await waitFor(q("#company"), "the form");
  await resume({ frame: [1, W / 2, H / 2] });

  // 3. New application: the specimen label fills in as it is typed.
  chapters.push(now());
  caption("Every application gets its own record", 3.2);
  await click(q("#company"), { zoom: 1.3, d: 0.42 });
  await type("Jardin des Plantes");
  await click(q("#role"));
  await type("Botany internship");
  await click(byText("label", "Research"));
  const preview = await center(q("aside[aria-label] figure"));
  zoomTo(1.12, ...preview, 0.5);
  await moveTo(preview);
  await sleep(700);

  // 4. Interview: the plant blooms.
  chapters.push(now());
  await choose(q("#status"), "interview");
  zoomTo(1.45, ...preview, 0.75);
  await moveTo([preview[0] + 160, preview[1] + 120]);
  await sleep(2300);
  centerScreen();
  await click(q("main form button[type=submit]"), { zoom: 1.2 });
  await waitForPath(/^\/app\/applications\/[0-9a-f-]{36}$/);
  pause();
  await waitFor(q("article aside figure"), "the record");
  await resume({ frame: [1, W / 2, H / 2] });
  const plate = await center(q("article aside figure"));
  await moveTo(plate);
  zoomTo(1.3, ...plate, 0.75);
  await sleep(1900);
  pause();

  // 5. Profile → Agents: a key for Claude.
  await open("/app/profile");
  await evaluate(`${AGENTS}.scrollIntoView({ block: "start" }); window.scrollBy(0, -24)`);
  await sleep(300);
  await resume({ frame: [1, W / 2, H / 2] });
  chapters.push(now());
  caption("New: connect an AI agent (MCP)", 3);
  await click(q("#key-name"), { zoom: 1.28, d: 0.42 });
  await type("Claude", 60);
  await click(`${AGENTS}.querySelector('label:has(input[value="write"])')`);
  await click(`${AGENTS}.querySelector("form button[type=submit]")`);
  await waitFor(`${AGENTS}.querySelector("[role=status] code")`, "the new key");
  // Frame the new key where it is, without scrolling (a scroll is a jump).
  const card = await evaluate(`(() => { const r = ${AGENTS}.querySelector("[role=status]").getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(Math.min(r.top + r.height / 2, 640))]; })()`);
  zoomTo(1.28, ...card, 0.5);
  await sleep(1300);
  const token = await evaluate(`${AGENTS}.querySelector("[role=status] code").textContent.trim()`);
  pause();

  // 6. Claude adds an application through MCP (the wait is cut).
  mcp = await agent(token);
  const created = await mcp.call("create_application", {
    company: "Kew Gardens",
    role: "Plant ecology internship",
    type: "abroad",
    city: "London",
    country: "United Kingdom",
    applied_on: new Date().toISOString().slice(0, 10),
  });
  await open("/app/profile");
  await evaluate(`${ACTIVITY}.scrollIntoView({ block: "center" })`);
  await sleep(300);
  const row = await evaluate(`(() => { const r = ${ACTIVITY}.querySelector("li").getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top + r.height / 2)]; })()`);
  const activity = [row[0] + 430, row[1] + 30];
  await resume({ frame: [1.55, ...activity] });
  chapters.push(now());
  await moveTo([activity[0] + 300, activity[1] + 70], 0);
  caption("Claude adds an application", 2.2);
  await sleep(2300);
  pause();

  // 7. ...and moves it to interview.
  await mcp.call("set_status", { id: created.id, status: "interview" });
  await open("/app/profile");
  await evaluate(`${ACTIVITY}.scrollIntoView({ block: "center" })`);
  await sleep(300);
  await resume({ frame: [1.55, ...activity] });
  caption("…and moves it to interview", 2.6);
  await sleep(1400);
  await click(`${ACTIVITY}.querySelector('a[href="/app/applications/${created.id}"]')`);
  await waitForPath(`/app/applications/${created.id}`);
  pause();
  await waitFor(HISTORY, "the history");
  await resume({ frame: [1, W / 2, H / 2] });

  // 8. The record: its plant, and a history signed by Claude.
  chapters.push(now());
  const kew = await center(q("article aside figure"));
  await moveTo(kew);
  zoomTo(1.25, ...kew, 0.75);
  await sleep(1500);
  const history = await center(HISTORY);
  await evaluate("window.__cursor.hide(true)");
  zoomTo(1.6, history[0] + 60, history[1], 0.65);
  await sleep(2600);
  centerScreen(0.9);
  await sleep(1500);
  endsAt = now();

  await send("Page.stopScreencast");
  await sleep(300);
} finally {
  await mcp?.close().catch(() => {});
  ws.close();
  browser.kill();
}
await Promise.all(writes);

// ---------------------------------------------------------------------------
// Edit: constant frame rate, then zooms that ease between keyframes.

// A still screen sends no frames: the last one lasts until the end.
const duration = Math.max(endsAt, frames.at(-1).t + 0.1);
const gaps = frames.slice(1).filter((f, i) => f.t - frames[i].t > 0.12);
console.log(`capture gaps > 120 ms: ${gaps.length}`);
const concat = frames
  .map((f, i) => `file '${f.file.replaceAll("\\", "/")}'\nduration ${((frames[i + 1]?.t ?? duration) - f.t).toFixed(4)}`)
  .join("\n");
await writeFile(path.join(work, "frames.txt"), `${concat}\nfile '${frames.at(-1).file.replaceAll("\\", "/")}'\n`);

const run = (args) => execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: "inherit" });
const raw = path.join(work, "raw.mp4");
run(["-f", "concat", "-safe", "0", "-i", path.join(work, "frames.txt"),
  "-vf", `scale=${W * SCALE}:${H * SCALE},framerate=fps=${FPS}`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "14", "-pix_fmt", "yuv420p", raw]);

// Each zoom eases from wherever the camera is when it starts, so a zoom that
// begins before the previous one has finished never jumps. A zoom of
// duration 0 is a new framing, used on a cut.
const ease = (u) => {
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
};
const progress = (seg, t) => (seg.d <= 0 ? 1 : ease((t - seg.s) / seg.d));
const keys = ["z", "cx", "cy"];
const segments = [];
for (const k of [...zooms].sort((a, b) => a.t - b.t)) {
  const prev = segments.at(-1);
  const t = Math.max(0, k.t);
  const from = prev ? Object.fromEntries(keys.map((key) => [key, prev.from[key] + (prev.to[key] - prev.from[key]) * progress(prev, t)])) : { z: k.z, cx: k.cx, cy: k.cy };
  segments.push({ s: t, d: k.d, from, to: { z: k.z, cx: k.cx, cy: k.cy } });
}
const valueAt = (key, t) => {
  let seg = segments[0];
  for (const candidate of segments) if (candidate.s <= t) seg = candidate;
  return seg.from[key] + (seg.to[key] - seg.from[key]) * progress(seg, t);
};
const nearCut = (t) => cuts.some((c) => Math.abs(c - t) < 0.1);
const worst = { z: 0, px: 0 };
for (let n = 1; n < Math.ceil(duration * FPS); n++) {
  const [a, b] = [(n - 1) / FPS, n / FPS];
  if (nearCut(b)) continue;
  worst.z = Math.max(worst.z, Math.abs(valueAt("z", b) - valueAt("z", a)));
  worst.px = Math.max(worst.px, Math.abs(valueAt("cx", b) - valueAt("cx", a)) * 1920, Math.abs(valueAt("cy", b) - valueAt("cy", a)) * 1200);
}
console.log(`camera (outside cuts): largest step per frame zoom ${worst.z.toFixed(3)}, pan ${worst.px.toFixed(1)} px`);
const piece = (key) => {
  let expr = String(segments[0].to[key]);
  for (const seg of segments.slice(1)) {
    let value;
    if (seg.d <= 0) value = seg.to[key].toFixed(5);
    else {
      const e = `min(1,max(0,(T-${seg.s.toFixed(3)})/${seg.d}))`;
      value = `${seg.from[key].toFixed(5)}+(${(seg.to[key] - seg.from[key]).toFixed(5)})*(${e}*${e}*(3-2*${e}))`;
    }
    expr = `if(lt(T,${seg.s.toFixed(3)}),${expr},${value})`;
  }
  return expr.replaceAll("T", `(in/${FPS})`);
};
const z = piece("z");
const x = `max(0,min(iw-iw/zoom,(${piece("cx")})*iw-iw/zoom/2))`;
const y = `max(0,min(ih-ih/zoom,(${piece("cy")})*ih-ih/zoom/2))`;

await mkdir(path.dirname(OUT), { recursive: true });
const zoomed = path.join(work, "zoomed.mp4");
run(["-i", raw,
  "-vf", `scale=${W * SCALE * 2}:${H * SCALE * 2}:flags=bicubic,zoompan=z='${z}':x='${x}':y='${y}':d=1:s=1920x1200:fps=${FPS},format=yuv420p`,
  "-c:v", "libx264", "-preset", "slow", "-crf", "16", zoomed]);

// Cuts: the pauses, plus page changes found by a jump in brightness (the
// browser's own view transitions are not captured). Each gets a cross-fade.
const stats = spawnSync(ffmpeg, ["-hide_banner", "-i", zoomed, "-vf", "signalstats,metadata=print:key=lavfi.signalstats.YAVG", "-an", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stderr;
const luma = [...stats.matchAll(/YAVG=([0-9.]+)/g)].map((m) => Number(m[1]));
const total = luma.length;
const cutFrames = cuts.map((c) => Math.round(c * FPS));
for (let n = 1; n < total; n++) {
  if (Math.abs(luma[n] - luma[n - 1]) > 18) cutFrames.push(n);
}
const bounds = [...new Set(cutFrames)]
  .filter((n) => n > FADE * FPS * 2 && n < total - FADE * FPS * 2)
  .sort((a, b) => a - b)
  .filter((n, i, all) => i === 0 || n - all[i - 1] > 15);
const faded = path.join(work, "faded.mp4");
if (bounds.length) {
  const edges = [0, ...bounds, total];
  const parts = edges.slice(0, -1).map((a, i) => `[0:v]trim=start_frame=${a}:end_frame=${edges[i + 1]},setpts=PTS-STARTPTS[s${i}]`);
  let chain = "";
  let label = "s0";
  let length = bounds[0] / FPS;
  bounds.forEach((_, i) => {
    chain += `;[${label}][s${i + 1}]xfade=transition=fade:duration=${FADE}:offset=${(length - FADE).toFixed(3)}[x${i}]`;
    label = `x${i}`;
    length += (edges[i + 2] - edges[i + 1]) / FPS - FADE;
  });
  run(["-i", zoomed, "-filter_complex", parts.join(";") + chain, "-map", `[${label}]`, "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", faded]);
} else {
  run(["-i", zoomed, "-c", "copy", faded]);
}
// Each cross-fade shortens the video by FADE after its cut.
const shift = (t) => t - bounds.filter((n) => n / FPS < t).length * FADE;
const length = total / FPS - bounds.length * FADE;

// Captions and end card, drawn on the finished cut so they stay still while
// the camera moves. Text goes through files so accents need no escaping.
const esc = (p) => p.replaceAll("\\", "/").replace(":", "\\:");
const fade = (a, b, i = 0.2, o = 0.15) => `if(lt(t,${a}),0,if(lt(t,${a + i}),(t-${a})/${i},if(lt(t,${b - o}),1,if(lt(t,${b}),(${b}-t)/${o},0))))`;
const filters = [];
for (const [i, c] of captions.entries()) {
  const file = path.join(work, `caption-${i}.txt`);
  await writeFile(file, c.text, "utf8");
  const [a, b] = [shift(c.start), shift(c.end)].map((v) => Number(v.toFixed(2)));
  filters.push(
    `drawtext=fontfile='${esc(FONT_SANS)}':textfile='${esc(file)}':fontsize=40:fontcolor=0xf7f8f2:` +
      `box=1:boxcolor=0x1e3a2b@0.95:boxborderw=26:x=96:y=h-th-104:alpha='${fade(a, b)}':enable='between(t,${a},${b})'`,
  );
}
const CARD = 2.2;
const cardStart = Number((length - CARD).toFixed(2));
const title = path.join(work, "card-title.txt");
const tagline = path.join(work, "card-tagline.txt");
await writeFile(title, "Herbarium", "utf8");
await writeFile(tagline, "Track every application. Let your agents help.", "utf8");
const card =
  `color=c=0xe9ece2:s=1920x1200:r=${FPS}:d=${length.toFixed(2)},` +
  `drawtext=fontfile='${esc(FONT_SERIF)}':textfile='${esc(title)}':fontsize=132:fontcolor=0x1e3a2b:x=(w-tw)/2:y=h/2-th-10,` +
  `drawbox=x=iw/2-60:y=ih/2+28:w=120:h=3:color=0x9a6a14:t=fill,` +
  `drawtext=fontfile='${esc(FONT_SANS)}':textfile='${esc(tagline)}':fontsize=44:fontcolor=0x221f19:x=(w-tw)/2:y=h/2+66,` +
  `format=yuva420p,fade=t=in:st=${cardStart}:d=0.5:alpha=1[card]`;
const graph = `${card};[0:v]${filters.length ? filters.join(",") : "null"}[v];[v][card]overlay=0:0:shortest=1,format=yuv420p[out]`;
run(["-i", faded, "-filter_complex", graph, "-map", "[out]", "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", OUT]);

console.log(`frames: ${frames.length}, length: ${length.toFixed(1)} s, cuts: ${bounds.map((n) => (n / FPS).toFixed(1)).join(" ")}`);
console.log(`chapters: [${chapters.map((c) => Math.max(0, Math.round(shift(c)))).join(", ")}]`);
console.log(`captions: ${captions.map((c) => `${shift(c.start).toFixed(1)}-${shift(c.end).toFixed(1)}`).join(" ")}`);
console.log(`saved ${OUT}`);
await rm(work, { recursive: true, force: true }).catch(() => {});
