import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../api";
import {
  Notice,
  PageHeading,
  StatusTag,
} from "../components/Ui";
import type {
  AssistantReply,
  AssistantSource,
  Project,
  ProjectPage,
} from "../types";

interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  provider?: AssistantReply["provider"];
  sources?: AssistantSource[];
}

const firstMessage: ChatMessage = {
  id: 1,
  role: "assistant",
  content:
    "Hi, I’m NOVIQ AI. Ask about your projects and tasks, or search the documents your team has uploaded.",
};

function providerLabel(provider: AssistantReply["provider"]): string {
  if (provider === "gemini") return "Gemini · grounded";
  if (provider === "local_rag") return "Local RAG";
  return "Workspace data";
}

export function AssistantPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([firstMessage]);
  const [question, setQuestion] = useState("");
  const [projectId, setProjectId] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const endOfMessages = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    void api
      .get<ProjectPage>("/projects/?page=1&page_size=100")
      .then((result) => {
        if (active) setProjects(result.items);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setProjectError(
            loadError instanceof Error ? loadError.message : "Project filters are unavailable.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    endOfMessages.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  async function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if (!text || sending) return;
    setError(null);
    setQuestion("");
    setMessages((current) => [
      ...current,
      { id: Date.now(), role: "user", content: text },
    ]);
    setSending(true);
    try {
      const reply = await api.post<AssistantReply>("/assistant/query", {
        question: text,
        ...(projectId ? { project_id: Number(projectId) } : {}),
      });
      setMessages((current) => [
        ...current,
        {
          id: Date.now() + 1,
          role: "assistant",
          content: reply.answer,
          provider: reply.provider,
          sources: reply.sources,
        },
      ]);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The assistant could not answer. Please try again.",
      );
    } finally {
      setSending(false);
    }
  }

  function setPrompt(value: string) {
    setQuestion(value);
    setError(null);
  }

  return (
    <div className="page-stack assistant-page">
      <PageHeading
        eyebrow="YOUR PROJECT KNOWLEDGE"
        title="AI assistant"
        description="Answers use your tenant's project data and retrieved document context."
      />

      <section className="assistant-surface">
        <div className="assistant-topline">
          <div className="assistant-identity">
            <span className="assistant-orb" aria-hidden="true">N</span>
            <div>
              <strong>NOVIQ AI</strong>
              <small>Grounded in your workspace</small>
            </div>
          </div>
          <label className="field assistant-project-filter">
            <span>Limit document search</span>
            <select
              onChange={(event) => setProjectId(event.target.value)}
              value={projectId}
            >
              <option value="">All projects</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>{project.name}</option>
              ))}
            </select>
          </label>
        </div>

        {projectError && <Notice tone="info">{projectError}</Notice>}
        {error && <Notice>{error}</Notice>}

        <div className="chat-thread" aria-live="polite" aria-label="Conversation">
          {messages.map((message) => (
            <article
              className={`chat-message chat-${message.role}`}
              key={message.id}
            >
              {message.role === "assistant" && (
                <span className="chat-avatar" aria-hidden="true">N</span>
              )}
              <div className="chat-bubble-wrap">
                {message.provider && (
                  <div className="chat-meta">
                    <span>{providerLabel(message.provider)}</span>
                  </div>
                )}
                <div className="chat-bubble">
                  <p>{message.content}</p>
                </div>
                {message.sources && message.sources.length > 0 && (
                  <div className="source-list">
                    <span className="source-heading">Sources</span>
                    {message.sources.map((source, index) => {
                      const title =
                        typeof source.document_name === "string"
                          ? source.document_name
                          : typeof source.document_id === "number"
                            ? `Document ${source.document_id}`
                            : `Source ${index + 1}`;
                      return (
                        <div className="source-card" key={`${title}-${index}`}>
                          <span className="source-index">{String(index + 1).padStart(2, "0")}</span>
                          <div>
                            <strong>{title}</strong>
                            {typeof source.page_number === "number" && (
                              <small>Page {source.page_number}</small>
                            )}
                            {typeof source.excerpt === "string" && (
                              <p>{source.excerpt}</p>
                            )}
                          </div>
                          {typeof source.similarity === "number" && (
                            <StatusTag value={`${Math.round(source.similarity * 100)}% match`} />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              {message.role === "user" && (
                <span className="chat-avatar user-avatar" aria-hidden="true">You</span>
              )}
            </article>
          ))}
          {sending && (
            <div className="chat-message chat-assistant">
              <span className="chat-avatar" aria-hidden="true">N</span>
              <div className="chat-bubble typing-bubble" role="status">
                <span />
                <span />
                <span />
                <small>Searching your workspace...</small>
              </div>
            </div>
          )}
          <div ref={endOfMessages} />
        </div>

        {messages.length === 1 && (
          <div className="suggestion-row" aria-label="Suggested questions">
            <button type="button" onClick={() => setPrompt("Which tasks are overdue?")}>
              Which tasks are overdue?
            </button>
            <button type="button" onClick={() => setPrompt("Summarize the project status")}>
              Summarize project status
            </button>
            <button type="button" onClick={() => setPrompt("What do our documents say about the project?")}>
              Search project documents
            </button>
          </div>
        )}

        <form className="chat-composer" onSubmit={submitQuestion}>
          <label className="sr-only" htmlFor="assistant-question">Ask NOVIQ AI</label>
          <textarea
            id="assistant-question"
            maxLength={1000}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="Ask a question about your projects or documents..."
            rows={2}
            value={question}
          />
          <div className="composer-footer">
            <span>
              {projectId
                ? "Document retrieval limited to selected project"
                : "Answers follow your account's tenant access"}
            </span>
            <button
              className="button button-primary"
              disabled={sending || !question.trim()}
              type="submit"
            >
              {sending ? "Thinking..." : "Send"}
              <span aria-hidden="true">↗</span>
            </button>
          </div>
        </form>
        <p className="assistant-disclaimer">
          Gemini is used only when enabled by the server. Document answers cite
          retrieved passages; verify important decisions against the source.
        </p>
      </section>
    </div>
  );
}
