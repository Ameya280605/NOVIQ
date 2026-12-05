import ipaddress
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import (
    CheckConstraint,
    ForeignKeyConstraint,
    UniqueConstraint,
    create_engine,
    inspect,
    text,
)
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.orm import sessionmaker

from backend.app.models import (
    Base,
    Document,
    DocumentChunk,
    Project,
    Tenant,
    User,
)
from backend.app.services import document_retrieval


ROOT = Path(__file__).resolve().parents[2]
DATABASE_URL_ENV = "NOVIQ_MIGRATION_TEST_DATABASE_URL"
DATABASE_NAME = "noviq_migration_test"
DATABASE_USER = "noviq_migration_test"


def _validated_test_url() -> URL:
    value = os.getenv(DATABASE_URL_ENV)
    if not value:
        pytest.skip(f"Set {DATABASE_URL_ENV} to run PostgreSQL migration tests")

    try:
        url = make_url(value)
    except ArgumentError:
        pytest.fail(f"{DATABASE_URL_ENV} is not a valid SQLAlchemy URL")

    host = url.host or ""
    try:
        is_loopback = ipaddress.ip_address(host).is_loopback
    except ValueError:
        is_loopback = host.lower() == "localhost"

    if (
        url.drivername != "postgresql+psycopg"
        or not is_loopback
        or url.database != DATABASE_NAME
        or url.username != DATABASE_USER
        or not url.password
    ):
        pytest.fail(
            f"{DATABASE_URL_ENV} must use the dedicated local "
            f"{DATABASE_USER}@{DATABASE_NAME} PostgreSQL database"
        )

    return url


def test_empty_postgresql_database_upgrades_to_current_head() -> None:
    database_url = _validated_test_url()
    engine = create_engine(database_url)

    try:
        inspector = inspect(engine)
        existing_tables = inspector.get_table_names(schema="public")
        if existing_tables:
            pytest.fail(
                f"PostgreSQL migration test requires an empty {DATABASE_NAME}; "
                f"found tables: {', '.join(sorted(existing_tables))}"
            )

        migration_env = os.environ.copy()
        migration_env["DATABASE_URL"] = database_url.render_as_string(
            hide_password=False
        )
        result = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=ROOT,
            env=migration_env,
            capture_output=True,
            check=False,
            text=True,
        )
        if result.returncode:
            pytest.fail(
                "Alembic upgrade to head failed:\n"
                f"{result.stdout}\n{result.stderr}"
            )

        inspector = inspect(engine)
        expected_tables = set(Base.metadata.tables)
        actual_tables = set(inspector.get_table_names(schema="public"))
        assert actual_tables == expected_tables | {"alembic_version"}

        config = Config(str(ROOT / "alembic.ini"))
        heads = ScriptDirectory.from_config(config).get_heads()
        assert len(heads) == 1
        with engine.connect() as connection:
            applied_heads = set(
                connection.execute(
                    text("SELECT version_num FROM alembic_version")
                ).scalars()
            )
            pgvector_enabled = connection.scalar(
                text(
                    "SELECT EXISTS ("
                    "SELECT 1 FROM pg_extension WHERE extname = 'vector'"
                    ")"
                )
            )
        assert applied_heads == set(heads)
        assert pgvector_enabled is True

        for table in Base.metadata.sorted_tables:
            actual_columns = {
                column["name"]: column
                for column in inspector.get_columns(table.name, schema="public")
            }
            assert set(actual_columns) == set(table.columns.keys())
            for column in table.columns:
                actual_type = actual_columns[column.name]["type"].compile(
                    dialect=engine.dialect
                )
                expected_type = column.type.compile(dialect=engine.dialect)
                assert actual_type == expected_type
                assert actual_columns[column.name]["nullable"] is column.nullable

            expected_pk = tuple(column.name for column in table.primary_key.columns)
            actual_pk = tuple(
                inspector.get_pk_constraint(
                    table.name, schema="public"
                )["constrained_columns"]
                or ()
            )
            assert actual_pk == expected_pk

            expected_foreign_keys = {
                (
                    tuple(column.name for column in constraint.columns),
                    constraint.elements[0].column.table.name,
                    tuple(element.column.name for element in constraint.elements),
                )
                for constraint in table.constraints
                if isinstance(constraint, ForeignKeyConstraint)
            }
            actual_foreign_keys = {
                (
                    tuple(foreign_key["constrained_columns"] or ()),
                    foreign_key["referred_table"],
                    tuple(foreign_key["referred_columns"] or ()),
                )
                for foreign_key in inspector.get_foreign_keys(
                    table.name, schema="public"
                )
            }
            assert actual_foreign_keys == expected_foreign_keys

            expected_unique_constraints = {
                tuple(column.name for column in constraint.columns)
                for constraint in table.constraints
                if isinstance(constraint, UniqueConstraint)
            }
            actual_unique_constraints = {
                tuple(constraint["column_names"] or ())
                for constraint in inspector.get_unique_constraints(
                    table.name, schema="public"
                )
            }
            assert actual_unique_constraints == expected_unique_constraints

            expected_checks = {
                constraint.name
                for constraint in table.constraints
                if isinstance(constraint, CheckConstraint)
            }
            actual_checks = {
                constraint["name"]
                for constraint in inspector.get_check_constraints(
                    table.name, schema="public"
                )
            }
            assert actual_checks == expected_checks

            actual_indexes = {
                index["name"]: index
                for index in inspector.get_indexes(table.name, schema="public")
            }
            for expected_index in table.indexes:
                actual_index = actual_indexes[expected_index.name]
                expected_columns = [
                    column.name for column in expected_index.columns
                ]
                assert actual_index["column_names"] == expected_columns
                assert actual_index["unique"] is expected_index.unique
    finally:
        engine.dispose()


