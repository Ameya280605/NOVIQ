import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api";
import { EmptyState, LoadingBlock, Notice, PageHeading, StatusTag } from "../components/Ui";
import { formatDateTime } from "../formatDate";
import type {
  DashboardOverview,
  ProjectPage,
  TaskAnalytics,
  TaskPage,
} from "../types";

interface DashboardState {
  overview: DashboardOverview | null;
  taskAnalytics: TaskAnalytics | null;
  projectCount: number | null;
  taskCount: number | null;
  analyticsDenied: boolean;
  error: string | null;
}

const initialState: DashboardState = {
  overview: null,
  taskAnalytics: null,
  projectCount: null,
  taskCount: null,
  analyticsDenied: false,
  error: null,
};

function isForbidden(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403;
}

export function DashboardPage() {
  const [state, setState] = useState(initialState);
  const [loading, setLoading] = useState(true);
  const [dateStamp] = useState(() =>
    new Date().toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
    }),
  );

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      api.get<DashboardOverview>("/dashboard/overview"),
      api.get<TaskAnalytics>("/dashboard/tasks"),
      api.get<ProjectPage>("/projects/?page=1&page_size=1"),
      api.get<TaskPage>("/tasks/?page=1&limit=1"),
    ])
      .then(([overviewResult, analyticsResult, projectsResult, tasksResult]) => {
        if (!active) return;
        const analyticsDenied =
          (overviewResult.status === "rejected" && isForbidden(overviewResult.reason)) ||
          (analyticsResult.status === "rejected" && isForbidden(analyticsResult.reason));
        const otherErrors = [
          overviewResult,
          analyticsResult,
          projectsResult,
          tasksResult,
        ]
          .filter((result) => result.status === "rejected")
          .map((result) => (result.status === "rejected" ? result.reason : null))
          .filter((error) => !isForbidden(error));
        setState({
          overview: overviewResult.status === "fulfilled" ? overviewResult.value : null,
          taskAnalytics:
            analyticsResult.status === "fulfilled" ? analyticsResult.value : null,
          projectCount:
            projectsResult.status === "fulfilled" ? projectsResult.value.total : null,
          taskCount:
            tasksResult.status === "fulfilled" ? tasksResult.value.total : null,
          analyticsDenied,
          error:
            otherErrors.length > 0
              ? otherErrors[0] instanceof Error
                ? otherErrors[0].message
                : "Some dashboard data could not be loaded."
              : null,
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <LoadingBlock label="Gathering your workspace overview..." />;

  const overview = state.overview;
  const metrics = [
    {
      label: "Projects",
      value: overview?.projects.total ?? state.projectCount ?? "—",
      detail: overview
        ? `${overview.projects.active} active`
        : "Across your workspace",
      mark: "PR",
    },
    {
      label: "Tasks",
      value: overview?.tasks.total ?? state.taskCount ?? "—",
      detail: overview
        ? `${overview.tasks.completed} completed`
        : "Across your workspace",
      mark: "TK",
    },
    {
      label: "Overdue",
      value: overview?.tasks.overdue ?? "—",
      detail: "Tasks needing attention",
      mark: "!",
    },
    {
      label: "Project completion",
      value: overview ? `${overview.projects.completion_percentage}%` : "—",
      detail: "Completed projects",
      mark: "%",
    },
  ];

  const statuses = state.taskAnalytics?.status_distribution ?? [];
  const maxStatusCount = Math.max(1, ...statuses.map((status) => status.count));

  return (
    <div className="page-stack">
      <PageHeading
        eyebrow="YOUR WORKSPACE"
        title="Overview"
        description="A clear snapshot of projects, deadlines, and team progress."
        action={
          <span className="date-stamp">{dateStamp}</span>
        }
      />

      {state.error && <Notice>{state.error}</Notice>}
      {state.analyticsDenied && (
        <Notice tone="info">
          Advanced analytics are not enabled for this plan. Workspace totals
          remain available; contact your workspace owner to enable analytics.
        </Notice>
      )}

      <section className="metric-grid" aria-label="Workspace metrics">
        {metrics.map((metric, index) => (
          <article className={`metric-card metric-card-${index + 1}`} key={metric.label}>
            <div className="metric-top">
              <span className="metric-mark">{metric.mark}</span>
              <span className="metric-label">{metric.label}</span>
            </div>
            <strong className="metric-value">{metric.value}</strong>
            <span className="metric-detail">{metric.detail}</span>
          </article>
        ))}
      </section>

      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">TASK FLOW</p>
              <h2>Tasks by status</h2>
            </div>
            <Link className="text-link" to="/tasks">View tasks <span aria-hidden="true">→</span></Link>
          </div>
          {statuses.length === 0 ? (
            <EmptyState
              title={state.analyticsDenied ? "Analytics are plan-limited" : "No task data yet"}
              description={
                state.analyticsDenied
                  ? "Your current plan does not include task status analytics."
                  : "Tasks will appear here once they are added to a project."
              }
            />
          ) : (
            <div className="bar-list">
              {statuses.map((status) => (
                <div className="bar-row" key={status.name}>
                  <div className="bar-label">
                    <StatusTag value={status.name} />
                    <strong>{status.count}</strong>
                  </div>
                  <div
                    className="bar-track"
                    role="meter"
                    aria-label={`${status.name} tasks`}
                    aria-valuenow={status.count}
                    aria-valuemin={0}
                    aria-valuemax={maxStatusCount}
                  >
                    <span
                      className={`bar-fill bar-${status.name.replace(/_/g, "-")}`}
                      style={{ width: `${(status.count / maxStatusCount) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">COMING UP</p>
              <h2>Upcoming deadlines</h2>
            </div>
            <Link className="text-link" to="/tasks">All tasks <span aria-hidden="true">→</span></Link>
          </div>
          {state.taskAnalytics?.upcoming_deadlines.length ? (
            <ul className="deadline-list">
              {state.taskAnalytics.upcoming_deadlines.slice(0, 5).map((task) => (
                <li className="deadline-item" key={task.task_id}>
                  <span className="deadline-icon" aria-hidden="true">↗</span>
                  <div className="deadline-copy">
                    <strong>{task.title}</strong>
                    <small>{task.project_name} · {formatDateTime(task.due_date)}</small>
                  </div>
                  <StatusTag value={task.priority} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title={state.analyticsDenied ? "Analytics are plan-limited" : "Clear runway"}
              description={
                state.analyticsDenied
                  ? "Upcoming deadline details require advanced analytics."
                  : "No upcoming task deadlines were found in the selected range."
              }
            />
          )}
        </section>
      </div>

      <section className="quick-links">
        <div>
          <p className="eyebrow">KEEP MOVING</p>
          <h2>Pick up where your team left off.</h2>
        </div>
        <div className="quick-link-actions">
          <Link className="button button-primary" to="/projects">Explore projects</Link>
          <Link className="button button-secondary" to="/assistant">Ask NOVIQ AI</Link>
        </div>
      </section>
    </div>
  );
}
