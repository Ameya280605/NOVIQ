import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from backend.app.services import document_retrieval


class _FakeResult:
    def __init__(self, rows):
        self._rows = rows

    def all(self):
        return self._rows


class _FakeSession:
    def __init__(self, rows):
        self.rows = rows
        self.statement = None

    def execute(self, statement):
        self.statement = statement
        return _FakeResult(self.rows)


class DocumentRetrievalTests(unittest.TestCase):
    def test_returns_relevant_chunks_with_source_references(self) -> None:
        chunk = SimpleNamespace(
            document_id=41,
            chunk_index=2,
            page_number=3,
            chunk_text="Relevant project guidance.",
        )
        db = _FakeSession([(chunk, "guide.pdf", 12, 0.12)])

        with patch.object(
            document_retrieval,
            "embed_texts",
            return_value=[[1.0] + [0.0] * 383],
        ) as embed:
            sources = document_retrieval.retrieve_relevant_chunks(
                db,
                tenant_id=7,
                query="How should the project proceed?",
                project_id=12,
                top_k=4,
                similarity_threshold=0.8,
            )

        self.assertEqual(len(sources), 1)
        self.assertEqual(
            sources[0],
            {
                "document_id": 41,
                "document_name": "guide.pdf",
                "project_id": 12,
                "chunk_index": 2,
                "page_number": 3,
                "similarity": 0.88,
                "excerpt": "Relevant project guidance.",
                "context": "Relevant project guidance.",
            },
        )
        embed.assert_called_once_with(["How should the project proceed?"])
        self.assertEqual(db.statement._limit_clause.value, 4)
        where_sql = str(db.statement.whereclause)
        self.assertIn("document_chunks.tenant_id", where_sql)
        self.assertIn("documents.tenant_id", where_sql)
        self.assertIn("documents.status", where_sql)
        self.assertIn("documents.deleted_at IS NULL", where_sql)
        self.assertIn("documents.project_id", where_sql)

    def test_returns_empty_when_no_chunks_meet_threshold(self) -> None:
        chunk = SimpleNamespace(
            document_id=41,
            chunk_index=0,
            page_number=None,
            chunk_text="Weakly related content",
        )
        db = _FakeSession([(chunk, "notes.txt", 12, 0.9)])

        with patch.object(
            document_retrieval,
            "embed_texts",
            return_value=[[1.0] + [0.0] * 383],
        ):
            sources = document_retrieval.retrieve_relevant_chunks(
                db,
                tenant_id=7,
                query="Unrelated question",
                similarity_threshold=0.5,
            )

        self.assertEqual(sources, [])

    def test_empty_database_results_return_no_sources(self) -> None:
        db = _FakeSession([])

        with patch.object(
            document_retrieval,
            "embed_texts",
            return_value=[[1.0] + [0.0] * 383],
        ):
            sources = document_retrieval.retrieve_relevant_chunks(
                db,
                tenant_id=7,
                query="No matching document",
            )

        self.assertEqual(sources, [])

    def test_invalid_runtime_configuration_fails_explicitly(self) -> None:
        db = _FakeSession([])
        with patch.dict(os.environ, {"NOVIQ_RAG_TOP_K": "0"}):
            with self.assertRaises(document_retrieval.RetrievalConfigurationError):
                document_retrieval.retrieve_relevant_chunks(
                    db,
                    tenant_id=7,
                    query="Question",
                )

    def test_runtime_environment_config_controls_limit_and_threshold(self) -> None:
        chunk = SimpleNamespace(
            document_id=41,
            chunk_index=0,
            page_number=None,
            chunk_text="Relevant passage",
        )
        db = _FakeSession([(chunk, "notes.txt", 12, 0.5)])
        with (
            patch.dict(
                os.environ,
                {
                    "NOVIQ_RAG_TOP_K": "2",
                    "NOVIQ_RAG_SIMILARITY_THRESHOLD": "0.4",
                },
            ),
            patch.object(
                document_retrieval,
                "embed_texts",
                return_value=[[1.0] + [0.0] * 383],
            ),
        ):
            sources = document_retrieval.retrieve_relevant_chunks(
                db,
                tenant_id=7,
                query="Question",
            )

        self.assertEqual(len(sources), 1)
        self.assertEqual(db.statement._limit_clause.value, 2)

    def test_embedding_model_failure_is_reported_as_unavailable(self) -> None:
        db = _FakeSession([])
        with patch.object(
            document_retrieval,
            "embed_texts",
            side_effect=OSError("model weights unavailable"),
        ):
            with self.assertRaises(document_retrieval.RetrievalUnavailableError):
                document_retrieval.retrieve_relevant_chunks(
                    db,
                    tenant_id=7,
                    query="Question",
                )
