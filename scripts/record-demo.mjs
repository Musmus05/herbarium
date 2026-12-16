// Local, isolated production of both demo masters. See docs/demo/SCENARIO.md.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const npm = process.env.npm_execpath;
for (const task of ["capture", "check", "render"]) {
  const options = { cwd: "scripts/film", stdio: "inherit" };
  if (npm && existsSync(npm)) {
    execFileSync(process.execPath, [npm, "run", task], options);
  } else {
    execFileSync("npm", ["run", task], { ...options, shell: process.platform === "win32" });
  }
}
