// Renders the PNG icons and banners from the SVG sources in docs/brand.
// Run after changing a source: pnpm --filter @nutstash/web brand
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const brand = resolve(root, "docs/brand");
const pub = resolve(here, "../public");
const svg = (name) => readFileSync(resolve(brand, name), "utf8");
// Inlined: a page made with setContent can't load file:// URLs.
const font = `data:font/woff2;base64,${readFileSync(
  resolve(here, "../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"),
).toString("base64")}`;

const css = `
  @font-face { font-family: Inter; src: url("${font}") format("woff2"); font-weight: 100 900; }
  * { margin: 0; box-sizing: border-box; }
  html, body { width: 100%; height: 100%; background: transparent; }
  body { font-family: Inter, sans-serif; -webkit-font-smoothing: antialiased; }
  svg { display: block; width: 100%; height: 100%; }
`;

/** A banner: canvas background, the app icon, the name and one line under it. */
const banner = ({ icon, name, line, gap }) => `
  <div style="height:100%;display:flex;align-items:center;justify-content:center;gap:${gap}px;
              background:#f7f3ec;color:#26221c;padding:0 8%">
    <div style="width:${icon}px;height:${icon}px;flex:none">${svg("icon.svg")}</div>
    <div>
      <div style="font-size:${name}px;font-weight:650;letter-spacing:-0.03em;line-height:1">nutstash</div>
      <div style="font-size:${line}px;line-height:1.35;color:rgb(38 34 28 / .66);margin-top:${line * 0.7}px;
                  max-width:18em;text-wrap:balance">
        Throw thoughts at it. Get back one thing to do.
      </div>
    </div>
  </div>`;

const jobs = [
  // Web
  { out: `${pub}/favicon-32.png`, size: [32, 32], html: svg("icon.svg") }, // → favicon.ico, see README
  { out: `${pub}/apple-touch-icon.png`, size: [180, 180], html: svg("icon-square.svg") },
  { out: `${pub}/icon-192.png`, size: [192, 192], html: svg("icon.svg") },
  { out: `${pub}/icon-512.png`, size: [512, 512], html: svg("icon.svg") },
  { out: `${pub}/icon-maskable-512.png`, size: [512, 512], html: svg("icon-maskable.svg") },
  {
    out: `${pub}/og-image.png`,
    size: [1200, 630],
    html: banner({ icon: 220, name: 96, line: 34, gap: 64 }),
  },
  // Telegram (uploaded by hand in @BotFather, see docs/brand/README.md)
  { out: `${brand}/bot-avatar.png`, size: [640, 640], html: svg("icon-square.svg") },
  {
    out: `${brand}/bot-description.png`,
    size: [640, 360],
    html: banner({ icon: 120, name: 52, line: 19, gap: 34 }),
  },
];

const browser = await chromium.launch();
for (const { out, size, html } of jobs) {
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
  await page.setContent(`<!doctype html><style>${css}</style>${html}`);
  await page.evaluate("document.fonts.ready"); // runs in the page
  await page.screenshot({ path: out, omitBackground: true });
  await page.close();
  console.log("wrote", out.replace(`${root}/`, ""));
}
await browser.close();
