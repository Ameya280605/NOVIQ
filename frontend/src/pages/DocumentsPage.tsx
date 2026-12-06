import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { api, uploadPresigned } from "../api";
import { useAuth } from "../auth-context";
import {
  EmptyState,
  LoadingBlock,
  Notice,
  PageHeading,
  Pagination,
  StatusTag,
} from "../components/Ui";
import { formatDateTime } from "../formatDate";
import type {
  DocumentItem,
  DocumentPage,
  DocumentUpload,
  Project,
  ProjectPage,
} from "../types";

const MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  txt: "text/plain",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

function contentTypeFor(file: File): string {
  if (file.type) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return MIME_TYPES[extension] ?? "application/octet-stream";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentsPage() {
  const { user } = useAuth();
  const canUpload = user?.role === "owner" || user?.role === "admin" || user?.role === "manager";
  const canDelete = user?.role === "owner" || user?.role === "admin";
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [projectId, setProjectId] = useState("");
  const [result, setResult] = useState<DocumentPage | null>(null);
  const [page, setPage] = useState(1);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingDocuments, setLoadingDocuments] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [downloadLinks, setDownloadLinks] = useState<Record<number, string>>({});

  const selectedProject = useMemo(
    () => projects.find((project) => String(project.id) === projectId) ?? null,
    [projectId, projects],
  );

  useEffect(() => {
    let active = true;
    void api
      .get<ProjectPage>("/projects/?page=1&page_size=100")
      .then((projectPage) => {
        if (!active) return;
        setProjects(projectPage.items);
        if (projectPage.items.length) {
          setProjectId(String(projectPage.items[0].id));
        } else {
          setLoadingDocuments(false);
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setLoadingDocuments(false);
          setProjectError(
            loadError instanceof Error ? loadError.message : "Could not load projects.",
          );
        }
      })
      .finally(() => {
        if (active) setLoadingProjects(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadDocuments = useCallback(async () => {
    if (!projectId) {
      return;
    }
    const params = new URLSearchParams({ page: String(page), page_size: "20" });
    try {
      setResult(
        await api.get<DocumentPage>(
          `/projects/${projectId}/documents?${params.toString()}`,
        ),
      );
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load documents.");
    } finally {
      setLoadingDocuments(false);
    }
  }, [page, projectId]);

  // The effect only starts an async request; loading/result updates follow its response.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    void loadDocuments();
  }, [loadDocuments]);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !projectId) return;

    setUploading(true);
    setLoadingDocuments(true);
    setError(null);
    setNotice(null);
    try {
      const upload = await api.post<DocumentUpload>(
        `/projects/${projectId}/documents`,
        {
          original_filename: file.name,
          content_type: contentTypeFor(file),
          size_bytes: file.size,
        },
      );
      await uploadPresigned(upload.upload_url, file, upload.headers);
      await api.post<DocumentItem>(
        `/projects/${projectId}/documents/${upload.document.id}/complete`,
      );
      setNotice(`${file.name} uploaded. It will be searchable after indexing completes.`);
      setPage(1);
      setDownloadLinks({});
      await loadDocuments();
    } catch (uploadError) {
      const message =
        uploadError instanceof Error ? uploadError.message : "The document upload failed.";
      await loadDocuments();
      setError(message);
    } finally {
      setUploading(false);
    }
  }

  async function retryCompletion(document: DocumentItem) {
    setError(null);
    setNotice(null);
    setLoadingDocuments(true);
    try {
      await api.post<DocumentItem>(
        `/projects/${document.project_id}/documents/${document.id}/complete`,
      );
      setNotice("Upload verified. Indexing will run in the background.");
      await loadDocuments();
    } catch (retryError) {
      setError(retryError instanceof Error ? retryError.message : "Upload verification failed.");
    }
  }

  async function requestDownload(document: DocumentItem) {
    setError(null);
    try {
      const result = await api.post<{ download_url: string; expires_in: number }>(
        `/projects/${document.project_id}/documents/${document.id}/download-url`,
      );
      setDownloadLinks((current) => ({
        ...current,
        [document.id]: result.download_url,
      }));
    } catch (downloadError) {
      setError(
        downloadError instanceof Error ? downloadError.message : "Could not create download link.",
      );
    }
  }

  async function deleteDocument(document: DocumentItem) {
    if (!window.confirm(`Delete "${document.original_filename}"?`)) return;
    setError(null);
    setNotice(null);
    try {
      await api.delete(
        `/projects/${document.project_id}/documents/${document.id}`,
      );
      setNotice("Document deletion has been queued.");
      await loadDocuments();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete document.");
    }
  }

  return (
    <div className="page-stack">
      <PageHeading
        eyebrow="KNOWLEDGE BASE"
        title="Documents"
        description="Secure project files are indexed for tenant-scoped assistant search."
        action={
          canUpload && (
            <label className={`button button-primary upload-button${uploading ? " button-disabled" : ""}`}>
              {uploading ? "Uploading..." : "＋ Upload document"}
              <input
                accept=".pdf,.txt,.jpg,.jpeg,.png,.docx,.xlsx,.pptx"
                disabled={uploading || !projectId}
                onChange={(event) => void handleFileChange(event)}
                type="file"
              />
            </label>
          )
        }
      />

      {projectError && <Notice>{projectError}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice>{error}</Notice>}

      <section className="panel document-toolbar">
        <div>
          <p className="eyebrow">PROJECT FILES</p>
          <h2>{selectedProject?.name ?? "Select a project"}</h2>
        </div>
        {projects.length > 0 && (
          <label className="field project-picker">
            <span>Project</span>
            <select
              onChange={(event) => {
                setError(null);
                setPage(1);
                setLoadingDocuments(true);
                setProjectId(event.target.value);
                setDownloadLinks({});
              }}
              value={projectId}
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>{project.name}</option>
              ))}
            </select>
          </label>
        )}
      </section>

      <section className="panel document-info">
        <span className="info-mark" aria-hidden="true">i</span>
        <p>
          Uploads are sent directly to private object storage using a short-lived
          signed URL. PDF and text files are indexed in the background; other
          allowed formats remain available as project files.
        </p>
      </section>

      {loadingProjects || loadingDocuments ? (
        <LoadingBlock label={loadingProjects ? "Loading projects..." : "Loading documents..."} />
      ) : !projects.length ? (
        <div className="panel">
          <EmptyState
            title="Create a project first"
            description="Documents belong to a project in your workspace."
          />
        </div>
      ) : result?.items.length ? (
        <section className="panel document-list">
          <div className="document-list-heading">
            <div>
              <h2>Files</h2>
              <span>{result.total} documents</span>
            </div>
            <span className="privacy-chip">Private to this tenant</span>
          </div>
          <div className="document-rows">
            {result.items.map((document) => (
              <article className="document-row" key={document.id}>
                <span className={`file-icon file-${document.content_type === "application/pdf" ? "pdf" : "text"}`}>
                  {document.original_filename.split(".").pop()?.toUpperCase().slice(0, 4) ?? "FILE"}
                </span>
                <div className="document-copy">
                  <strong>{document.original_filename}</strong>
                  <small>
                    {formatBytes(document.size_bytes)} · Added {formatDateTime(document.created_at)}
                  </small>
                </div>
                <StatusTag value={document.status} />
                <div className="document-actions">
                  {document.status === "pending_upload" && (
                    <button
                      className="button button-secondary button-small"
                      onClick={() => void retryCompletion(document)}
                      type="button"
                    >
                      Verify upload
                    </button>
                  )}
                  {document.status === "available" && (
                    <>
                      <button
                        className="button button-secondary button-small"
                        onClick={() => void requestDownload(document)}
                        type="button"
                      >
                        Get download link
                      </button>
                      {downloadLinks[document.id] && (
                        <a
                          className="button button-link button-small"
                          href={downloadLinks[document.id]}
                          rel="noreferrer"
                          target="_blank"
                        >
                          Open file
                        </a>
                      )}
                    </>
                  )}
                  {canDelete && (
                    <button
                      className="button button-danger button-small"
                      onClick={() => void deleteDocument(document)}
                      type="button"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
          <Pagination page={page} totalPages={result.total_pages} onChange={setPage} />
        </section>
      ) : (
        <div className="panel">
          <EmptyState
            title="No documents in this project"
            description={
              canUpload
                ? "Upload a file to make project knowledge available to your team."
                : "Files shared with this project will appear here."
            }
          />
        </div>
      )}
    </div>
  );
}
