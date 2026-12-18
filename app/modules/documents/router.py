"""Reusable Document Upload, Preview, Download, and Maintenance API Endpoints."""

import mimetypes
import uuid
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.file_security import save_isolated_upload, validate_uploaded_file
from app.core.logging import get_correlation_id
from app.core.object_auth import (
    _carrier_matches,
    get_carrier_identity_tokens,
    get_user_roles_set,
    is_global_operator,
)
from app.core.permissions import require_roles
from app.database.connection import get_db_session
from app.modules.authentication.models import User
from app.modules.documents.models import EntityDocument
from app.modules.documents.schemas import (
    EntityDocumentLinkRequest,
    EntityDocumentRenewRequest,
    EntityDocumentResponse,
)

router = APIRouter()

ALLOWED_DOCUMENT_EXTENSIONS = (
    ".pdf",
    ".docx",
    ".xlsx",
    ".txt",
    ".md",
    ".csv",
    ".png",
    ".jpg",
    ".jpeg",
)


async def _assert_document_access(
    session: AsyncSession,
    current_user: User,
    entity_type: str,
    entity_id: str,
) -> None:
    """Ensure Carrier users can only access documents belonging to their own carrier."""
    roles = await get_user_roles_set(session, current_user.id)
    if is_global_operator(roles):
        return
    if "Carrier" in roles and entity_type.lower() == "carrier":
        tokens = await get_carrier_identity_tokens(session, current_user)
        if _carrier_matches(tokens, entity_id, entity_id):
            return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You do not have permission to access documents for this entity.",
    )


