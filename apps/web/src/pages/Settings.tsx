import type { Me, ProjectsResponse } from "@wisp/shared";
// The subpath keeps zod and the triage code out of the web bundle.
import { MAX_DAILY_PICKS } from "@wisp/shared/limits";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Select } from "../components/Select.js";
import { useToast } from "../components/Toast.js";
import { Button, Skeleton } from "../components/ui.js";
import { api } from "../lib/api.js";
import { useProjects, useProjectsMutation, useSaveSettings } from "../lib/projects.js";
import { canFullscreen, fullscreenPref, homeScreenStatus, setFullscreen } from "../lib/miniapp.js";
import { useMe } from "../lib/session.js";
import { telegram } from "../lib/telegram.js";

// Intl leaves out plain UTC, which is the server default.
const ZONES = ["UTC", ...Intl.supportedValuesOf("timeZone")].map((z) => ({
  value: z,
  label: z.replace(/_/g, " "),
}));

/** − n +, saved a moment after the last change so tapping + five times saves once. */
function PicksStepper({ value, onSave }: { value: number; onSave: (n: number) => void }) {
  const { t } = useTranslation();
  const [n, setN] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const change = (next: number, delay = 600) => {
    const clamped = Math.min(Math.max(Math.round(next) || 1, 1), MAX_DAILY_PICKS);
    setN(clamped);
    clearTimeout(timer.current);
    if (clamped !== value) timer.current = setTimeout(() => onSave(clamped), delay);
  };
  const step =
    "grid size-9 place-items-center rounded-pill border border-line text-ink-2 transition-colors duration-150 hover:bg-tint hover:text-ink disabled:opacity-40";
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        className={step}
        aria-label={t("settings.picksLess")}
        disabled={n <= 1}
        onClick={() => change(n - 1)}
      >
        <Minus aria-hidden size={16} strokeWidth={1.8} />
      </button>
      <input
        id="picks"
        type="number"
        inputMode="numeric"
        min={1}
        max={MAX_DAILY_PICKS}
        value={n}
        onChange={(e) => setN(Number(e.target.value))}
        onBlur={(e) => change(Number(e.target.value), 0)}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="w-11 rounded-card bg-transparent py-1 text-center text-body tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button
        type="button"
        className={step}
        aria-label={t("settings.picksMore")}
        disabled={n >= MAX_DAILY_PICKS}
        onClick={() => change(n + 1)}
      >
        <Plus aria-hidden size={16} strokeWidth={1.8} />
      </button>
    </div>
  );
}

function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 ms-1 text-micro uppercase tracking-wide text-ink-3">{title}</h2>
      <div className="divide-y divide-line rounded-card border border-line bg-surface">
        {children}
      </div>
      {note && <p className="mx-1 mt-1.5 text-micro text-ink-3 text-pretty">{note}</p>}
    </section>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-13 items-center justify-between gap-4 px-4 py-2">
      <label htmlFor={htmlFor} className="text-body">
        {label}
      </label>
      {children}
    </div>
  );
}

const inputClass = "rounded-card bg-transparent text-end text-body text-ink-2 tabular-nums";

