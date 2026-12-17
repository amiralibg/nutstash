import type { ReactNode } from "react";

/** Stroke icons in the prototype's hand: 24px grid, 1.8 stroke, round caps. */
export function Icon({ children, size = 17 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

export const icons = {
  pin: (
    <>
      <path d="M9 3.5h6l-1 5 3.5 3.5h-11L10 8.5z" />
      <path d="M12 12v8.5" />
    </>
  ),
  stack: (
    <>
      <rect x="4" y="4" width="16" height="4" rx="1.5" />
      <rect x="4" y="10" width="16" height="4" rx="1.5" />
      <rect x="4" y="16" width="16" height="4" rx="1.5" />
    </>
  ),
  tidy: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="17" height="7" rx="1.5" />
    </>
  ),
  move: <path d="M5.5 3.5l13 6.3-5.7 1.9-1.9 5.8z" />,
  write: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="M14 6l4 4" />
    </>
  ),
  task: (
    <>
      <path d="M12 3.5c4.8 0 8.5 3.6 8.5 8.4s-3.8 8.6-8.6 8.6S3.5 16.7 3.5 12 7.3 3.5 12 3.5" />
      <path d="M8 12.5l3 3 5.5-6.5" />
    </>
  ),
  draw: <path d="M3 17c3-6 6-9 8-7s-3 7 0 8 6-6 10-9" />,
  erase: (
    <>
      <path d="M8 20h11" />
      <path d="M4.5 14.5l8-8 6 6-6.5 6.5h-4z" />
    </>
  ),
  add: <path d="M12 5v14M5 12h14" />,
  rect: (
    <path d="M4.5 6.2c5-.6 10-.5 15 .1.4 4 .3 8-.1 11.6-5 .4-10 .4-14.8-.1-.4-3.9-.4-7.8-.1-11.6z" />
  ),
  ellipse: (
    <path d="M20 12c0 3.6-3.6 6.3-8 6.3S4 15.7 4 12.2 7.6 5.8 12.2 5.8c4.3.1 7.8 2.6 7.8 6.4" />
  ),
  arrow: (
    <>
      <path d="M4.5 18.5C9 14.6 13.4 10.3 18.6 5.6" />
      <path d="M11.8 5.4l6.8.2-.1 6.9" />
    </>
  ),
  brief: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5" />
    </>
  ),
  archive: (
    <>
      <rect x="3.5" y="4" width="17" height="4.5" rx="1.4" />
      <path d="M5 8.5v9a2.5 2.5 0 0 0 2.5 2.5h9a2.5 2.5 0 0 0 2.5-2.5v-9M10 12.5h4" />
    </>
  ),
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  trash: (
    <path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.8 11.4A2 2 0 0 0 9.3 20.2h5.4a2 2 0 0 0 2-1.8L17.5 7" />
  ),
  fit: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  help: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.6 9.5a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.5v.4M12 17.2v.1" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4.2-4.2" />
    </>
  ),
  text: <path d="M5 6h14M12 6v13" />,
  image: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="4" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="M4 17l5-4 4 3 3-2 4 3" />
    </>
  ),
  timer: (
    <>
      <circle cx="12" cy="13" r="7.5" />
      <path d="M12 9.5V13l2.5 2M10 2.5h4" />
    </>
  ),
  link: (
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  ),
  voice: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </>
  ),
  habit: <path d="M4 19V11M9.5 19V6M15 19v-5M20.5 19V9" />,
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  canvas: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="9" cy="10" r="2.2" />
      <path d="M13.5 15h4M13.5 11.5h4" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" />
    </>
  ),
};
