import os
import sys
import unittest
from datetime import datetime, timezone
from types import ModuleType
from unittest.mock import patch

_IMPORT_ENV = {
    "DATABASE_URL": "sqlite://",
    "JWT_SECRET_KEY": "document-indexing-test-signing-key",
}

with patch.dict(os.environ, _IMPORT_ENV):
    from sqlalchemy import create_engine, event
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    from backend.app.celery_app import celery_app
    from backend.app.models import (
        Base,
        Document,
        DocumentChunk,
        Project,
        Tenant,
        User,
    )
    from backend.app.services import document_indexing
    from backend.app.services.s3_storage import StorageServiceError
    from backend.app.tasks import documents as document_tasks


def _create_pdf(text: str) -> bytes:
    stream = f"BT /F1 12 Tf 10 100 Td ({text}) Tj ET".encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        (
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>"
        ),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        (f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream"),
    ]
    output = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for object_id, body in enumerate(objects, start=1):
        offsets.append(len(output))
        output.extend(f"{object_id} 0 obj\n".encode())
        output.extend(body)
        output.extend(b"\nendobj\n")

    xref_offset = len(output)
    output.extend(f"xref\n0 {len(objects) + 1}\n".encode())
    output.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        output.extend(f"{offset:010} 00000 n \n".encode())
    output.extend(
        (
            f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
            f"startxref\n{xref_offset}\n%%EOF\n"
        ).encode()
    )
    return bytes(output)


class DocumentTextProcessingTests(unittest.TestCase):
    def test_extracts_pdf_text_and_page_number(self) -> None:
        pages = document_indexing.extract_document_pages(
            _create_pdf("NOVIQ PDF text"),
            "application/pdf",
        )

        self.assertEqual(len(pages), 1)
        self.assertEqual(pages[0][0], 1)
        self.assertIn("NOVIQ PDF text", pages[0][1])

    def test_extracts_utf8_text_and_rejects_invalid_encoding(self) -> None:
        self.assertEqual(
            document_indexing.extract_document_pages(
                b"\xef\xbb\xbfhello text",
                "text/plain",
            ),
            [(None, "hello text")],
        )
        with self.assertRaises(document_indexing.DocumentExtractionError):
            document_indexing.extract_document_pages(b"\xff", "text/plain")

    def test_chunks_overlap_and_retain_page_numbers(self) -> None:
        chunks = document_indexing.chunk_document_pages(
            [(1, "abcdefghijklmnopqrstuvwxyz"), (2, "0123456789")],
            chunk_size=10,
            overlap=3,
        )

        self.assertEqual(
            [chunk.text for chunk in chunks[:4]],
            ["abcdefghij", "hijklmnopq", "opqrstuvwx", "vwxyz"],
        )
        self.assertEqual([chunk.page_number for chunk in chunks], [1, 1, 1, 1, 2])
        self.assertEqual([chunk.chunk_index for chunk in chunks], list(range(5)))
        with self.assertRaises(ValueError):
            document_indexing.chunk_document_pages(
                [(1, "text")], chunk_size=10, overlap=10
            )

    def test_embedding_model_is_lazy_cached_and_dimension_checked(self) -> None:
        created_models: list[object] = []

        class FakeModel:
            def encode(self, texts: list[str], **_kwargs) -> list[list[float]]:
                return [[0.25] * 384 for _ in texts]

        def create_model(*_args, **_kwargs) -> FakeModel:
            model = FakeModel()
            created_models.append(model)
            return model

        fake_module = ModuleType("sentence_transformers")
        setattr(fake_module, "SentenceTransformer", create_model)
        document_indexing._load_embedding_model.cache_clear()
        try:
            with patch.dict(sys.modules, {"sentence_transformers": fake_module}):
                first = document_indexing.embed_texts(["first"])
                second = document_indexing.embed_texts(["second"])
        finally:
            document_indexing._load_embedding_model.cache_clear()

        self.assertEqual(len(created_models), 1)
        self.assertEqual(len(first[0]), 384)
        self.assertEqual(len(second), 1)

        invalid_module = ModuleType("sentence_transformers")
        setattr(
            invalid_module,
            "SentenceTransformer",
            lambda *_args, **_kwargs: type(
                "InvalidModel",
                (),
                {"encode": lambda _self, texts, **_kwargs: [[0.0] for _ in texts]},
            )(),
        )
        try:
            with patch.dict(sys.modules, {"sentence_transformers": invalid_module}):
                with self.assertRaises(ValueError):
                    document_indexing.embed_texts(["invalid"])
        finally:
            document_indexing._load_embedding_model.cache_clear()