export function Settings() {
  const { t } = useTranslation();
  const me = useMe().data!;
  const save = useSaveSettings();
  const toast = useToast();
  const client = useQueryClient();
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const set = (patch: Partial<Me>) =>
    save.mutate(patch as never, {
      onSuccess: () => toast(`✓ ${t("settings.saved")}`),
      onError: (e) => toast(e.message),
    });
  const time = (key: "morningAt" | "eveningAt" | "quietStart" | "quietEnd", label: string) => (
    <Field label={label} htmlFor={key}>
      <input
        id={key}
        type="time"
        defaultValue={me[key]}
        onBlur={(e) =>
          e.target.value && e.target.value !== me[key] && set({ [key]: e.target.value })
        }
        className={inputClass}
      />
    </Field>
  );

  return (
    <div className="pb-8 desk:max-w-2xl desk:pt-2">
      <h1 className="mt-7 text-title font-semibold">{t("settings.title")}</h1>

      <Section title={t("settings.rhythm")}>
        {time("morningAt", t("settings.morning"))}
        {time("eveningAt", t("settings.evening"))}
        {time("quietStart", t("settings.quietStart"))}
        {time("quietEnd", t("settings.quietEnd"))}
        <Field label={t("settings.picks")} htmlFor="picks">
          <PicksStepper
            key={me.dailyPicks}
            value={me.dailyPicks}
            onSave={(n) => set({ dailyPicks: n })}
          />
        </Field>
      </Section>

      <Section title={t("settings.where")}>
        <Field label={t("settings.timezone")} htmlFor="tz">
          <Select
            id="tz"
            variant="inline"
            value={me.timezone}
            options={ZONES}
            onChange={(v) => set({ timezone: v })}
            className="max-w-[60%]"
          />
        </Field>
        {device !== me.timezone && (
          <div className="px-4 py-2">
            <Button variant="quiet" className="px-0" onClick={() => set({ timezone: device })}>
              {t("settings.detect", { tz: device.replace(/_/g, " ") })}
            </Button>
          </div>
        )}
      </Section>

      <Section title={t("settings.ai")} note={t("settings.aiNote")}>
        <Field label={t("settings.aiToggle")} htmlFor="ai">
          <input
            id="ai"
            type="checkbox"
            role="switch"
            checked={me.aiEnabled}
            disabled={!me.aiProvider}
            onChange={(e) => set({ aiEnabled: e.target.checked })}
            className="size-5 accent-[var(--done)]"
          />
        </Field>
        <div className="flex min-h-13 items-center justify-between gap-4 px-4 py-2">
          <span className="text-body">{t("settings.aiProvider")}</span>
          <span className="text-body text-ink-2">{me.aiProvider ?? t("settings.aiOff")}</span>
        </div>
      </Section>

      <TelegramSection />

      <Devices />

      <Areas />

      <Section title={t("settings.data")}>
        <a
          href="/api/export"
          download
          className="flex min-h-13 items-center justify-between px-4 text-body"
        >
          {t("settings.export")}{" "}
          <span aria-hidden className="text-ink-3">
            ›
          </span>
        </a>
        <button
          type="button"
          className="flex min-h-13 w-full items-center px-4 text-start text-body"
          onClick={() =>
            void api("/auth/logout", { method: "POST" }).then(() =>
              client.resetQueries({ queryKey: ["me"] }),
            )
          }
        >
          {t("settings.signOut")}
        </button>
      </Section>
    </div>
  );
}

function Areas() {
  const { t } = useTranslation();
  const projects = useProjects();
  const toast = useToast();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("✨");
  const update = useProjectsMutation(({ id, keywords }: { id: number; keywords: string[] }) =>
    api<ProjectsResponse>(`/areas/${id}`, { method: "PATCH", body: { keywords } }),
  );
  const add = useProjectsMutation((body: { name: string; emoji: string; keywords: string[] }) =>
    api<ProjectsResponse>("/areas", { method: "POST", body }),
  );
  if (!projects.data) return <Skeleton className="mt-6 h-32" />;

  return (
    <Section title={t("settings.areas")} note={t("settings.areasNote")}>
      {projects.data.areas.map((area) => (
        <div key={area.id} className="flex items-center gap-3 px-4 py-2.5">
          <label htmlFor={`area-kw-${area.id}`} className="w-24 shrink-0 text-body">
            {area.emoji} {area.name}
          </label>
          <input
            id={`area-kw-${area.id}`}
            defaultValue={area.keywords.join(", ")}
            placeholder="standup, deploy"
            onBlur={(e) => {
              const keywords = e.target.value
                .split(",")
                .map((k) => k.trim())
                .filter(Boolean);
              if (keywords.join() !== area.keywords.join())
                update.mutate(
                  { id: area.id, keywords },
                  { onSuccess: () => toast(`✓ ${t("settings.saved")}`) },
                );
            }}
            className="min-h-11 min-w-0 flex-1 bg-transparent text-ui text-ink-2 placeholder:text-ink-3"
          />
        </div>
      ))}
      <form
        className="flex items-center gap-2 px-4 py-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim())
            add.mutate({ name, emoji, keywords: [] }, { onSuccess: () => setName("") });
        }}
      >
        <label htmlFor="new-area-emoji" className="sr-only">
          {t("settings.areaEmoji")}
        </label>
        <input
          id="new-area-emoji"
          value={emoji}
          onChange={(e) => setEmoji(e.target.value)}
          className="min-h-11 w-11 rounded-card border border-line bg-canvas text-center"
        />
        <label htmlFor="new-area" className="sr-only">
          {t("settings.areaName")}
        </label>
        <input
          id="new-area"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("settings.addArea")}
          className="min-h-11 min-w-0 flex-1 rounded-card border border-line bg-canvas px-3 text-body"
        />
        <Button type="submit">{t("settings.save")}</Button>
      </form>
    </Section>
  );
}

