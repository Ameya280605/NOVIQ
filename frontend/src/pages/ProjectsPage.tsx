import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { useAuth } from "../auth-context";
import {
  EmptyState,
  Notice,
  PageHeading,
  Pagination,
  LoadingBlock,
  StatusTag,
} from "../components/Ui";
import { formatDate } from "../formatDate";
import type { Project, ProjectPage, ProjectStatus } from "../types";

const projectStatuses: ProjectStatus[] = [
  "planned",
  "active",
  "on_hold",
  "completed",
  "cancelled",
];

const projectTransitions: Record<ProjectStatus, ProjectStatus[]> = {
  planned: ["active", "on_hold", "cancelled"],
  active: ["on_hold", "completed", "cancelled"],
  on_hold: ["active", "completed", "cancelled"],
  completed: [],
  cancelled: [],
};

interface ProjectFormData {
  name: string;
  description: string;
  status: ProjectStatus;
  start_date: string;
  target_deadline: string;
}

function ProjectEditor({
  project,
  onCancel,
  onSave,
}: {
  project: Project | null;
  onCancel(): void;
  onSave(data: ProjectFormData): Promise<void>;
}) {
  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [status, setStatus] = useState<ProjectStatus>(project?.status ?? "planned");
  const [startDate, setStartDate] = useState(project?.start_date ?? "");
  const [deadline, setDeadline] = useState(project?.target_deadline ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (startDate && deadline && startDate > deadline) {
      setError("The start date must be on or before the target deadline.");
      return;
    }
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        description: description.trim(),
        status,
        start_date: startDate,
        target_deadline: deadline,
      });
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "Could not save this project.",
      );
    } finally {
      setSaving(false);
    }
  }

  const statuses = project
    ? [project.status, ...projectTransitions[project.status]]
    : projectStatuses;

  return (
    <form className="editor-panel" onSubmit={submit}>
      <div className="editor-heading">
        <div>
          <p className="eyebrow">{project ? "PROJECT SETTINGS" : "NEW WORKSPACE ITEM"}</p>
          <h2>{project ? "Update project" : "Create a project"}</h2>
        </div>
        <button className="icon-button" onClick={onCancel} type="button" aria-label="Close form">
          ×
        </button>
      </div>
      {error && <Notice>{error}</Notice>}
      <div className="form-grid">
        <label className="field field-span">
          <span>Project name</span>
          <input
            autoFocus
            maxLength={255}
            onChange={(event) => setName(event.target.value)}
            required
            value={name}
          />
        </label>
        <label className="field field-span">
          <span>Description</span>
          <textarea
            maxLength={1000}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            value={description}
          />
        </label>
        <label className="field">
          <span>Status</span>
          <select
            onChange={(event) => setStatus(event.target.value as ProjectStatus)}
            value={status}
          >
            {statuses.map((value) => (
              <option key={value} value={value}>{value.replace(/_/g, " ")}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Start date</span>
          <input
            onChange={(event) => setStartDate(event.target.value)}
            type="date"
            value={startDate}
          />
        </label>
        <label className="field">
          <span>Target deadline</span>
          <input
            onChange={(event) => setDeadline(event.target.value)}
            type="date"
            value={deadline}
          />
        </label>
      </div>
      <div className="editor-actions">
        <button className="button button-secondary" onClick={onCancel} type="button">
          Cancel
        </button>
        <button className="button button-primary" disabled={saving}>
          {saving ? "Saving..." : project ? "Save changes" : "Create project"}
        </button>
      </div>
    </form>
  );
}

export function ProjectsPage() {
  const { user } = useAuth();
  const canManage = user?.role === "owner" || user?.role === "admin" || user?.role === "manager";
  const canDelete = user?.role === "owner" || user?.role === "admin";
  const [result, setResult] = useState<ProjectPage | null>(null);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);

  const loadProjects = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      page_size: "12",
    });
    if (status) params.set("status", status);
    if (search) params.set("search", search);
    try {
      setResult(await api.get<ProjectPage>(`/projects/?${params.toString()}`));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load projects.");
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  // The effect only starts an async request; loading/result updates follow its response.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    void loadProjects();
  }, [loadProjects]);

  async function saveProject(data: ProjectFormData) {
    setError(null);
    const payload = {
      name: data.name,
      description: data.description || null,
      status: data.status,
      start_date: data.start_date || null,
      target_deadline: data.target_deadline || null,
    };
    if (editing) {
      await api.put<Project>(`/projects/${editing.id}`, payload);
      setNotice("Project updated.");
    } else {
      await api.post<Project>("/projects/", payload);
      setNotice("Project created.");
      setPage(1);
    }
    setEditorOpen(false);
    setEditing(null);
    setLoading(true);
    await loadProjects();
  }

  async function deleteProject(project: Project) {
    if (!window.confirm(`Delete "${project.name}"? Projects with tasks cannot be deleted.`)) {
      return;
    }
    setNotice(null);
    setError(null);
    try {
      await api.delete(`/projects/${project.id}`);
      setNotice("Project deleted.");
      setLoading(true);
      await loadProjects();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete project.");
    }
  }

  function submitFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    setPage(1);
    setSearch(searchInput.trim());
  }

  function openCreate() {
    setEditing(null);
    setEditorOpen(true);
    setNotice(null);
  }

  function openEdit(project: Project) {
    setEditing(project);
    setEditorOpen(true);
    setNotice(null);
  }

  return (
    <div className="page-stack">
      <PageHeading
        eyebrow="PLAN THE WORK"
        title="Projects"
        description="Organize goals, milestones, and ownership across your workspace."
        action={
          canManage && (
            <button className="button button-primary" onClick={openCreate} type="button">
              <span aria-hidden="true">＋</span> New project
            </button>
          )
        }
      />

      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice>{error}</Notice>}

      {editorOpen && (
        <ProjectEditor
          key={editing?.id ?? "new"}
          onCancel={() => {
            setEditorOpen(false);
            setEditing(null);
          }}
          onSave={saveProject}
          project={editing}
        />
      )}

      <section className="panel filter-panel">
        <form className="filter-row" onSubmit={submitFilters}>
          <label className="field filter-search">
            <span>Search projects</span>
            <input
              maxLength={100}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Find a project..."
              value={searchInput}
            />
          </label>
          <label className="field filter-select">
            <span>Status</span>
            <select
              onChange={(event) => {
                setError(null);
                setLoading(true);
                setStatus(event.target.value);
                setPage(1);
              }}
              value={status}
            >
              <option value="">All statuses</option>
              {projectStatuses.map((value) => (
                <option key={value} value={value}>{value.replace(/_/g, " ")}</option>
              ))}
            </select>
          </label>
          <button className="button button-secondary filter-button">Apply filters</button>
        </form>
      </section>

      <div className="section-summary">
        <span>{result?.total ?? 0} projects</span>
        <span>Tenant-scoped workspace data</span>
      </div>

      {loading ? (
        <LoadingBlock label="Loading projects..." />
      ) : result?.items.length ? (
        <div className="project-grid">
          {result.items.map((project) => (
            <article className="project-card" key={project.id}>
              <div className="project-card-top">
                <span className="project-symbol" aria-hidden="true">
                  {project.name.slice(0, 1).toUpperCase()}
                </span>
                <StatusTag value={project.status} />
              </div>
              <h2>{project.name}</h2>
              <p className="project-description">
                {project.description || "No project description yet."}
              </p>
              <div className="project-meta">
                <span>Target date</span>
                <strong>{formatDate(project.target_deadline)}</strong>
              </div>
              <div className="project-card-actions">
                {canManage && (
                  <button className="button button-secondary button-small" onClick={() => openEdit(project)} type="button">
                    Edit
                  </button>
                )}
                {canDelete && (
                  <button className="button button-danger button-small" onClick={() => void deleteProject(project)} type="button">
                    Delete
                  </button>
                )}
                <span className="project-id">#{project.id}</span>
              </div>
            </article>
          ))}
        </div>
      ) : !error ? (
        <div className="panel">
          <EmptyState
            title={search || status ? "No matching projects" : "Your first project starts here"}
            description={
              search || status
                ? "Try changing the search or status filter."
                : canManage
                  ? "Create a project to give your team's work a clear home."
                  : "Projects created in your workspace will appear here."
            }
          />
        </div>
      ) : null}

      {result && (
        <Pagination
          page={page}
          totalPages={result.total_pages}
          onChange={(nextPage) => {
            setError(null);
            setLoading(true);
            setPage(nextPage);
          }}
        />
      )}
    </div>
  );
}
