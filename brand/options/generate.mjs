// Generates the mark options as SVG: tapered freehand strokes drawn as filled outlines.
// node brand/options/generate.mjs
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ACCENT = "#8d9aff";
const BG = "#000";

/** Point on a chain of cubic Bézier segments [[p0,c1,c2,p1], ...] at t in [0,1]. */
function sample(segs, n) {
  const pts = [];
  for (let s = 0; s < segs.length; s++) {
    const [a, b, c, d] = segs[s];
    for (let i = 0; i <= n; i++) {
      if (s > 0 && i === 0) continue;
      const t = i / n,
        u = 1 - t;
      pts.push([
        u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
        u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
      ]);
    }
  }
  return pts;
}

/** Filled outline of a stroke whose width follows width(t), t = 0 at the start. */
const bbox = [];

/** Filled outline (see above). Points are also collected into `bbox` for fitting. */
function taper(segs, width, n = 60) {
  const p = sample(segs, n);
  const L = [],
    R = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[Math.max(0, i - 1)],
      b = p[Math.min(p.length - 1, i + 1)];
    let nx = -(b[1] - a[1]),
      ny = b[0] - a[0];
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    const w = width(i / (p.length - 1)) / 2;
    L.push([p[i][0] + nx * w, p[i][1] + ny * w]);
    R.push([p[i][0] - nx * w, p[i][1] - ny * w]);
  }
  const f = (q) => `${q[0].toFixed(2)} ${q[1].toFixed(2)}`;
  const w0 = width(0) / 2;
  let d = `M${f(L[0])}`;
  for (const q of L.slice(1)) d += `L${f(q)}`;
  for (const q of R.reverse()) d += `L${f(q)}`;
  // round cap at the start
  d += `A${w0.toFixed(2)} ${w0.toFixed(2)} 0 0 0 ${f(L[0])}Z`;
  for (const q of [...L, ...R]) bbox.push(q);
  return d;
}

const tile = (inner, { bg = BG, r = 22.5 } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="${r}" fill="${bg}"/>${inner}</svg>`;
const path = (d, fill = ACCENT, extra = "") => `<path d="${d}" fill="${fill}"${extra}/>`;

/** Each option builds its inner SVG; the points it draws are collected for fitting. */
const options = {
  // A: one freehand stroke that rises, loops once and thins to nothing.
  "a-stroke": () =>
    path(
      taper(
        [
          [
            [18, 84],
            [30, 70],
            [58, 76],
            [62, 56],
          ],
          [
            [62, 56],
            [66, 36],
            [38, 32],
            [40, 50],
          ],
          [
            [40, 50],
            [42, 64],
            [70, 58],
            [84, 16],
          ],
        ],
        (t) => 13 * Math.pow(1 - t, 1.1) + 0.15,
        48,
      ),
    ),
  // B: a dot with a fading trail behind it (tiny sizes).
  "b-dot-trail": () => {
    bbox.push([58, 22], [82, 46]);
    return (
      path(
        taper(
          [
            [
              [70, 34],
              [52, 44],
              [44, 66],
              [18, 80],
            ],
          ],
          (t) => 24 * Math.pow(1 - t, 1.5),
          48,
        ),
        ACCENT,
        ` opacity="0.45"`,
      ) + `<circle cx="70" cy="34" r="12" fill="${ACCENT}"/>`
    );
  },
  // C: a smoke curl that opens outward and fades.
  "c-curl": () =>
    path(
      taper(
        [
          [
            [58, 20],
            [42, 18],
            [26, 30],
            [27, 46],
          ],
          [
            [27, 46],
            [28, 64],
            [50, 70],
            [60, 58],
          ],
          [
            [60, 58],
            [68, 48],
            [62, 33],
            [50, 37],
          ],
          [
            [50, 37],
            [42, 40],
            [44, 50],
            [52, 50],
          ],
        ],
        (t) => 0.15 + 12 * Math.pow(t, 0.0) * Math.pow(1 - t, 1.2),
        48,
      ),
    ),
  // D: a lowercase w written in one stroke that trails off upward.
  "d-w": () =>
    path(
      taper(
        [
          [
            [20, 38],
            [22, 56],
            [28, 70],
            [34, 70],
          ],
          [
            [34, 70],
            [41, 70],
            [44, 50],
            [48, 46],
          ],
          [
            [48, 46],
            [52, 50],
            [55, 70],
            [62, 70],
          ],
          [
            [62, 70],
            [72, 70],
            [78, 42],
            [84, 24],
          ],
        ],
        (t) => 10 * Math.pow(1 - t, 0.9) + 0.15,
        48,
      ),
    ),
  // E: two strands rising like a flame wisp, the second fainter.
  "e-strands": () =>
    path(
      taper(
        [
          [
            [40, 84],
            [24, 66],
            [46, 54],
            [44, 40],
          ],
          [
            [44, 40],
            [43, 30],
            [52, 22],
            [60, 12],
          ],
        ],
        (t) => 13 * Math.pow(1 - t, 1.1) + 0.15,
        48,
      ),
    ) +
    path(
      taper(
        [
          [
            [48, 84],
            [66, 70],
            [56, 56],
            [72, 36],
          ],
        ],
        (t) => 9 * Math.pow(1 - t, 1.3) + 0.15,
        48,
      ),
      ACCENT,
      ` opacity="0.5"`,
    ),
};

const fitted = {};
for (const [name, build] of Object.entries(options)) {
  bbox.length = 0;
  const inner = build();
  fitted[name] = [inner, [...bbox]];
}

/** Scales and centres a mark so its bounds fill `pad`..100-`pad`. */
function fit(inner, pts, pad = 16) {
  const xs = pts.map((q) => q[0]),
    ys = pts.map((q) => q[1]);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  const k = (100 - 2 * pad) / Math.max(x1 - x0, y1 - y0);
  const tx = 50 - ((x0 + x1) / 2) * k,
    ty = 50 - ((y0 + y1) / 2) * k;
  return `<g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${k.toFixed(4)})">${inner}</g>`;
}

for (const [name, [inner, pts]] of Object.entries(fitted)) {
  writeFileSync(resolve(here, `${name}.svg`), tile(fit(inner, pts)) + "\n");
  writeFileSync(
    resolve(here, `${name}-mark.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${fit(inner, pts, 4)}</svg>\n`,
  );
}
console.log(Object.keys(fitted).join("\n"));
