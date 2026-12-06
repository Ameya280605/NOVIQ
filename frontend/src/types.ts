export type UserRole = "owner" | "admin" | "manager" | "member";

export interface User {
  id: number;
  tenant_id: number;
  name: string;
  email: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

export type ProjectStatus =
  | "planned"
  | "active"
  | "on_hold"
  | "completed"
  | "cancelled";

export interface Project {
  id: number;
  tenant_id: number;
  name: string;
  description: string | null;
  status: ProjectStatus;
  start_date: string | null;
  target_deadline: string | null;
  completion_date: string | null;
  project_manager_id: number | null;
  created_at: string;
  updated_at: string;
}

export type TaskStatus =
  | "todo"
  | "in_progress"
  | "in_review"
  | "completed"
  | "blocked";

export type TaskPriority = "low" | "medium" | "high" | "critical";

export interface Task {
  id: number;
  project_id: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  start_date: string | null;
  due_date: string | null;
  assigned_to: number | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectPage {
  items: Project[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface TaskPage {
  items: Task[];
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export type DocumentStatus =
  | "pending_upload"
  | "available"
  | "deletion_pending"
  | "failed"
  | "deleted";

export interface DocumentItem {
  id: number;
  project_id: number;
  uploaded_by: number;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  checksum: string | null;
  status: DocumentStatus;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface DocumentPage {
  items: DocumentItem[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface DocumentUpload {
  document: DocumentItem;
  upload_url: string;
  headers: Record<string, string>;
  expires_in: number;
}

export interface DashboardOverview {
  start_date: string | null;
  end_date: string | null;
  projects: {
    total: number;
    active: number;
    completed: number;
    completion_percentage: number;
  };
  tasks: {
    total: number;
    completed: number;
    pending: number;
    overdue: number;
    completion_percentage: number;
  };
}

export interface TaskDeadline {
  task_id: number;
  title: string;
  project_id: number;
  project_name: string;
  assigned_to: number | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string;
}

export interface TaskAnalytics {
  start_date: string;
  end_date: string;
  status_distribution: { name: string; count: number }[];
  priority_distribution: { name: string; count: number }[];
  overdue_tasks: TaskDeadline[];
  upcoming_deadlines: TaskDeadline[];
  completion_trend: { date: string; count: number }[];
}

export interface AssistantSource {
  document_id?: number;
  document_name?: string;
  project_id?: number;
  chunk_index?: number;
  page_number?: number | null;
  similarity?: number;
  excerpt?: string;
  [key: string]: unknown;
}

export interface AssistantReply {
  answer: string;
  intent: string;
  sources: AssistantSource[];
  generated_at: string;
  assistant_version: string;
  provider: "local_rules" | "local_rag" | "gemini";
}
