import { chromium } from "playwright-core";
import { build } from "esbuild";
import { resolve } from "node:path";
import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";

await mkdir("public", { recursive: true });
await copyFile("../../public/frames/forest-login/15.webp", "public/forest.webp");
await build({
  entryPoints: ["fixture.jsx"],
  outfile: "out/app.js",
  bundle: true,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  alias: {
    react: resolve("node_modules/react"),
    "react-dom": resolve("node_modules/react-dom"),
    "@": resolve("../../src"),
  },
  plugins: [
    {
      name: "offline",
      setup(builder) {
        builder.onResolve({ filter: /^(next\/link|@\/lib\/(data|i18n\/server)|\.\.?\/actions)$/ }, () => ({
          path: resolve("fixture.jsx"),
        }));
      },
    },
  ],
});
const font = async (name) => {
  const bytes = await readFile(
    "node_modules/@fontsource-variable/" + name + "/files/" + name + "-latin-wght-normal.woff2",
  );
  return (
    "@font-face{font-family:" +
    name +
    ";font-weight:100 900;src:url(data:font/woff2;base64," +
    bytes.toString("base64") +
    ")}"
  );
};
const styles =
  (await font("source-serif-4")) +
  (await font("hanken-grotesk")) +
  ":root{--font-ui:hanken-grotesk;--font-label:source-serif-4} *{caret-color:transparent!important}";
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
try {
  for (const locale of ["fr", "en"]) {
    const page = await browser.newPage({
      locale: locale === "fr" ? "fr-FR" : "en-GB",
      viewport: { width: 1120, height: 1000 },
      deviceScaleFactor: 3,
    });
    page.on("pageerror", (e) => console.error(e.message));
    await page.route("**/*", (route) => route.abort());
    await page.clock.setFixedTime(new Date("2027-03-02T12:00:00Z"));
    await page.setContent(
      '<html lang="' + locale + '"><body><main style="padding:40px"></main></body></html>',
    );
    await page.addStyleTag({ path: "out/app.css" });
    await page.addStyleTag({ content: styles });
    await page.addScriptTag({ path: "out/app.js" });
    const snap = async (name) => {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(240);
      await page.screenshot({ path: "public/" + locale + "-" + name + ".png" });
    };
    console.log(await page.evaluate(() => navigator.userAgent));
    const data = await page.evaluate(() => window.scene("new"));
    await page.waitForSelector("canvas", { timeout: 12000 });
    await page.waitForTimeout(2600);
    for (const field of ["company", "role"]) {
      const input = page.locator("#" + field);

      await input.fill("");
      await input.focus();
      await page.waitForTimeout(220);
      for (let i = 0; i <= data[field].length; i++) {
        await input.fill(data[field].slice(0, i));
        await input.screenshot({ path: "public/" + locale + "-" + field + i + ".png" });
      }
      await snap(field);
    }
    await page.locator("label:has([value=abroad]) span").click();
    await snap("abroad");
    await page.selectOption("#cv_id", "2");
    await page.locator("#cv_id").blur();
    await page.mouse.move(0, 0);
    await snap("saved");
    await page.clock.setFixedTime(new Date("2027-03-12T12:00:00Z"));
    await page.evaluate(() => window.scene("overview"));
    await snap("overview");
    await page.evaluate(() => window.scene("sent"));
    await page.waitForSelector("canvas", { timeout: 12000 });
    await page.waitForTimeout(2600);
    await snap("sent");
    await page.evaluate(() => window.scene("follow"));
    await snap("follow");
    await page.clock.setFixedTime(new Date("2027-03-13T12:00:00Z"));
    await page.evaluate(() => window.scene("history"));
    await page.waitForSelector("canvas", { timeout: 12000 });
    await page.waitForTimeout(2600);
    await snap("history");
    await page.evaluate(() => window.scene("list"));
    await snap("list");
    await page.selectOption("#filter-status", "interview");
    await page.locator("#filter-status").blur();
    await snap("selected");
    await page.evaluate(() => window.scene("interviews"));
    await snap("interviews");
    await page.close();
  }
  const art = await browser.newPage();
  await art.setContent('<html lang="fr"><body><main></main></body></html>');
  await art.addScriptTag({ path: "out/app.js" });
  for (const stage of ["flower"]) {
    const files = await art.evaluate((s) => window.paint(s), stage);
    for (const [i, data] of files.entries())
      await writeFile("public/" + stage + i + ".webp", Buffer.from(data, "base64"));
  }
} finally {
  await browser.close();
}
