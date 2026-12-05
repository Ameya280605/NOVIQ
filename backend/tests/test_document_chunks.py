from sqlalchemy import CheckConstraint, ForeignKeyConstraint, UniqueConstraint
from sqlalchemy.dialects.postgresql import dialect
from sqlalchemy.schema import CreateIndex

from backend.app.models import Document, DocumentChunk


def test_document_chunk_embedding_and_page_schema() -> None:
    table = DocumentChunk.__table__

    assert table.c.embedding.type.dim == 384
    assert table.c.embedding.nullable is False
    assert table.c.chunk_text.nullable is False
    assert table.c.page_number.nullable is True
    assert {
        constraint.name
        for constraint in table.constraints
        if isinstance(constraint, CheckConstraint)
    } == {
        "ck_document_chunks_chunk_index",
        "ck_document_chunks_page_number",
    }


def test_document_chunk_ownership_is_composite_and_indexed() -> None:
    table = DocumentChunk.__table__
    ownership = next(
        constraint
        for constraint in table.constraints
        if isinstance(constraint, ForeignKeyConstraint)
    )
    ownership_elements = list(ownership.elements)
    unique_chunk_key = next(
        constraint
        for constraint in table.constraints
        if isinstance(constraint, UniqueConstraint)
    )

    assert [element.parent.name for element in ownership_elements] == [
        "tenant_id",
        "document_id",
    ]
    assert [element.column.name for element in ownership_elements] == [
        "tenant_id",
        "id",
    ]
    assert ownership_elements[0].column.table is Document.__table__
    assert ownership.ondelete == "CASCADE"
    assert [column.name for column in unique_chunk_key.columns] == [
        "tenant_id",
        "document_id",
        "chunk_index",
    ]


def test_document_and_embedding_indexes_support_scoped_cosine_search() -> None:
    document_index = next(
        index
        for index in Document.__table__.indexes
        if index.name == "uq_documents_tenant_id_id"
    )
    vector_index = next(
        index
        for index in DocumentChunk.__table__.indexes
        if index.name == "ix_document_chunks_embedding_hnsw"
    )
    compiled_vector_index = str(
        CreateIndex(vector_index).compile(dialect=dialect())
    )

    assert document_index.unique is True
    assert [column.name for column in document_index.columns] == [
        "tenant_id",
        "id",
    ]
    assert vector_index.dialect_options["postgresql"]["using"] == "hnsw"
    assert "vector_cosine_ops" in compiled_vector_index