def test_pgvector_retrieval_is_relevant_and_tenant_scoped() -> None:
    database_url = _validated_test_url()
    admin_engine = create_engine(database_url)
    schema = f"document_retrieval_{uuid4().hex}"
    with admin_engine.connect() as connection:
        extension_existed = connection.scalar(
            text(
                "SELECT EXISTS ("
                "SELECT 1 FROM pg_extension WHERE extname = 'vector'"
                ")"
            )
        )
    with admin_engine.begin() as connection:
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))

    engine = create_engine(
        database_url,
        connect_args={"options": f"-csearch_path={schema},public"},
    )
    try:
        Base.metadata.create_all(engine)
        session_factory = sessionmaker(bind=engine)
        with session_factory.begin() as db:
            tenant = Tenant(name="Retrieval tenant")
            foreign_tenant = Tenant(name="Foreign retrieval tenant")
            db.add_all([tenant, foreign_tenant])
            db.flush()
            owner = User(
                tenant_id=tenant.id,
                name="Retrieval owner",
                email="retrieval-owner@example.test",
                password_hash="test-hash",
                role="owner",
            )
            foreign_owner = User(
                tenant_id=foreign_tenant.id,
                name="Foreign retrieval owner",
                email="retrieval-foreign@example.test",
                password_hash="test-hash",
                role="owner",
            )
            project = Project(tenant_id=tenant.id, name="Retrieval project")
            foreign_project = Project(
                tenant_id=foreign_tenant.id,
                name="Foreign retrieval project",
            )
            db.add_all([owner, foreign_owner, project, foreign_project])
            db.flush()

            def add_document(
                *,
                document_tenant_id: int,
                project_id: int,
                uploaded_by: int,
                filename: str,
                embedding: list[float],
                status: str = "available",
            ) -> Document:
                document = Document(
                    tenant_id=document_tenant_id,
                    project_id=project_id,
                    uploaded_by=uploaded_by,
                    original_filename=filename,
                    storage_key=f"documents/{uuid4().hex}",
                    content_type="text/plain",
                    size_bytes=32,
                    status=status,
                    deleted_at=(
                        datetime.now(timezone.utc)
                        if status == "deleted"
                        else None
                    ),
                )
                db.add(document)
                db.flush()
                db.add(
                    DocumentChunk(
                        tenant_id=document_tenant_id,
                        document_id=document.id,
                        chunk_index=0,
                        chunk_text=f"Content from {filename}",
                        embedding=embedding,
                    )
                )
                return document

            query_embedding = [1.0] + [0.0] * 383
            related_embedding = [0.8, 0.6] + [0.0] * 382
            exact = add_document(
                document_tenant_id=tenant.id,
                project_id=project.id,
                uploaded_by=owner.id,
                filename="exact.txt",
                embedding=query_embedding,
            )
            related = add_document(
                document_tenant_id=tenant.id,
                project_id=project.id,
                uploaded_by=owner.id,
                filename="related.txt",
                embedding=related_embedding,
            )
            deleted = add_document(
                document_tenant_id=tenant.id,
                project_id=project.id,
                uploaded_by=owner.id,
                filename="deleted.txt",
                embedding=query_embedding,
                status="deleted",
            )
            foreign = add_document(
                document_tenant_id=foreign_tenant.id,
                project_id=foreign_project.id,
                uploaded_by=foreign_owner.id,
                filename="foreign.txt",
                embedding=query_embedding,
            )
            tenant_id = tenant.id
            foreign_tenant_id = foreign_tenant.id
            project_id = project.id
            exact_id = exact.id
            related_id = related.id
            deleted_id = deleted.id
            foreign_id = foreign.id

        with session_factory() as db:
            with patch.object(
                document_retrieval,
                "embed_texts",
                return_value=[query_embedding],
            ):
                relevant = document_retrieval.retrieve_relevant_chunks(
                    db,
                    tenant_id,
                    "project guidance",
                    project_id=project_id,
                    top_k=5,
                    similarity_threshold=0.75,
                )
                top_one = document_retrieval.retrieve_relevant_chunks(
                    db,
                    tenant_id,
                    "project guidance",
                    project_id=project_id,
                    top_k=1,
                    similarity_threshold=0.75,
                )
            with patch.object(
                document_retrieval,
                "embed_texts",
                return_value=[[0.0, 1.0] + [0.0] * 382],
            ):
                empty = document_retrieval.retrieve_relevant_chunks(
                    db,
                    tenant_id,
                    "unrelated query",
                    project_id=project_id,
                    similarity_threshold=0.95,
                )
            with patch.object(
                document_retrieval,
                "embed_texts",
                return_value=[query_embedding],
            ):
                foreign_results = document_retrieval.retrieve_relevant_chunks(
                    db,
                    foreign_tenant_id,
                    "project guidance",
                    top_k=5,
                    similarity_threshold=0.95,
                )

        result_ids = [source["document_id"] for source in relevant]
        assert result_ids == [exact_id, related_id]
        assert deleted_id not in result_ids
        assert foreign_id not in result_ids
        assert relevant[0]["similarity"] == 1.0
        assert relevant[1]["similarity"] == 0.8
        assert [source["document_id"] for source in top_one] == [exact_id]
        assert empty == []
        assert [source["document_id"] for source in foreign_results] == [
            foreign_id
        ]
    finally:
        engine.dispose()
        with admin_engine.begin() as connection:
            connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
            if not extension_existed:
                connection.execute(text("DROP EXTENSION vector"))
        admin_engine.dispose()
