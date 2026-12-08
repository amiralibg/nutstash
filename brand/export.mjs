#!/usr/bin/env node
/* global document */
// Exports every Wisp brand asset from the SVG sources in brand/src.
// Run: pnpm brand   (needs Playwright's Chromium: pnpm --filter @wisp/web exec playwright install chromium)
//
// Mark: a small flame with a bright heart, the light that holds what matters.
// src/mark.svg (with glow) for large sizes, src/mark-small.svg (no blur, bigger heart) for
// 32px and below, src/mark-mono.svg (one colour, heart cut out) for menu bar and tray.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const web = resolve(root, "apps/web");
const { chromium } = createRequire(resolve(web, "package.json"))("@playwright/test");

const ACCENT = "#8d9aff";
const BG = "#000";
const INK = "#f2f2f5";
const out = resolve(here, "out");
const pub = resolve(web, "public");
mkdirSync(out, { recursive: true });

const inner = (file) => {
  const s = readFileSync(resolve(here, "src", file), "utf8");
  return s.slice(s.indexOf(">") + 1, s.lastIndexOf("</svg>"));
};
const LARGE = inner("mark.svg");
const SMALL = inner("mark-small.svg");
const MONO = inner("mark-mono.svg");
/** Icon tiles: near black with a faint periwinkle glow behind the flame. */
const GLOW = `<defs><radialGradient id="w-bg" cx="50%" cy="42%" r="75%"><stop offset="0" stop-color="#1c1f42"/><stop offset="0.55" stop-color="#0a0b17"/><stop offset="1" stop-color="#020203"/></radialGradient></defs>`;
const font = `data:font/woff2;base64,${readFileSync(resolve(web, "node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2")).toString("base64")}`;

/** The mark at `pad`% inset inside a 100×100 box, with an optional background shape. */
function svg({ mark = LARGE, color = ACCENT, bg = null, radius = 0, pad = 0, size = 100 }) {
  const k = (100 - 2 * pad) / 100;
  const back = bg ? `${GLOW}<rect width="100" height="100" rx="${radius}" fill="url(#w-bg)"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" style="color:${color}">${back}<g transform="translate(${pad} ${pad}) scale(${k})">${mark}</g></svg>`;
}

