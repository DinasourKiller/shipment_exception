"""SLA Rules & RAG Document Chunk Database Models."""

from datetime import datetime
# from typing import Any, List, Optional
from typing import List, Optional
# from sqlalchemy import JSON, Boolean, DateTime, Float, Integer, String, Text, text
from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class SLARule(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Service Level Agreement threshold & penalty policy stored in PostgreSQL."""

    __tablename__ = "sla_rules"

    rule_code: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    tier: Mapped[str] = mapped_column(String(64), nullable=False, default="Tier 1 Strategic")
    modality: Mapped[str] = mapped_column(String(32), nullable=False, default="All")
    priority: Mapped[str] = mapped_column(String(32), nullable=False, default="MEDIUM", index=True)
    fleet_type: Mapped[str] = mapped_column(String(32), nullable=False, default="All", index=True)
    cargo_category: Mapped[str] = mapped_column(String(64), nullable=False, default="Normal", index=True)
    carrier_code: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    carrier_name: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    customer_tier: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, default="Standard")
    customer_expectations: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    pickup_deadline_hours: Mapped[float] = mapped_column(Float, nullable=False, default=2.0)
    delivery_deadline_hours: Mapped[float] = mapped_column(Float, nullable=False, default=24.0)
    grace_period_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    delay_penalty_per_hour: Mapped[float] = mapped_column(Float, nullable=False, default=500.0)
    max_penalty_cap: Mapped[float] = mapped_column(Float, nullable=False, default=10000.0)
    target_compliance_pct: Mapped[float] = mapped_column(Float, nullable=False, default=98.0)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    source_document: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    rag_extracted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    contractual_currency: Mapped[str] = mapped_column(String(10), nullable=False, default="USD")
    applicable_countries: Mapped[Optional[List[str]]] = mapped_column(JSON, nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    approval_status: Mapped[str] = mapped_column(String(32), nullable=False, default="APPROVED")
    approved_by: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    effective_from: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    effective_to: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class SLADocumentChunk(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Embedded SLA document chunk stored with qwen3-embedding:0.6b vectors."""

    __tablename__ = "sla_document_chunks"

    carrier_code: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    document_name: Mapped[str] = mapped_column(String(255), nullable=False)
    selected_modes: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    chunk_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    chunk_text: Mapped[str] = mapped_column(Text, nullable=False)
    embedding: Mapped[List[float]] = mapped_column(JSON, nullable=False)


# _SLA_NEW_COLUMNS = [
#     ("priority", "VARCHAR(32) NOT NULL DEFAULT 'MEDIUM'"),
#     ("fleet_type", "VARCHAR(32) NOT NULL DEFAULT 'All'"),
#     ("cargo_category", "VARCHAR(64) NOT NULL DEFAULT 'Normal'"),
#     ("carrier_code", "VARCHAR(64)"),
#     ("carrier_name", "VARCHAR(200)"),
#     ("customer_tier", "VARCHAR(64) DEFAULT 'Standard'"),
#     ("customer_expectations", "TEXT"),
#     ("source_document", "VARCHAR(255)"),
#     ("rag_extracted", "BOOLEAN NOT NULL DEFAULT FALSE"),
# ]


# async def ensure_sla_schema(engine: Any) -> None:
#     """Idempotently ensure new SLARule columns and sla_document_chunks table exist."""
#     async with engine.begin() as conn:
#         await conn.run_sync(
#             lambda sync_conn: SLADocumentChunk.__table__.create(sync_conn, checkfirst=True)
#         )
#         dialect = conn.dialect.name
#         for col_name, col_ddl in _SLA_NEW_COLUMNS:
#             try:
#                 if dialect == "postgresql":
#                     await conn.execute(
#                         text(f"ALTER TABLE sla_rules ADD COLUMN IF NOT EXISTS {col_name} {col_ddl}")
#                     )
#                 else:
#                     await conn.execute(text(f"ALTER TABLE sla_rules ADD COLUMN {col_name} {col_ddl}"))
#             except Exception:
#                 # Column already exists (SQLite) or table not yet created
#                 pass
