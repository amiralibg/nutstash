import type { Project, ProjectsResponse } from "@nutstash/shared";
import clsx from "clsx";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button, Chip, Pill, Skeleton } from "../components/ui.js";
import { api } from "../lib/api.js";
import { useProjects, useProjectsMutation } from "../lib/projects.js";

export function Projects() {
  const { t } = useTranslation();
  const projects = useProjects();
  const data = projects.data;
  const open = data?.projects.filter((p) => p.status !== "done") ?? [];
  const finished = data?.projects.filter((p) => p.status === "done") ?? [];

  return (
    <>
      <h1 className="mt-7 text-title font-semibold">{t("projects.title")}</h1>
      {projects.isPending && <Skeleton className="mt-6 h-40" />}
      {projects.isError && <p className="mt-6 text-body">{t("projects.error")}</p>}
      {data && (
        <>
          <AddProject data={data} />
          {data.projects.length === 0 && (
            <p className="mt-6 max-w-[44ch] text-body text-ink-2">{t("projects.empty")}</p>
          )}
          {data.areas.map((area) => {
            const list = open.filter((p) => p.areaId === area.id);
            if (list.length === 0) return null;
            return (
              <section key={area.id} className="mt-7" aria-labelledby={`area-${area.id}`}>
                <h2
                  id={`area-${area.id}`}
                  className="ms-1 text-micro uppercase tracking-wide text-ink-3"
                >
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
            );
          })}
          {finished.length > 0 && (
            <section className="mt-7 pb-6">
              <h2 className="ms-1 text-micro uppercase tracking-wide text-ink-3">
                {t("projects.finished")}
              </h2>
              <ul className="mt-2 flex flex-col gap-2">
                {finished.map((p) => (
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

function AddProject({ data }: { data: ProjectsResponse }) {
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
    <form onSubmit={submit} className="mt-4 flex flex-wrap gap-2">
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
      <select
        id="project-area"
        value={areaId}
        onChange={(e) => setAreaId(Number(e.target.value))}
        className="min-h-11 rounded-card border border-line bg-surface px-2 text-ui"
      >
        {choices.map((a) => (
          <option key={a.id} value={a.id}>
            {a.emoji} {a.name}
          </option>
        ))}
      </select>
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
  const [note, setNote] = useState("");
  const [keywords, setKeywords] = useState(project.keywords.join(", "));
  const update = useProjectsMutation((body: Partial<Pick<Project, "status" | "keywords">>) =>
    api<ProjectsResponse>(`/projects/${project.id}`, { method: "PATCH", body }),
  );
  const addNote = useProjectsMutation((body: string) =>
    api<ProjectsResponse>(`/projects/${project.id}/notes`, { method: "POST", body: { body } }),
  );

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
        <div className="mt-4 flex flex-col gap-4 border-t border-line pt-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (note.trim()) addNote.mutate(note, { onSuccess: () => setNote("") });
            }}
          >
            <label htmlFor={`note-${project.id}`} className="text-ui text-ink-2">
              {t("projects.leftOff")}
            </label>
            <textarea
              id={`note-${project.id}`}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("projects.leftOffPlaceholder")}
              className="mt-1.5 w-full rounded-card border border-line bg-canvas p-3 text-body"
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
            <label htmlFor={`kw-${project.id}`} className="text-ui text-ink-2">
              {t("projects.keywords")}
            </label>
            <div className="mt-1.5 flex gap-2">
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
              <Button onClick={() => update.mutate({ status: "paused" })}>
                {t("projects.pause")}
              </Button>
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
      )}
    </div>
  );
}