const sources = {
  // App icon tile: dark rounded square with a glow, the flame.
  "app-icon.svg": svg({ bg: BG, radius: 22.5, pad: 14 }),
  // Full-bleed square for places that crop it themselves (Apple touch).
  "app-icon-square.svg": svg({ bg: BG, pad: 14 }),
  // Telegram crops the avatar to a circle: a little more room around the flame.
  "bot-avatar.svg": svg({ bg: BG, pad: 19 }),
  // Android maskable: mark inside the 80 % safe zone.
  "app-icon-maskable.svg": svg({ bg: BG, pad: 24 }),
  // macOS: 824px tile on a 1024 canvas (Big Sur grid), no drop shadow.
  "app-icon-macos.svg": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${GLOW}<rect x="100" y="100" width="824" height="824" rx="185" fill="url(#w-bg)"/><g transform="translate(212 212) scale(6)">${LARGE}</g></svg>`,
  // Tiny sizes: no blur, a bigger heart.
  "favicon.svg": svg({ mark: SMALL, bg: BG, radius: 22.5, pad: 8 }),
  // macOS menu bar template (black on transparent; the system tints it).
  "menubar-template.svg": svg({ mark: MONO, color: "#000", pad: 4 }),
  "tray-light.svg": svg({ mark: MONO, color: "#1a1a1f", pad: 4 }),
  "tray-dark.svg": svg({ mark: MONO, color: INK, pad: 4 }),
};

const wordmark = (h, color = INK) =>
  `<div style="display:flex;align-items:center;gap:${h * 0.28}px;height:${h}px;color:${color}">
     <div style="width:${h}px;height:${h}px">${svg({ size: h })}</div>
     <div style="font:650 ${h * 0.82}px/1 Geist;letter-spacing:-0.035em;margin-top:-${h * 0.1}px">wisp</div>
   </div>`;

const TAGLINE = "Your mind, held for you. Throw anything at it; get back what needs you.";
const banner = ({ w, h, mark, name, line, text = TAGLINE }) => `
  <div style="width:${w}px;height:${h}px;background:${BG};color:${INK};display:flex;align-items:center;justify-content:center;gap:${mark * 0.3}px;
              background-image:radial-gradient(circle at 30% 50%,rgba(111,125,255,.2),transparent 45%),radial-gradient(rgba(255,255,255,.07) 1px,transparent 1px);background-size:auto,26px 26px">
    <div style="width:${mark}px;height:${mark}px">${svg({ size: mark })}</div>
    <div>
      <div style="font:650 ${name}px/1 Geist;letter-spacing:-0.04em">wisp</div>
      <div style="font:400 ${line}px/1.35 Geist;color:#9a9aa6;margin-top:${line * 0.6}px;max-width:15em">${text}</div>
    </div>
  </div>`;

/**
 * Telegram's "What can this bot do?" picture (640×360): the flame over a soft glow, the
 * name, and what the bot does, as Telegram shows it above the description text.
 */
const botBanner = () => `
  <div style="width:640px;height:360px;background:#020203;color:${INK};position:relative;overflow:hidden;font-family:Geist;
              background-image:radial-gradient(ellipse 60% 70% at 50% 30%,rgba(111,125,255,.28),transparent 70%),radial-gradient(rgba(255,255,255,.07) 1px,transparent 1px);background-size:auto,22px 22px">
    <div style="position:absolute;left:50%;top:44px;width:132px;height:132px;transform:translateX(-50%)">${svg({ size: 132 })}</div>
    <div style="position:absolute;inset:auto 0 70px;text-align:center;font:650 62px/1 Geist;letter-spacing:-0.045em">wisp</div>
    <div style="position:absolute;inset:auto 0 34px;text-align:center;font:450 19px/1 Geist;color:#a3a3b0;letter-spacing:-0.01em">Send it anything. It becomes a task on your canvas.</div>
  </div>`;

const css = `@font-face{font-family:Geist;src:url("${font}") format("woff2");font-weight:100 900}
  *{margin:0;box-sizing:border-box} html,body{background:transparent} svg{display:block;width:100%;height:100%}`;

const jobs = [];
const png = (file, size, html) => jobs.push({ file, w: size[0], h: size[1], html });
const tile = (name) => sources[name];
// Web (apps/web/public)
png(`${pub}/apple-touch-icon.png`, [180, 180], tile("app-icon-square.svg"));
png(`${pub}/icon-192.png`, [192, 192], tile("app-icon.svg"));
png(`${pub}/icon-512.png`, [512, 512], tile("app-icon.svg"));
png(`${pub}/icon-maskable-512.png`, [512, 512], tile("app-icon-maskable.svg"));
png(
  `${pub}/og-image.png`,
  [1200, 630],
  banner({ w: 1200, h: 630, mark: 200, name: 120, line: 30 }),
);
// Desktop and Linux
for (const s of [32, 48, 64, 128, 256, 512, 1024])
  png(`${out}/linux/${s}x${s}.png`, [s, s], tile(s <= 32 ? "favicon.svg" : "app-icon.svg"));
for (const s of [16, 32, 64, 128, 256, 512, 1024])
  png(
    `${out}/macos/icon_${s}.png`,
    [s, s],
    s <= 32 ? tile("favicon.svg") : tile("app-icon-macos.svg"),
  );
for (const s of [16, 24, 32, 48, 64, 128, 256])
  png(`${out}/windows/${s}.png`, [s, s], tile(s <= 32 ? "favicon.svg" : "app-icon.svg"));
for (const s of [16, 32, 48]) png(`${out}/favicon/${s}.png`, [s, s], tile("favicon.svg"));
png(`${out}/menubar/iconTemplate.png`, [18, 18], tile("menubar-template.svg"));
png(`${out}/menubar/iconTemplate@2x.png`, [36, 36], tile("menubar-template.svg"));
for (const v of ["light", "dark"])
  for (const s of [16, 32]) png(`${out}/tray/tray-${v}-${s}.png`, [s, s], tile(`tray-${v}.svg`));
// Telegram, GitHub, README
png(`${out}/bot-avatar.png`, [640, 640], tile("bot-avatar.svg"));
png(`${out}/bot-description.png`, [640, 360], botBanner());
png(
  `${out}/github-social.png`,
  [1280, 640],
  banner({ w: 1280, h: 640, mark: 210, name: 128, line: 32 }),
);
png(
  `${out}/readme-header.png`,
  [1600, 400],
  banner({ w: 1600, h: 400, mark: 150, name: 96, line: 26 }),
);
png(`${out}/wordmark.png`, [520, 160], `<div style="padding:24px">${wordmark(112)}</div>`);
png(
  `${out}/wordmark-light.png`,
  [520, 160],
  `<div style="padding:24px">${wordmark(112, "#141620")}</div>`,
);

for (const [name, s] of Object.entries(sources)) writeFileSync(resolve(out, name), s + "\n");
writeFileSync(resolve(pub, "favicon.svg"), sources["favicon.svg"] + "\n");

const browser = await chromium.launch();
const page = await browser.newPage();
for (const j of jobs) {
  mkdirSync(dirname(j.file), { recursive: true });
  await page.setViewportSize({ width: j.w, height: j.h });
  await page.setContent(`<style>${css} body{width:${j.w}px;height:${j.h}px}</style>${j.html}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: j.file,
    omitBackground: true,
    clip: { x: 0, y: 0, width: j.w, height: j.h },
  });
}
await browser.close();

