import type { Project, ProjectsResponse } from "@nutstash/shared";
import clsx from "clsx";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Select } from "../components/Select.js";
import { Button, Chip, Pill, Skeleton } from "../components/ui.js";
import { api } from "../lib/api.js";
import { useDesktop } from "../lib/layout.js";
import { useProjects, useProjectsMutation } from "../lib/projects.js";
import { useMe } from "../lib/session.js";

const label = "text-micro uppercase tracking-wide text-ink-3";

/** Open projects grouped by area (areas with none are left out), then the finished ones. */
function groupProjects(data: ProjectsResponse) {
  const open = data.projects.filter((p) => p.status !== "done");
  const groups = data.areas
    .map((area) => ({ area, list: open.filter((p) => p.areaId === area.id) }))
    .filter((g) => g.list.length > 0);
  const finished = data.projects.filter((p) => p.status === "done");
  return { groups, finished };
}

export function Projects() {
  const { t } = useTranslation();
  const projects = useProjects();
  const desktop = useDesktop();
  const data = projects.data;

  if (desktop) {
    return (
      <>
        <header className="flex flex-wrap items-center justify-between gap-4 pt-8">
          <h1 className="text-title font-semibold">{t("projects.title")}</h1>
          {data && <AddProject data={data} className="w-[34rem] max-w-full flex-nowrap" />}
        </header>
        {projects.isPending && <Skeleton className="mt-6 h-64" />}
        {projects.isError && <p className="mt-6 text-body">{t("projects.error")}</p>}
        {data &&
          (data.projects.length === 0 ? (
            <p className="mt-6 max-w-[44ch] text-body text-ink-2">{t("projects.empty")}</p>
          ) : (
            <DesktopProjects data={data} />
          ))}
      </>
    );
  }

  const groups = data ? groupProjects(data) : null;
  return (
    <>
      <h1 className="mt-7 text-title font-semibold">{t("projects.title")}</h1>
      {projects.isPending && <Skeleton className="mt-6 h-40" />}
      {projects.isError && <p className="mt-6 text-body">{t("projects.error")}</p>}
      {data && groups && (
        <>
          <AddProject data={data} className="mt-4 flex-wrap" />
          {data.projects.length === 0 && (
            <p className="mt-6 max-w-[44ch] text-body text-ink-2">{t("projects.empty")}</p>
          )}
          {groups.groups.map(({ area, list }) => (
            <section key={area.id} className="mt-7" aria-labelledby={`area-${area.id}`}>
              <h2 id={`area-${area.id}`} className={clsx("ms-1", label)}>
                {area.emoji} {area.name}
              </h2>
              <ul className="mt-2 flex flex-col gap-2">
                {list.map((p) => (
                  <li key={p.id}>
                    <ProjectCard project={p} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {groups.finished.length > 0 && (
            <section className="mt-7 pb-6">
              <h2 className={clsx("ms-1", label)}>{t("projects.finished")}</h2>
              <ul className="mt-2 flex flex-col gap-2">
                {groups.finished.map((p) => (
                  <li key={p.id}>
                    <ProjectCard project={p} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}

/** Desktop: projects grouped by area on the left, the chosen one on the right. */
function DesktopProjects({ data }: { data: ProjectsResponse }) {
  const { t } = useTranslation();
  const { groups, finished } = groupProjects(data);
  const ordered = [...groups.flatMap((g) => g.list), ...finished];
  const [selectedId, setSelectedId] = useState(ordered[0]?.id);
  const selected = ordered.find((p) => p.id === selectedId) ?? ordered[0];
  const area = data.areas.find((a) => a.id === selected?.areaId);

  const row = (p: Project) => (
    <li key={p.id}>
      <button
        type="button"
        aria-current={p.id === selected?.id || undefined}
        onClick={() => setSelectedId(p.id)}
        className={clsx(
          "flex min-h-11 w-full items-center gap-3 rounded-card border px-3.5 text-start text-body transition-colors duration-150",
          p.id === selected?.id ? "border-line bg-surface" : "border-transparent hover:bg-tint",
          p.status !== "active" && "text-ink-2",
        )}
      >
        <span className="min-w-0 flex-1 truncate">{p.name}</span>
        {p.status === "paused" && <Pill>{t("projects.status.paused")}</Pill>}
        {p.openCount > 0 && (
          <span className="shrink-0 text-micro tabular-nums text-ink-3">
            {t("projects.open", { count: p.openCount })}
          </span>
        )}
      </button>
    </li>
  );

  return (
    <div className="-mx-10 mt-6 grid flex-1 grid-cols-[22rem_minmax(0,1fr)] border-t border-line">
      <nav aria-label={t("projects.title")} className="border-e border-line px-4 pb-8 pt-2">
        {groups.map(({ area: a, list }) => (
          <section key={a.id} aria-labelledby={`area-${a.id}`}>
            <h2 id={`area-${a.id}`} className={clsx("px-3.5 pb-1.5 pt-4", label)}>
              {a.emoji} {a.name}
            </h2>
            <ul className="flex flex-col gap-0.5">{list.map(row)}</ul>
          </section>
        ))}
        {finished.length > 0 && (
          <section>
            <h2 className={clsx("px-3.5 pb-1.5 pt-4", label)}>{t("projects.finished")}</h2>
            <ul className="flex flex-col gap-0.5">{finished.map(row)}</ul>
          </section>
        )}
      </nav>
      {selected && (
        <section
          aria-labelledby="project-title"
          className="sticky top-0 max-w-[52rem] self-start px-12 pb-10 pt-9"
        >
          <div className="flex items-center gap-2.5">
            <Pill>{t(`projects.status.${selected.status}`)}</Pill>
            <span className="text-caption text-ink-3">
              {area && `${area.emoji} ${area.name}`}
              {selected.openCount > 0 && ` · ${t("projects.open", { count: selected.openCount })}`}
            </span>
          </div>
          <h2 id="project-title" className="mt-3 text-display font-semibold">
            {selected.name}
          </h2>
          <h3 className={clsx("mt-8", label)}>{t("projects.leftOff")}</h3>
          {selected.lastNote ? (
            <div className="mt-2.5 max-w-xl rounded-card border border-line bg-surface p-4">
              <p className="text-body text-pretty">{selected.lastNote.body}</p>
              <NoteDate iso={selected.lastNote.createdAt} />
            </div>
          ) : (
            <p className="mt-2.5 max-w-[48ch] text-body text-ink-3">{t("projects.noNote")}</p>
          )}
          <ProjectEditor key={selected.id} project={selected} desktop />
        </section>
      )}
    </div>
  );
}

function NoteDate({ iso }: { iso: string }) {
  const me = useMe().data!;
  const text = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: me.timezone,
  }).format(new Date(iso));
  return <p className="mt-2 text-micro text-ink-3">{text}</p>;
}

function AddProject({ data, className }: { data: ProjectsResponse; className: string }) {
  const { t } = useTranslation();
  const choices = data.areas.filter((a) => a.name !== "Inbox");
  const [name, setName] = useState("");
  const [areaId, setAreaId] = useState(choices[0]?.id ?? data.areas[0]?.id);
  const create = useProjectsMutation((body: { name: string; areaId: number }) =>
    api<ProjectsResponse>("/projects", { method: "POST", body }),
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !areaId) return;
    create.mutate({ name, areaId }, { onSuccess: () => setName("") });
  };
  return (
    <form onSubmit={submit} className={clsx("flex gap-2", className)}>
      <label htmlFor="project-name" className="sr-only">
        {t("projects.name")}
      </label>
      <input
        id="project-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={t("projects.add")}
        className="min-h-11 min-w-0 flex-1 rounded-card border border-line bg-surface px-3 text-body placeholder:text-ink-3"
      />
      <label htmlFor="project-area" className="sr-only">
        {t("projects.area")}
      </label>
      <Select
        id="project-area"
        value={String(areaId ?? "")}
        options={choices.map((a) => ({ value: String(a.id), label: `${a.emoji} ${a.name}` }))}
        onChange={(v) => setAreaId(Number(v))}
      />
      <Button type="submit" disabled={create.isPending}>
        {t("projects.create")}
      </Button>
      {create.error && (
        <p role="alert" className="w-full text-ui">
          {create.error.message}
        </p>
      )}
    </form>
  );
}

function ProjectCard({ project }: { project: Project }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <div className={clsx("rounded-card border border-line p-4", open ? "bg-surface" : "")}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 text-start"
      >
        <span className="text-body font-medium">📁 {project.name}</span>
        <span className="flex shrink-0 items-center gap-2">
          {project.openCount > 0 && <Chip>{t("projects.open", { count: project.openCount })}</Chip>}
          {project.status !== "active" && <Pill>{t(`projects.status.${project.status}`)}</Pill>}
        </span>
      </button>
      <p className="mt-2 text-ui text-ink-2 text-pretty">
        {project.lastNote ? (
          `↩︎ ${project.lastNote.body}`
        ) : (
          <span className="text-ink-3">{t("projects.noNote")}</span>
        )}
      </p>

      {open && (
        <div className="mt-4 border-t border-line pt-4">
          <ProjectEditor project={project} />
        </div>
      )}
    </div>
  );
}

/** New note, keywords and status. Under the card on a phone, in the detail pane on desktop. */
function ProjectEditor({ project, desktop = false }: { project: Project; desktop?: boolean }) {
  const { t } = useTranslation();
  const [note, setNote] = useState("");
  const [keywords, setKeywords] = useState(project.keywords.join(", "));
  const update = useProjectsMutation((body: Partial<Pick<Project, "status" | "keywords">>) =>
    api<ProjectsResponse>(`/projects/${project.id}`, { method: "PATCH", body }),
  );
  const addNote = useProjectsMutation((body: string) =>
    api<ProjectsResponse>(`/projects/${project.id}/notes`, { method: "POST", body: { body } }),
  );
  const fieldLabel = desktop ? clsx("block", label) : "text-ui text-ink-2";

  return (
    <div className={clsx("flex flex-col", desktop ? "mt-3 max-w-xl gap-7" : "gap-4")}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (note.trim()) addNote.mutate(note, { onSuccess: () => setNote("") });
        }}
      >
        <label
          htmlFor={`note-${project.id}`}
          className={desktop ? "sr-only" : "text-ui text-ink-2"}
        >
          {t("projects.leftOff")}
        </label>
        <textarea
          id={`note-${project.id}`}
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("projects.leftOffPlaceholder")}
          className="mt-1.5 w-full rounded-card border border-line bg-canvas p-3 text-body placeholder:text-ink-3"
        />
        <Button type="submit" className="mt-2" disabled={!note.trim() || addNote.isPending}>
          {t("projects.saveNote")}
        </Button>
      </form>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          update.mutate({
            keywords: keywords
              .split(",")
              .map((k) => k.trim())
              .filter(Boolean),
          });
        }}
      >
        <label htmlFor={`kw-${project.id}`} className={fieldLabel}>
          {t("projects.keywords")}
        </label>
        <div className={clsx("flex gap-2", desktop ? "mt-2.5" : "mt-1.5")}>
          <input
            id={`kw-${project.id}`}
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
            className="min-h-11 min-w-0 flex-1 rounded-card border border-line bg-canvas px-3 text-body"
          />
          <Button type="submit">{t("projects.saveKeywords")}</Button>
        </div>
      </form>
      <div className="flex flex-wrap gap-2">
        {project.status === "active" && (
          <Button onClick={() => update.mutate({ status: "paused" })}>{t("projects.pause")}</Button>
        )}
        {project.status !== "active" && (
          <Button onClick={() => update.mutate({ status: "active" })}>
            {t("projects.resume")}
          </Button>
        )}
        {project.status !== "done" && (
          <Button variant="quiet" onClick={() => update.mutate({ status: "done" })}>
            {t("projects.finish")}
          </Button>
        )}
      </div>
    </div>
  );
}