@router.get(
    "",
    response_model=ApiResponse[List[EntityDocumentResponse]],
    status_code=status.HTTP_200_OK,
    summary="List documents for an entity or type",
)
async def list_documents(
    entity_type: Optional[str] = Query(None),
    entity_id: Optional[str] = Query(None),
    document_type: Optional[str] = Query(None),
    limit: int = Query(200, ge=1, le=1000),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier")),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[List[EntityDocumentResponse]]:
    roles = await get_user_roles_set(session, current_user.id)
    stmt = select(EntityDocument).order_by(EntityDocument.created_at.desc())
    if entity_type:
        stmt = stmt.where(EntityDocument.entity_type == entity_type.strip().lower())
    if entity_id:
        stmt = stmt.where(EntityDocument.entity_id == entity_id.strip())
    if document_type:
        stmt = stmt.where(EntityDocument.document_type == document_type.strip().upper())

    rows = (await session.execute(stmt.limit(limit))).scalars().all()
    if not is_global_operator(roles) and "Carrier" in roles:
        tokens = await get_carrier_identity_tokens(session, current_user)
        rows = [
            r for r in rows
            if r.entity_type == "carrier" and _carrier_matches(tokens, r.entity_id, r.entity_id)
        ]

    return ApiResponse(
        success=True,
        data=[EntityDocumentResponse.model_validate(r) for r in rows],
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/upload",
    response_model=ApiResponse[EntityDocumentResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Upload and store a document for any domain entity",
)
async def upload_document(
    file: UploadFile = File(...),
    entity_type: str = Form("carrier"),
    entity_id: str = Form(...),
    document_type: str = Form("OTHER"),
    valid_until: Optional[str] = Form(None),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier")),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[EntityDocumentResponse]:
    clean_entity_type = entity_type.strip().lower()
    clean_entity_id = entity_id.strip()
    if clean_entity_id.upper() != "PENDING":
        await _assert_document_access(session, current_user, clean_entity_type, clean_entity_id)

    content = await file.read()
    safe_name, ext = validate_uploaded_file(
        file.filename or "document.pdf",
        content,
        allowed_extensions=ALLOWED_DOCUMENT_EXTENSIONS,
    )
    stored_path = save_isolated_upload(content, ext)
    guessed_type = file.content_type or mimetypes.guess_type(safe_name)[0] or "application/octet-stream"

    doc = EntityDocument(
        entity_type=clean_entity_type,
        entity_id=clean_entity_id,
        document_type=document_type.strip().upper() or "OTHER",
        original_filename=safe_name,
        content_type=guessed_type,
        file_size=len(content),
        storage_path=str(stored_path),
        status="Active",
        valid_until=valid_until.strip() if valid_until and valid_until.strip() else None,
        uploaded_by_user_id=str(current_user.id),
        uploaded_by_name=current_user.full_name or current_user.email,
    )
    session.add(doc)
    await session.flush()
    await session.refresh(doc)

    return ApiResponse(
        success=True,
        data=EntityDocumentResponse.model_validate(doc),
        message=f"Document '{safe_name}' uploaded successfully.",
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/{doc_id}/link",
    response_model=ApiResponse[EntityDocumentResponse],
    status_code=status.HTTP_200_OK,
    summary="Link an uploaded document to a finalized entity ID",
)
async def link_document(
    doc_id: uuid.UUID,
    payload: EntityDocumentLinkRequest,
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[EntityDocumentResponse]:
    doc = (await session.execute(select(EntityDocument).where(EntityDocument.id == doc_id))).scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    doc.entity_type = payload.entity_type.strip().lower()
    doc.entity_id = payload.entity_id.strip()
    if payload.document_type:
        doc.document_type = payload.document_type.strip().upper()
    if payload.valid_until is not None:
        doc.valid_until = payload.valid_until.strip() or None
    await session.flush()
    await session.refresh(doc)

    return ApiResponse(
        success=True,
        data=EntityDocumentResponse.model_validate(doc),
        message="Document linked successfully.",
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/{doc_id}/renew",
    response_model=ApiResponse[EntityDocumentResponse],
    status_code=status.HTTP_200_OK,
    summary="Renew and verify a compliance document",
)
async def renew_document(
    doc_id: uuid.UUID,
    payload: EntityDocumentRenewRequest,
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[EntityDocumentResponse]:
    doc = (await session.execute(select(EntityDocument).where(EntityDocument.id == doc_id))).scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    doc.status = "Active"
    doc.valid_until = payload.valid_until.strip()
    await session.flush()
    await session.refresh(doc)

    return ApiResponse(
        success=True,
        data=EntityDocumentResponse.model_validate(doc),
        message="Document verified and renewed.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/{doc_id}/preview",
    summary="Preview a stored document inline",
)
async def preview_document(
    doc_id: uuid.UUID,
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier")),
    session: AsyncSession = Depends(get_db_session),
):
    doc = (await session.execute(select(EntityDocument).where(EntityDocument.id == doc_id))).scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    await _assert_document_access(session, current_user, doc.entity_type, doc.entity_id)
    file_path = Path(doc.storage_path)
    if not file_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored document file is missing.")

    return FileResponse(
        path=str(file_path),
        media_type=doc.content_type or "application/octet-stream",
        headers={"Content-Disposition": f'inline; filename="{doc.original_filename}"'},
    )


@router.get(
    "/{doc_id}/download",
    summary="Download a stored document as an attachment",
)
async def download_document(
    doc_id: uuid.UUID,
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier")),
    session: AsyncSession = Depends(get_db_session),
):
    doc = (await session.execute(select(EntityDocument).where(EntityDocument.id == doc_id))).scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    await _assert_document_access(session, current_user, doc.entity_type, doc.entity_id)
    file_path = Path(doc.storage_path)
    if not file_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored document file is missing.")

    return FileResponse(
        path=str(file_path),
        media_type=doc.content_type or "application/octet-stream",
        filename=doc.original_filename,
        headers={"Content-Disposition": f'attachment; filename="{doc.original_filename}"'},
    )


@router.delete(
    "/{doc_id}",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Delete a stored document",
)
async def delete_document(
    doc_id: uuid.UUID,
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[dict]:
    doc = (await session.execute(select(EntityDocument).where(EntityDocument.id == doc_id))).scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    file_path = Path(doc.storage_path)
    if file_path.exists():
        try:
            file_path.unlink()
        except OSError:
            pass
    await session.delete(doc)

    return ApiResponse(
        success=True,
        data={"deleted": str(doc_id)},
        message="Document deleted.",
        correlation_id=get_correlation_id(),
    )
