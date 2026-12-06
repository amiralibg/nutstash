const CHEERS = ["Nice ✓", "Done!", "One less thing", "Look at you", "Brain: lighter"];
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The reward pill that floats up from a ticked box. */
export function pop(x: number, y: number, text?: string): void {
  const p = document.createElement("div");
  p.className = "pop";
  p.textContent = text ?? CHEERS[Math.floor(Math.random() * CHEERS.length)]!;
  p.style.left = `${x + 14}px`;
  p.style.top = `${y - 30}px`;
  document.body.append(p);
  if (reduced()) {
    setTimeout(() => p.remove(), 1200);
    return;
  }
  p.animate(
    [
      { opacity: 0, transform: "translateY(8px) rotate(-6deg) scale(.7)" },
      { opacity: 1, transform: "translateY(-10px) rotate(-4deg) scale(1.1)", offset: 0.25 },
      { opacity: 0, transform: "translateY(-50px) rotate(-2deg)" },
    ],
    { duration: 1300, easing: "ease-out" },
  ).onfinish = () => p.remove();
}

/** A `remember:` line flying from the canvas into the brief's memory. */
export function absorb(text: string, from: DOMRect | null, to: Element | null): void {
  if (!from || reduced()) return;
  const gh = document.createElement("div");
  gh.className = "wisp-glass ghost";
  gh.textContent = text;
  gh.style.left = `${from.left}px`;
  gh.style.top = `${from.top}px`;
  document.body.append(gh);
  const o = (to ?? document.body).getBoundingClientRect();
  gh.animate(
    [
      { transform: "translate(0,0) scale(1)", opacity: 1 },
      {
        transform: `translate(${o.left + 40 - from.left}px,${o.top - from.top}px) scale(.15)`,
        opacity: 0.2,
      },
    ],
    { duration: 900, easing: "cubic-bezier(.6,0,.4,1)" },
  ).onfinish = () => {
    gh.remove();
    to?.classList.add("gulp");
    setTimeout(() => to?.classList.remove("gulp"), 700);
  };
}
