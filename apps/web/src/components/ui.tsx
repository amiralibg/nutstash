import clsx from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "quiet";
};

/** One filled (primary) button per screen. Everything else is ghost or quiet. */
export function Button({ variant = "ghost", className, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={clsx(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-card px-4 font-medium",
        "transition-[transform,background-color,opacity] duration-150 active:scale-[0.97] disabled:opacity-50",
        variant === "primary" && "bg-accent text-body font-semibold text-on-accent",
        variant === "ghost" && "border border-line text-ui text-ink hover:bg-tint",
        variant === "quiet" && "text-ui text-ink-2 hover:text-ink",
        className,
      )}
      {...props}
    />
  );
}

export function Pill({
  tone = "plain",
  children,
}: {
  tone?: "plain" | "accent" | "done";
  children: ReactNode;
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill px-3 py-1 text-caption",
        tone === "plain" && "border border-line text-ink-2",
        tone === "accent" && "bg-accent-soft text-ink",
        tone === "done" && "bg-done-soft text-ink",
      )}
    >
      {children}
    </span>
  );
}

export function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="whitespace-nowrap rounded-pill bg-tint px-2.5 py-0.5 text-micro text-ink-2">
      {children}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={clsx("animate-pulse rounded-card bg-tint", className)} />;
}
