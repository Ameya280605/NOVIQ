from collections.abc import Sequence
import math
import os
from typing import Any, cast

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.models import Document, DocumentChunk
from backend.app.services.document_indexing import embed_texts

DEFAULT_TOP_K = 5
MAX_TOP_K = 50
DEFAULT_SIMILARITY_THRESHOLD = 0.35
MAX_SOURCE_EXCERPT_CHARACTERS = 400


class RetrievalConfigurationError(ValueError):
    pass


class RetrievalUnavailableError(RuntimeError):
    pass


def _settings(
    top_k: int | None,
    similarity_threshold: float | None,
) -> tuple[int, float]:
    if top_k is None:
        try:
            top_k = int(os.getenv("NOVIQ_RAG_TOP_K", str(DEFAULT_TOP_K)))
        except ValueError as exc:
            raise RetrievalConfigurationError(
                "NOVIQ_RAG_TOP_K must be an integer"
            ) from exc
    if type(top_k) is not int or not 1 <= top_k <= MAX_TOP_K:
        raise RetrievalConfigurationError(
            f"NOVIQ_RAG_TOP_K must be between 1 and {MAX_TOP_K}"
        )

    if similarity_threshold is None:
        try:
            similarity_threshold = float(
                os.getenv(
                    "NOVIQ_RAG_SIMILARITY_THRESHOLD",
                    str(DEFAULT_SIMILARITY_THRESHOLD),
                )
            )
        except ValueError as exc:
            raise RetrievalConfigurationError(
                "NOVIQ_RAG_SIMILARITY_THRESHOLD must be a number"
            ) from exc
    if (
        isinstance(similarity_threshold, bool)
        or not isinstance(similarity_threshold, (int, float))
        or not math.isfinite(similarity_threshold)
        or not -1.0 <= similarity_threshold <= 1.0
    ):
        raise RetrievalConfigurationError(
            "NOVIQ_RAG_SIMILARITY_THRESHOLD must be between -1 and 1"
        )
    return top_k, float(similarity_threshold)


def _excerpt(text: str) -> str:
    normalized = " ".join(text.split())
    if len(normalized) <= MAX_SOURCE_EXCERPT_CHARACTERS:
        return normalized
    return normalized[: MAX_SOURCE_EXCERPT_CHARACTERS - 3].rstrip() + "..."


def retrieve_relevant_chunks(
    db: Session,
    tenant_id: int,
    query: str,
    project_id: int | None = None,
    *,
    top_k: int | None = None,
    similarity_threshold: float | None = None,
) -> list[dict[str, Any]]:
    if type(tenant_id) is not int or tenant_id < 1:
        raise ValueError("tenant_id must be a positive integer")
    if project_id is not None and (type(project_id) is not int or project_id < 1):
        raise ValueError("project_id must be a positive integer")
    if not isinstance(query, str) or not query.strip():
        raise ValueError("query must not be blank")

    result_limit, minimum_similarity = _settings(top_k, similarity_threshold)
    try:
        query_embeddings = embed_texts([query])
    except (ImportError, OSError, ConnectionError, TimeoutError) as exc:
        raise RetrievalUnavailableError(
            "The local document embedding model is unavailable"
        ) from exc
    if len(query_embeddings) != 1:
        raise ValueError("Query embedding model returned an invalid result")

    distance = DocumentChunk.embedding.cosine_distance(query_embeddings[0]).label(
        "cosine_distance"
    )
    statement = (
        select(DocumentChunk, Document.original_filename, Document.project_id, distance)
        .join(
            Document,
            (Document.id == DocumentChunk.document_id)
            & (Document.tenant_id == DocumentChunk.tenant_id),
        )
        .where(
            DocumentChunk.tenant_id == tenant_id,
            Document.tenant_id == tenant_id,
            Document.status == "available",
            Document.deleted_at.is_(None),
        )
        .order_by(
            distance.asc(),
            DocumentChunk.document_id.asc(),
            DocumentChunk.chunk_index.asc(),
        )
        .limit(result_limit)
    )
    if project_id is not None:
        statement = statement.where(Document.project_id == project_id)

    rows = cast(
        Sequence[tuple[DocumentChunk, str, int, float]],
        db.execute(statement).all(),
    )
    sources: list[dict[str, Any]] = []
    for chunk, document_name, source_project_id, cosine_distance in rows:
        similarity = 1.0 - float(cosine_distance)
        if similarity < minimum_similarity:
            continue
        sources.append(
            {
                "document_id": chunk.document_id,
                "document_name": document_name,
                "project_id": source_project_id,
                "chunk_index": chunk.chunk_index,
                "page_number": chunk.page_number,
                "similarity": round(similarity, 4),
                "excerpt": _excerpt(chunk.chunk_text),
                "context": chunk.chunk_text,
            }
        )
    return sources
