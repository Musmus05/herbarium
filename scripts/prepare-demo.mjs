// Encode both language versions for the landing page and a short French loop for GitHub.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import ffmpeg from "ffmpeg-static";

const names = ["herbarium-demo", "herbarium-demo-en"];
const master = (name) => "docs/demo/" + name + ".mp4";
for (const name of names) {
  if (!existsSync(master(name))) throw new Error("Missing " + master(name) + ". Run node scripts/record-demo.mjs first.");
}
mkdirSync("public/demo", { recursive: true });

function encode(input, args, output) {
  execFileSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", input, "-an", ...args, output], { stdio: "inherit" });
  console.log(output, (statSync(output).size / 1024 / 1024).toFixed(2), "MB");
}

for (const name of names) {
  const web = "public/demo/" + name;
  encode(master(name), [
    "-vf", "scale=1280:-2:flags=lanczos", "-c:v", "libx264", "-preset", "slow",
    "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    "-force_key_frames", "0,3,7,12,17,21,26,31,35,40",
  ], web + ".mp4");
  encode(master(name), [
    "-ss", "1.5", "-frames:v", "1", "-vf", "scale=1280:-2:flags=lanczos", "-c:v", "libwebp", "-quality", "90",
  ], web + "-poster.webp");
}

const [start = "26.4", duration = "4.2"] = process.argv.slice(2);
encode(master(names[0]), [
  "-vf", "trim=start=" + start + ":duration=" + duration + ",setpts=PTS-STARTPTS,fps=12,scale=800:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=192[p];[b][p]paletteuse=dither=sierra2_4a",
  "-loop", "0",
], "docs/demo/herbarium-demo.gif");

// Keep GIF timing arguments independent from the full-length audio mix.
await import("./demo-sound.mjs");