class DocumentIndexTaskTests(unittest.TestCase):
    def setUp(self) -> None:
        self.env_patch = patch.dict(
            os.environ,
            {
                **_IMPORT_ENV,
                "REDIS_URL": "redis://127.0.0.1:1/0",
                "CELERY_BROKER_URL": "memory://",
                "CELERY_RESULT_BACKEND": "cache+memory://",
            },
        )
        self.env_patch.start()
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        event.listen(self.engine, "connect", self._enable_foreign_keys)
        Base.metadata.create_all(self.engine)
        self.session_factory = sessionmaker(bind=self.engine)
        with self.session_factory() as db:
            tenant = Tenant(name="Indexing tenant")
            foreign_tenant = Tenant(name="Foreign indexing tenant")
            db.add_all([tenant, foreign_tenant])
            db.flush()
            owner = User(
                tenant_id=tenant.id,
                name="Owner",
                email="indexing-owner@example.test",
                password_hash="test-hash",
                role="owner",
            )
            foreign_owner = User(
                tenant_id=foreign_tenant.id,
                name="Foreign owner",
                email="indexing-foreign@example.test",
                password_hash="test-hash",
                role="owner",
            )
            project = Project(tenant_id=tenant.id, name="Indexing project")
            foreign_project = Project(
                tenant_id=foreign_tenant.id,
                name="Foreign indexing project",
            )
            db.add_all([owner, foreign_owner, project, foreign_project])
            db.flush()
            self.document = self._new_document(
                tenant.id,
                project.id,
                owner.id,
                storage_key="documents/" + "a" * 32,
            )
            self.foreign_document = self._new_document(
                foreign_tenant.id,
                foreign_project.id,
                foreign_owner.id,
                storage_key="documents/" + "b" * 32,
            )
            db.add_all([self.document, self.foreign_document])
            db.commit()
            self.tenant_id = tenant.id
            self.foreign_tenant_id = foreign_tenant.id
            self.document_id = self.document.id
            self.foreign_document_id = self.foreign_document.id
        self.content = b"Tenant-private document text."

        self.eager_settings = (
            celery_app.conf.task_always_eager,
            celery_app.conf.task_eager_propagates,
        )
        celery_app.conf.update(
            task_always_eager=True,
            task_eager_propagates=False,
        )
        self.session_patch = patch.object(
            document_tasks, "SessionLocal", self.session_factory
        )
        self.session_patch.start()

    def tearDown(self) -> None:
        celery_app.conf.update(
            task_always_eager=self.eager_settings[0],
            task_eager_propagates=self.eager_settings[1],
        )
        self.session_patch.stop()
        self.env_patch.stop()
        self.engine.dispose()

    @staticmethod
    def _enable_foreign_keys(connection, _record) -> None:
        del _record
        connection.execute("PRAGMA foreign_keys=ON")

    def _new_document(
        self,
        tenant_id: int,
        project_id: int,
        owner_id: int,
        *,
        storage_key: str,
        content_type: str = "text/plain",
        content: bytes = b"Tenant-private document text.",
        status: str = "available",
    ) -> Document:
        return Document(
            tenant_id=tenant_id,
            project_id=project_id,
            uploaded_by=owner_id,
            original_filename="source.txt",
            storage_key=storage_key,
            content_type=content_type,
            size_bytes=len(content),
            status=status,
            deleted_at=(
                datetime.now(timezone.utc) if status == "deletion_pending" else None
            ),
        )

    def _add_chunk(self, tenant_id: int, document_id: int) -> None:
        with self.session_factory() as db:
            db.add(
                DocumentChunk(
                    tenant_id=tenant_id,
                    document_id=document_id,
                    chunk_index=0,
                    chunk_text="previous indexed text",
                    embedding=[0.0] * 384,
                )
            )
            db.commit()

    def _read_chunks(self, tenant_id: int, document_id: int) -> list[DocumentChunk]:
        with self.session_factory() as db:
            return (
                db.query(DocumentChunk)
                .filter(
                    DocumentChunk.tenant_id == tenant_id,
                    DocumentChunk.document_id == document_id,
                )
                .order_by(DocumentChunk.chunk_index)
                .all()
            )

    def test_indexing_is_idempotent_and_replaces_chunks_atomically(self) -> None:
        self._add_chunk(self.tenant_id, self.document_id)
        with (
            patch.object(
                document_tasks.s3_storage,
                "get_object_content",
                return_value=self.content,
            ),
            patch.object(
                document_tasks,
                "embed_texts",
                return_value=[[0.1] * 384],
            ) as embed,
        ):
            first = document_tasks.index_document.apply(
                args=(self.tenant_id, self.document_id), throw=False
            )
            second = document_tasks.index_document.apply(
                args=(self.tenant_id, self.document_id), throw=False
            )

        self.assertTrue(first.successful(), repr(first.result))
        self.assertTrue(second.successful(), repr(second.result))
        self.assertEqual(first.result["status"], "indexed")
        self.assertEqual(second.result["chunk_count"], 1)
        chunks = self._read_chunks(self.tenant_id, self.document_id)
        self.assertEqual(len(chunks), 1)
        self.assertEqual(chunks[0].chunk_text, self.content.decode())
        self.assertEqual(len(chunks[0].embedding), 384)
        self.assertEqual(embed.call_count, 2)

    def test_transient_storage_failure_retries_indexing(self) -> None:
        with (
            patch.object(
                document_tasks.s3_storage,
                "get_object_content",
                side_effect=[
                    StorageServiceError("temporary", retryable=True),
                    self.content,
                ],
            ) as get_content,
            patch.object(
                document_tasks,
                "embed_texts",
                return_value=[[0.2] * 384],
            ),
        ):
            result = document_tasks.index_document.apply(
                args=(self.tenant_id, self.document_id), throw=False
            )

        self.assertTrue(result.successful(), repr(result.result))
        self.assertEqual(get_content.call_count, 2)
        self.assertEqual(result.result["status"], "indexed")

    def test_cross_tenant_task_cannot_read_or_change_foreign_document(self) -> None:
        self._add_chunk(self.foreign_tenant_id, self.foreign_document_id)
        with patch.object(
            document_tasks.s3_storage, "get_object_content"
        ) as get_content:
            result = document_tasks.index_document.apply(
                args=(self.tenant_id, self.foreign_document_id),
                throw=False,
            )

        self.assertTrue(result.successful(), repr(result.result))
        self.assertEqual(result.result["status"], "not_found")
        get_content.assert_not_called()
        self.assertEqual(
            len(self._read_chunks(self.foreign_tenant_id, self.foreign_document_id)),
            1,
        )

    def test_deleted_document_skips_download_and_removes_existing_chunks(self) -> None:
        with self.session_factory() as db:
            document = db.get(Document, self.document_id)
            document.status = "deletion_pending"
            document.deleted_at = datetime.now(timezone.utc)
            db.commit()
        self._add_chunk(self.tenant_id, self.document_id)

        with patch.object(
            document_tasks.s3_storage, "get_object_content"
        ) as get_content:
            result = document_tasks.index_document.apply(
                args=(self.tenant_id, self.document_id), throw=False
            )

        self.assertTrue(result.successful(), repr(result.result))
        self.assertEqual(result.result["status"], "not_available")
        get_content.assert_not_called()
        self.assertEqual(self._read_chunks(self.tenant_id, self.document_id), [])

    def test_deletion_during_embedding_prevents_chunk_reinsertion(self) -> None:
        self._add_chunk(self.tenant_id, self.document_id)

        def delete_while_embedding(_texts: list[str]) -> list[list[float]]:
            with self.session_factory() as db:
                document = db.get(Document, self.document_id)
                document.status = "deletion_pending"
                document.deleted_at = datetime.now(timezone.utc)
                db.commit()
            return [[0.3] * 384]

        with (
            patch.object(
                document_tasks.s3_storage,
                "get_object_content",
                return_value=self.content,
            ),
            patch.object(
                document_tasks,
                "embed_texts",
                side_effect=delete_while_embedding,
            ),
        ):
            result = document_tasks.index_document.apply(
                args=(self.tenant_id, self.document_id), throw=False
            )

        self.assertTrue(result.successful(), repr(result.result))
        self.assertEqual(result.result["status"], "not_available")
        self.assertEqual(self._read_chunks(self.tenant_id, self.document_id), [])

    def test_unsupported_uploads_are_not_downloaded_or_indexed(self) -> None:
        with self.session_factory() as db:
            document = db.get(Document, self.document_id)
            document.content_type = "image/png"
            db.commit()
        self._add_chunk(self.tenant_id, self.document_id)

        with patch.object(
            document_tasks.s3_storage, "get_object_content"
        ) as get_content:
            result = document_tasks.index_document.apply(
                args=(self.tenant_id, self.document_id), throw=False
            )

        self.assertTrue(result.successful(), repr(result.result))
        self.assertEqual(result.result["status"], "unsupported")
        get_content.assert_not_called()
        self.assertEqual(self._read_chunks(self.tenant_id, self.document_id), [])


if __name__ == "__main__":
    unittest.main()
