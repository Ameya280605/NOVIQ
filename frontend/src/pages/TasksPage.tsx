import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { api } from "../api";
import { useAuth } from "../auth-context";
import {
  EmptyState,
  LoadingBlock,
  Notice,
  PageHeading,
  Pagination,
  StatusTag,
} from "../components/Ui";
import { formatDate, formatDateTime } from "../formatDate";
import type {
  Project,
  ProjectPage,
  Task,
  TaskPage,
  TaskPriority,
  TaskStatus,
  User,
} from "../types";

const taskStatuses: TaskStatus[] = [
  "todo",
  "in_progress",
  "in_review",
  "completed",
  "blocked",
];
const taskPriorities: TaskPriority[] = ["low", "medium", "high", "critical"];
const taskTransitions: Record<TaskStatus, TaskStatus[]> = {
  todo: ["in_progress", "blocked"],
  in_progress: ["todo", "in_review", "completed", "blocked"],
  in_review: ["in_progress", "completed", "blocked"],
  blocked: ["todo", "in_progress"],
  completed: [],
};

interface TaskFormData {
  project_id: number;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  start_date: string;
  due_date: string;
  assigned_to: number | null;
}

function asLocalDateTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

function TaskEditor({
  task,
  projects,
  members,
  onCancel,
  onSave,
}: {
  task: Task | null;
  projects: Project[];
  members: User[];
  onCancel(): void;
  onSave(data: TaskFormData): Promise<void>;
}) {
  const [projectId, setProjectId] = useState(
    String(task?.project_id ?? projects[0]?.id ?? ""),
  );
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "todo");
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? "medium");
  const [startDate, setStartDate] = useState(task?.start_date ?? "");
  const [dueDate, setDueDate] = useState(asLocalDateTime(task?.due_date ?? null));
  const [assignedTo, setAssignedTo] = useState(
    task?.assigned_to ? String(task.assigned_to) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!projectId) {
      setError("Choose a project before saving this task.");
      return;
    }
    if (startDate && dueDate && startDate > dueDate.slice(0, 10)) {
      setError("The start date must be on or before the due date.");
      return;
    }
    setSaving(true);
    try {
      await onSave({
        project_id: Number(projectId),
        title: title.trim(),
        description: description.trim(),
        status,
        priority,
        start_date: startDate,
        due_date: dueDate ? new Date(dueDate).toISOString() : "",
        assigned_to: assignedTo ? Number(assignedTo) : null,
      });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save this task.");
    } finally {
      setSaving(false);
    }
  }

  const statuses = task
    ? [task.status, ...taskTransitions[task.status]]
    : taskStatuses;

  return (
    <form className="editor-panel" onSubmit={submit}>
      <div className="editor-heading">
        <div>
          <p className="eyebrow">{task ? "TASK SETTINGS" : "NEW WORK ITEM"}</p>
          <h2>{task ? "Update task" : "Create a task"}</h2>
        </div>
        <button className="icon-button" onClick={onCancel} type="button" aria-label="Close form">
          ×
        </button>
      </div>
      {error && <Notice>{error}</Notice>}
      {!projects.length && (
        <Notice tone="info">Create a project before adding tasks.</Notice>
      )}
      <div className="form-grid">
        <label className="field">
          <span>Project</span>
          <select
            onChange={(event) => setProjectId(event.target.value)}
            required
            value={projectId}
          >
            <option value="">Choose a project</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>{project.name}</option>
            ))}
            {task && !projects.some((project) => project.id === task.project_id) && (
              <option value={task.project_id}>Project #{task.project_id}</option>
            )}
          </select>
        </label>
        <label className="field">
          <span>Title</span>
          <input
            maxLength={255}
            onChange={(event) => setTitle(event.target.value)}
            required
            value={title}
          />
        </label>
        <label className="field field-span">
          <span>Description</span>
          <textarea
            maxLength={2000}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            value={description}
          />
        </label>
        <label className="field">
          <span>Status</span>
          <select
            onChange={(event) => setStatus(event.target.value as TaskStatus)}
            value={status}
          >
            {statuses.map((value) => (
              <option key={value} value={value}>{value.replace(/_/g, " ")}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Priority</span>
          <select
            onChange={(event) => setPriority(event.target.value as TaskPriority)}
            value={priority}
          >
            {taskPriorities.map((value) => (
              <option key={value} value={value}>{value}</option>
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
          <span>Due date and time</span>
          <input
            onChange={(event) => setDueDate(event.target.value)}
            type="datetime-local"
            value={dueDate}
          />
        </label>
        <label className="field">
          <span>Assignee</span>
          <select
            onChange={(event) => setAssignedTo(event.target.value)}
            value={assignedTo}
          >
            <option value="">Unassigned</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name} · {member.role}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="editor-actions">
        <button className="button button-secondary" onClick={onCancel} type="button">
          Cancel
        </button>
        <button className="button button-primary" disabled={saving || !projects.length}>
          {saving ? "Saving..." : task ? "Save changes" : "Create task"}
        </button>
      </div>
    </form>
  );
}

export function TasksPage() {
  const { user } = useAuth();
  const canManage = user?.role === "owner" || user?.role === "admin" || user?.role === "manager";
  const canDelete = user?.role === "owner" || user?.role === "admin";
  const [result, setResult] = useState<TaskPage | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [members, setMembers] = useState<User[]>([]);
  const [page, setPage] = useState(1);
  const [projectFilter, setProjectFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);

  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects],
  );

  useEffect(() => {
    let active = true;
    void Promise.all([
      api.get<ProjectPage>("/projects/?page=1&page_size=100"),
      api.get<User[]>("/users/members"),
    ])
      .then(([projectPage, teamMembers]) => {
        if (!active) return;
        setProjects(projectPage.items);
        setMembers(teamMembers);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setLookupError(
            loadError instanceof Error
              ? loadError.message
              : "Project or team options could not be loaded.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const loadTasks = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      limit: "12",
    });
    if (projectFilter) params.set("project_id", projectFilter);
    if (statusFilter) params.set("status", statusFilter);
    if (priorityFilter) params.set("priority", priorityFilter);
    if (search) params.set("search", search);
    try {
      setResult(await api.get<TaskPage>(`/tasks/?${params.toString()}`));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load tasks.");
    } finally {
      setLoading(false);
    }
  }, [page, priorityFilter, projectFilter, search, statusFilter]);

  // The effect only starts an async request; loading/result updates follow its response.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    void loadTasks();
  }, [loadTasks]);

  async function saveTask(data: TaskFormData) {
    setError(null);
    const payload = {
      project_id: data.project_id,
      title: data.title,
      description: data.description || null,
      status: data.status,
      priority: data.priority,
      start_date: data.start_date || null,
      due_date: data.due_date || null,
      assigned_to: data.assigned_to,
    };
    if (editing) {
      await api.put<Task>(`/tasks/${editing.id}`, payload);
      setNotice("Task updated.");
    } else {
      await api.post<Task>("/tasks/", payload);
      setNotice("Task created.");
      setPage(1);
    }
    setEditorOpen(false);
    setEditing(null);
    setLoading(true);
    await loadTasks();
  }

  async function deleteTask(task: Task) {
    if (!window.confirm(`Delete "${task.title}"? This cannot be undone.`)) return;
    setError(null);
    setNotice(null);
    try {
      await api.delete(`/tasks/${task.id}`);
      setNotice("Task deleted.");
      setLoading(true);
      await loadTasks();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete task.");
    }
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    setPage(1);
    setSearch(searchInput.trim());
  }

  function changeFilter(
    setter: (value: string) => void,
    value: string,
  ) {
    setError(null);
    setLoading(true);
    setter(value);
    setPage(1);
  }

  return (
    <div className="page-stack">
      <PageHeading
        eyebrow="MAKE PROGRESS"
        title="Tasks"
        description="Track ownership, priority, and deadlines across projects."
        action={
          canManage && (
            <button
              className="button button-primary"
              onClick={() => {
                setEditing(null);
                setEditorOpen(true);
                setNotice(null);
              }}
              type="button"
            >
              <span aria-hidden="true">＋</span> New task
            </button>
          )
        }
      />

      {notice && <Notice tone="success">{notice}</Notice>}
      {lookupError && <Notice>{lookupError}</Notice>}
      {error && <Notice>{error}</Notice>}

      {editorOpen && canManage && (
        <TaskEditor
          key={editing?.id ?? "new"}
          members={members}
          onCancel={() => {
            setEditorOpen(false);
            setEditing(null);
          }}
          onSave={saveTask}
          projects={projects}
          task={editing}
        />
      )}

      <section className="panel filter-panel">
        <form className="filter-row task-filter-row" onSubmit={applyFilters}>
          <label className="field filter-search">
            <span>Search tasks</span>
            <input
              maxLength={100}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Find a task..."
              value={searchInput}
            />
          </label>
          <label className="field filter-select">
            <span>Project</span>
            <select
              onChange={(event) => changeFilter(setProjectFilter, event.target.value)}
              value={projectFilter}
            >
              <option value="">All projects</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>{project.name}</option>
              ))}
            </select>
          </label>
          <label className="field filter-select">
            <span>Status</span>
            <select
              onChange={(event) => changeFilter(setStatusFilter, event.target.value)}
              value={statusFilter}
            >
              <option value="">All statuses</option>
              {taskStatuses.map((value) => (
                <option key={value} value={value}>{value.replace(/_/g, " ")}</option>
              ))}
            </select>
          </label>
          <label className="field filter-select">
            <span>Priority</span>
            <select
              onChange={(event) => changeFilter(setPriorityFilter, event.target.value)}
              value={priorityFilter}
            >
              <option value="">All priorities</option>
              {taskPriorities.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <button className="button button-secondary filter-button">Apply</button>
        </form>
      </section>

      <div className="section-summary">
        <span>{result?.total ?? 0} tasks</span>
        <span>Showing current tenant tasks only</span>
      </div>

      {loading ? (
        <LoadingBlock label="Loading tasks..." />
      ) : result?.items.length ? (
        <div className="task-list">
          {result.items.map((task) => (
            <article className="task-card" key={task.id}>
              <div className="task-card-main">
                <div className="task-card-title">
                  <span className="task-check" aria-hidden="true">
                    {task.status === "completed" ? "✓" : ""}
                  </span>
                  <div>
                    <h2>{task.title}</h2>
                    <p>{projectNames.get(task.project_id) ?? `Project #${task.project_id}`}</p>
                  </div>
                </div>
                {task.description && <p className="task-description">{task.description}</p>}
              </div>
              <div className="task-card-meta">
                <StatusTag value={task.status} />
                <StatusTag value={task.priority} />
                <span className="task-date">
                  <small>Due</small>
                  {task.due_date ? formatDateTime(task.due_date) : formatDate(task.start_date)}
                </span>
              </div>
              {(canManage || canDelete) && (
                <div className="task-card-actions">
                  {canManage && (
                    <button
                      className="button button-secondary button-small"
                      onClick={() => {
                        setEditing(task);
                        setEditorOpen(true);
                        setNotice(null);
                      }}
                      type="button"
                    >
                      Edit
                    </button>
                  )}
                  {canDelete && (
                    <button
                      className="button button-danger button-small"
                      onClick={() => void deleteTask(task)}
                      type="button"
                    >
                      Delete
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      ) : !error ? (
        <div className="panel">
          <EmptyState
            title={search || projectFilter || statusFilter || priorityFilter ? "No matching tasks" : "No tasks yet"}
            description={
              search || projectFilter || statusFilter || priorityFilter
                ? "Adjust your filters to see more tasks."
                : canManage
                  ? "Create a task to give your team a clear next step."
                  : "Tasks in your workspace will appear here."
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
