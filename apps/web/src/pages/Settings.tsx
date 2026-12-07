import type { AiUsage, Me, NotificationSettings } from "@wisp/shared";
// The subpath keeps zod and the triage code out of the web bundle.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Select } from "../components/Select.js";
import { useToast } from "../components/Toast.js";
import { Button } from "../components/ui.js";
import { api } from "../lib/api.js";
import { pushSupported, subscribePush, unsubscribePush } from "../lib/push.js";
import { apiFetch } from "../lib/server.js";
import { useSaveSettings } from "../lib/settings.js";
import { useMe } from "../lib/session.js";

// Intl leaves out plain UTC, which is the server default.
const ZONES = ["UTC", ...Intl.supportedValuesOf("timeZone")].map((z) => ({
  value: z,
  label: z.replace(/_/g, " "),
}));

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

/** Fetched rather than linked, so the desktop app's token goes along. */
async function downloadExport(): Promise<void> {
  const res = await apiFetch("/export");
  if (!res.ok) return;
  const name =
    /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ??
    "wisp-export.json";
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function AiUsageRow() {
  const { t } = useTranslation();
  const usage = useQuery({ queryKey: ["ai-usage"], queryFn: () => api<AiUsage>("/ai/usage") });
  if (!usage.data) return null;
  return (
    <div className="flex min-h-13 items-center px-4 py-2 text-body text-ink-2">
      {t("settings.aiUsage", usage.data)}
    </div>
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
  const time = (key: "quietStart" | "quietEnd", label: string) => (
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
    <main className="mx-auto max-w-xl px-5 pb-10">
      <a href="/" className="mt-6 inline-flex min-h-11 items-center text-ui text-ink-2">
        ‹ {t("settings.back")}
      </a>
      <h1 className="mt-2 text-title font-semibold">{t("settings.title")}</h1>

      <Section title={t("settings.rhythm")}>
        {time("quietStart", t("settings.quietStart"))}
        {time("quietEnd", t("settings.quietEnd"))}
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
        <Field label={t("settings.aiBrief")} htmlFor="ai-brief">
          <input
            id="ai-brief"
            type="checkbox"
            role="switch"
            checked={me.aiBrief}
            disabled={!me.aiProvider || !me.aiEnabled}
            onChange={(e) => set({ aiBrief: e.target.checked })}
            className="size-5 accent-[var(--done)]"
          />
        </Field>
        <div className="flex min-h-13 items-center justify-between gap-4 px-4 py-2">
          <span className="text-body">{t("settings.aiProvider")}</span>
          <span className="text-body text-ink-2">{me.aiProvider ?? t("settings.aiOff")}</span>
        </div>
        {me.aiProvider && <AiUsageRow />}
      </Section>

      <Notifications />

      <Devices />

      <Section title={t("settings.data")}>
        <button
          type="button"
          onClick={() => void downloadExport()}
          className="flex min-h-13 w-full items-center justify-between px-4 text-start text-body"
        >
          {t("settings.export")}{" "}
          <span aria-hidden className="text-ink-3">
            ›
          </span>
        </button>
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
    </main>
  );
}

interface DeviceRow {
  id: number;
  name: string;
  createdAt: string;
  lastSeenAt: string | null;
}

/** Settings → Notifications: reminders for due things and timer ends, by push and Telegram. */
function Notifications() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api<NotificationSettings>("/notifications"),
  });
  const canPush = useQuery({ queryKey: ["push-supported"], queryFn: pushSupported });
  const save = (patch: { push?: boolean; telegram?: boolean }) =>
    api<NotificationSettings>("/notifications", { method: "PATCH", body: patch }).then((s) =>
      client.setQueryData(["notifications"], s),
    );
  const setPush = async (on: boolean) => {
    try {
      if (on) {
        if (!(await subscribePush(q.data!.push.vapidKey!))) {
          toast(t("settings.notify.pushDenied"));
          return;
        }
      } else await unsubscribePush();
      await save({ push: on });
    } catch {
      toast(t("settings.notify.failed"));
    }
  };
  const s = q.data;
  if (!s || (!s.push.available && !s.telegram.available)) return null;
  return (
    <Section title={t("settings.notify.title")} note={t("settings.notify.note")}>
      {s.push.available && (
        <Field label={t("settings.notify.push")} htmlFor="notify-push">
          <input
            id="notify-push"
            type="checkbox"
            role="switch"
            checked={s.push.enabled}
            disabled={!canPush.data}
            onChange={(e) => void setPush(e.target.checked)}
            className="size-5 accent-[var(--done)]"
          />
        </Field>
      )}
      {s.push.available && canPush.data === false && (
        <p className="px-4 py-2 text-micro text-ink-3">{t("settings.notify.pushUnsupported")}</p>
      )}
      {s.telegram.available && (
        <Field label={t("settings.notify.telegram")} htmlFor="notify-telegram">
          <input
            id="notify-telegram"
            type="checkbox"
            role="switch"
            checked={s.telegram.enabled}
            onChange={(e) => void save({ telegram: e.target.checked })}
            className="size-5 accent-[var(--done)]"
          />
        </Field>
      )}
    </Section>
  );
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