// ICO and ICNS are plain containers of PNGs; build them without extra tools.
function ico(files) {
  const imgs = files.map((f) => readFileSync(f.path));
  const head = Buffer.alloc(6 + 16 * imgs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(imgs.length, 4);
  let offset = head.length;
  imgs.forEach((img, i) => {
    const s = files[i].size;
    const e = 6 + 16 * i;
    head.writeUInt8(s >= 256 ? 0 : s, e);
    head.writeUInt8(s >= 256 ? 0 : s, e + 1);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(img.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += img.length;
  });
  return Buffer.concat([head, ...imgs]);
}
function icns(entries) {
  const chunks = entries.map(([type, path]) => {
    const data = readFileSync(path);
    const h = Buffer.alloc(8);
    h.write(type, 0, "ascii");
    h.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([h, data]);
  });
  const body = Buffer.concat(chunks);
  const h = Buffer.alloc(8);
  h.write("icns", 0, "ascii");
  h.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([h, body]);
}
writeFileSync(
  `${pub}/favicon.ico`,
  ico([16, 32, 48].map((s) => ({ size: s, path: `${out}/favicon/${s}.png` }))),
);
writeFileSync(
  `${out}/windows/icon.ico`,
  ico([16, 24, 32, 48, 64, 128, 256].map((s) => ({ size: s, path: `${out}/windows/${s}.png` }))),
);
writeFileSync(
  `${out}/macos/icon.icns`,
  icns([
    ["icp4", `${out}/macos/icon_16.png`],
    ["icp5", `${out}/macos/icon_32.png`],
    ["icp6", `${out}/macos/icon_64.png`],
    ["ic07", `${out}/macos/icon_128.png`],
    ["ic08", `${out}/macos/icon_256.png`],
    ["ic09", `${out}/macos/icon_512.png`],
    ["ic10", `${out}/macos/icon_1024.png`],
  ]),
);
console.log(`Exported ${jobs.length} PNGs, favicon.ico, icon.ico, icon.icns`);
