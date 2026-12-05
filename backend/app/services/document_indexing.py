from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from functools import lru_cache
from io import BytesIO
import math
from typing import Protocol, cast

from pypdf import PdfReader

EMBEDDING_MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"
EMBEDDING_DIMENSION = 384
CHUNK_SIZE_CHARACTERS = 1000
CHUNK_OVERLAP_CHARACTERS = 200
EMBEDDING_BATCH_SIZE = 32


class DocumentExtractionError(ValueError):
    pass


@dataclass(frozen=True)
class DocumentTextChunk:
    chunk_index: int
    page_number: int | None
    text: str


class _TextEncoder(Protocol):
    def encode(
        self,
        sentences: list[str],
        *,
        batch_size: int,
        normalize_embeddings: bool,
        show_progress_bar: bool,
    ) -> Sequence[Sequence[float]]: ...


def extract_document_pages(
    content: bytes,
    content_type: str,
) -> list[tuple[int | None, str]]:
    if content_type == "text/plain":
        try:
            return [(None, content.decode("utf-8-sig"))]
        except UnicodeDecodeError as exc:
            raise DocumentExtractionError(
                "Text documents must use UTF-8 encoding"
            ) from exc

    if content_type != "application/pdf":
        raise DocumentExtractionError(
            "Only PDF and plain-text documents can be indexed"
        )

    reader = PdfReader(BytesIO(content), strict=False)
    if reader.is_encrypted and not reader.decrypt(""):
        raise DocumentExtractionError("Encrypted PDF documents are unsupported")
    return [
        (page_number, page.extract_text() or "")
        for page_number, page in enumerate(reader.pages, start=1)
    ]


def chunk_document_pages(
    pages: Iterable[tuple[int | None, str]],
    *,
    chunk_size: int = CHUNK_SIZE_CHARACTERS,
    overlap: int = CHUNK_OVERLAP_CHARACTERS,
) -> list[DocumentTextChunk]:
    if (
        type(chunk_size) is not int
        or type(overlap) is not int
        or chunk_size < 1
        or overlap < 0
        or overlap >= chunk_size
    ):
        raise ValueError("Chunk size must be positive and exceed overlap")

    chunks: list[DocumentTextChunk] = []
    for page_number, page_text in pages:
        text = page_text.strip()
        start = 0
        while start < len(text):
            end = min(start + chunk_size, len(text))
            if end < len(text):
                boundary = max(
                    text.rfind(" ", start, end),
                    text.rfind("\n", start, end),
                )
                if boundary > start + chunk_size // 2:
                    end = boundary

            chunk_text = text[start:end].strip()
            if chunk_text:
                chunks.append(
                    DocumentTextChunk(
                        chunk_index=len(chunks),
                        page_number=page_number,
                        text=chunk_text,
                    )
                )
            if end == len(text):
                break
            start = max(end - overlap, start + 1)

    return chunks


@lru_cache(maxsize=1)
def _load_embedding_model() -> _TextEncoder:
    from sentence_transformers import SentenceTransformer

    return cast(
        _TextEncoder,
        SentenceTransformer(EMBEDDING_MODEL_NAME, device="cpu"),
    )


def embed_texts(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []

    vectors = _load_embedding_model().encode(
        texts,
        batch_size=EMBEDDING_BATCH_SIZE,
        normalize_embeddings=True,
        show_progress_bar=False,
    )
    if len(vectors) != len(texts):
        raise ValueError("Embedding model returned an unexpected result count")

    embeddings: list[list[float]] = []
    for vector in vectors:
        embedding = [float(value) for value in vector]
        if len(embedding) != EMBEDDING_DIMENSION or not all(
            math.isfinite(value) for value in embedding
        ):
            raise ValueError("Embedding model returned an invalid vector")
        embeddings.append(embedding)
    return embeddings
