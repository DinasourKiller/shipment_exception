"""Reusable Entity Documents Database Model."""

# from typing import Any, Optional
from typing import Optional

from sqlalchemy import Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Base,
    TimestampMixin,
    UUIDPrimaryKeyOnlyMixin,
)


class EntityDocument(
    Base,
    UUIDPrimaryKeyOnlyMixin,
    TimestampMixin,
):
    """Persisted document metadata linked to any domain entity
    (carrier, shipment, exception, etc.).
    """

    __tablename__ = "entity_documents"

    __table_args__ = (
        Index(
            "ix_entity_documents_entity",
            "entity_type",
            "entity_id",
        ),
    )

    entity_type: Mapped[str] = mapped_column(
        String(50),
        index=True,
        nullable=False,
    )

    entity_id: Mapped[str] = mapped_column(
        String(120),
        index=True,
        nullable=False,
    )

    document_type: Mapped[str] = mapped_column(
        String(64),
        index=True,
        nullable=False,
        default="OTHER",
    )

    original_filename: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )

    content_type: Mapped[str] = mapped_column(
        String(120),
        nullable=False,
        default="application/octet-stream",
    )

    file_size: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
    )

    storage_path: Mapped[str] = mapped_column(
        Text,
        nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="Active",
    )

    valid_until: Mapped[Optional[str]] = mapped_column(
        String(32),
        nullable=True,
    )

    uploaded_by_user_id: Mapped[Optional[str]] = mapped_column(
        String(64),
        nullable=True,
    )

    uploaded_by_name: Mapped[Optional[str]] = mapped_column(
        String(150),
        nullable=True,
    )


# async def ensure_documents_schema(engine: Any) -> None:
#     """Idempotently ensure the entity_documents table exists."""

#     async with engine.begin() as conn:
#         await conn.run_sync(
#             lambda sync_conn: EntityDocument.__table__.create(
#                 sync_conn,
#                 checkfirst=True,
#             )
#         )