function TelegramSection() {
  const { t } = useTranslation();
  const [fullscreen, setFull] = useState(false);
  const [home, setHome] = useState<"unsupported" | "unknown" | "added" | "missed">("unsupported");
  useEffect(() => {
    void fullscreenPref().then(setFull);
    void homeScreenStatus().then(setHome);
  }, []);
  if (!telegram()) return null;
  return (
    <Section title={t("settings.telegram")}>
      {canFullscreen() && (
        <Field label={t("settings.fullscreen")} htmlFor="fullscreen">
          <input
            id="fullscreen"
            type="checkbox"
            role="switch"
            checked={fullscreen}
            onChange={(e) => {
              setFull(e.target.checked);
              setFullscreen(e.target.checked);
            }}
            className="size-5 accent-[var(--done)]"
          />
        </Field>
      )}
      {home !== "unsupported" && home !== "added" && (
        <button
          type="button"
          onClick={() => telegram()?.addToHomeScreen?.()}
          className="flex min-h-13 w-full items-center px-4 text-start text-body"
        >
          {t("settings.homeScreen")}
        </button>
      )}
      {home === "added" && (
        <div className="flex min-h-13 items-center px-4 text-body text-ink-2">
          {t("settings.homeScreenAdded")}
        </div>
      )}
    </Section>
  );
}

interface DeviceRow {
  id: number;
  name: string;
  createdAt: string;
  lastSeenAt: string | null;
}

/** Settings → Devices: a pairing code for the desktop app or another browser, and the list. */
function Devices() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ["devices"],
    queryFn: () => api<{ devices: DeviceRow[] }>("/devices"),
  });
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const remove = useMutation({
    mutationFn: (id: number) => api(`/devices/${id}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["devices"] }),
  });
  return (
    <Section title={t("settings.devices.title")} note={t("settings.devices.note")}>
      {(list.data?.devices ?? []).map((d) => (
        <div key={d.id} className="flex min-h-13 items-center justify-between gap-4 px-4 py-2">
          <span className="text-body">
            {d.name}
            <span className="block text-micro text-ink-3">
              {d.lastSeenAt
                ? t("settings.devices.lastSeen", {
                    date: new Date(d.lastSeenAt).toLocaleDateString(),
                  })
                : t("settings.devices.never")}
            </span>
          </span>
          <button type="button" className="text-ui text-ink-2" onClick={() => remove.mutate(d.id)}>
            {t("settings.devices.remove")}
          </button>
        </div>
      ))}
      <div className="flex min-h-13 items-center justify-between gap-4 px-4 py-2">
        {code ? (
          <span className="text-body">
            <span className="font-mono text-hero tracking-wider" aria-live="polite">
              {code.code}
            </span>
            <span className="block text-micro text-ink-3">{t("settings.devices.codeNote")}</span>
          </span>
        ) : (
          <button
            type="button"
            className="text-body"
            onClick={() =>
              void api<{ code: string; expiresAt: string }>("/devices/code", {
                method: "POST",
              }).then(setCode)
            }
          >
            {t("settings.devices.add")}
          </button>
        )}
      </div>
    </Section>
  );
}
