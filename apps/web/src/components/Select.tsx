import * as RSelect from "@radix-ui/react-select";
import clsx from "clsx";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";

export type SelectOption = { value: string; label: string };

type Props = {
  id: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  /** `field` sits in a form row with a border; `inline` is bare text at the end of a settings row. */
  variant?: "field" | "inline";
  className?: string;
  /** Shown while nothing is chosen. */
  placeholder?: string;
};

/** The app's dropdown. Radix handles keyboard, typeahead, focus and the screen-reader roles. */
export function Select({
  id,
  value,
  options,
  onChange,
  variant = "field",
  className,
  placeholder,
}: Props) {
  // Inside a modal <dialog> everything outside it is inert, so the menu renders in the dialog.
  const [container, setContainer] = useState<HTMLElement | null>(null);
  return (
    <RSelect.Root value={value} onValueChange={onChange}>
      <RSelect.Trigger
        ref={(el) => setContainer(el?.closest("dialog") ?? null)}
        id={id}
        className={clsx(
          "group inline-flex min-h-11 min-w-0 items-center gap-2 rounded-card text-start",
          "transition-[background-color,border-color] duration-150 data-[state=open]:bg-tint",
          variant === "field" && "border border-line bg-surface px-3 text-body hover:bg-tint",
          variant === "inline" && "-me-2 px-2 text-body text-ink-2 hover:text-ink",
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate">
          <RSelect.Value placeholder={placeholder} />
        </span>
        <RSelect.Icon className="shrink-0 text-ink-3 transition-transform duration-150 group-data-[state=open]:rotate-180">
          <ChevronDown aria-hidden size={16} strokeWidth={1.8} />
        </RSelect.Icon>
      </RSelect.Trigger>
      <RSelect.Portal container={container ?? undefined}>
        <RSelect.Content
          position="popper"
          align={variant === "inline" ? "end" : "start"}
          sideOffset={6}
          collisionPadding={12}
          className={clsx(
            "z-50 max-h-[min(22rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)]",
            "overflow-hidden rounded-card border border-line bg-surface text-ink",
            "origin-[var(--radix-select-content-transform-origin)] motion-safe:animate-[select-in_140ms_ease-out]",
          )}
        >
          <RSelect.ScrollUpButton className="flex h-7 items-center justify-center text-ink-3">
            <ChevronUp aria-hidden size={16} />
          </RSelect.ScrollUpButton>
          <RSelect.Viewport className="p-1">
            {options.map((o) => (
              <RSelect.Item
                key={o.value}
                value={o.value}
                className={clsx(
                  "relative flex min-h-10 cursor-default select-none items-center gap-3 rounded-item ps-3 pe-9 text-ui outline-none",
                  "data-[highlighted]:bg-tint data-[state=checked]:font-medium",
                )}
              >
                <RSelect.ItemText>{o.label}</RSelect.ItemText>
                <RSelect.ItemIndicator className="absolute end-3 text-ink">
                  <Check aria-hidden size={15} strokeWidth={2} />
                </RSelect.ItemIndicator>
              </RSelect.Item>
            ))}
          </RSelect.Viewport>
          <RSelect.ScrollDownButton className="flex h-7 items-center justify-center text-ink-3">
            <ChevronDown aria-hidden size={16} />
          </RSelect.ScrollDownButton>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  );
}
