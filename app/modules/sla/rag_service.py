"""Local RAG Service for SLA Document Extraction & Q&A.

Uses `qwen3-embedding:0.6b` for chunk/query embeddings, `numpy` cosine similarity
for retrieval, and `gemma2:2b` for structured SLA rule extraction scoped strictly
to the selected Carrier Transport Modes (`Ground`, `Air`, `Water`).
"""

import io
import json
import re
import uuid
import xml.etree.ElementTree as ET
import zipfile
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ValidationException
from app.core.logging import get_logger
from app.integrations.ollama.client import OllamaClient
from app.modules.ai.prompts import sanitize_untrusted_text, wrap_untrusted
from app.modules.sla.models import SLADocumentChunk
from app.modules.sla.schemas import SLARagCandidate

logger = get_logger("control_tower.sla.rag")

EMBEDDING_MODEL = "qwen3-embedding:0.6b"
EXTRACTION_LLM_MODEL = "gemma2:2b"
CANONICAL_MODES = ("Ground", "Air", "Water")
VALID_PRIORITIES = ("CRITICAL", "HIGH", "MEDIUM", "LOW")

_MODE_ALIASES = {
    "ground": "Ground",
    "road": "Ground",
    "rail": "Ground",
    "truck": "Ground",
    "van": "Ground",
    "air": "Air",
    "air cargo": "Air",
    "flight": "Air",
    "water": "Water",
    "ocean": "Water",
    "sea": "Water",
    "vessel": "Water",
    "maritime": "Water",
}


def normalize_selected_modes(modes: Optional[List[str]]) -> List[str]:
    """Normalize transport mode selections to canonical Ground / Air / Water values."""
    if not modes:
        return ["Ground"]
    result: List[str] = []
    for raw in modes:
        for part in str(raw or "").split(","):
            key = part.strip().lower()
            mapped = _MODE_ALIASES.get(key)
            if mapped and mapped not in result:
                result.append(mapped)
    return result or ["Ground"]


def extract_text_from_document(filename: str, content_bytes: bytes) -> str:
    """Safely extract plain text from PDF, DOCX, TXT, MD, or CSV SLA documents."""
    if not content_bytes or len(content_bytes) > 10 * 1024 * 1024:
        raise ValidationException("SLA document must be non-empty and under 10 MB.")

    lower = (filename or "").lower()
    text_parts: List[str] = []

    if lower.endswith(".pdf") or content_bytes[:4] == b"%PDF":
        try:
            import pdfplumber

            with pdfplumber.open(io.BytesIO(content_bytes)) as pdf:
                for page in pdf.pages:
                    page_txt = page.extract_text() or ""
                    if page_txt:
                        text_parts.append(page_txt)
                    for tbl in page.extract_tables() or []:
                        for row in tbl:
                            if row:
                                cells = [re.sub(r"\s+", " ", str(c or "")).strip() for c in row]
                                if any(cells):
                                    text_parts.append(" | ".join(cells))
        except Exception:
            pass
        if not text_parts:
            try:
                import fitz  # PyMuPDF

                with fitz.open(stream=content_bytes, filetype="pdf") as doc:
                    for page in doc:
                        text_parts.append(page.get_text("text"))
            except Exception:
                try:
                    from pypdf import PdfReader

                    reader = PdfReader(io.BytesIO(content_bytes))
                    for page in reader.pages:
                        text_parts.append(page.extract_text() or "")
                except Exception as exc:
                    raise ValidationException(f"Unable to parse PDF document: {exc}")
    elif lower.endswith(".docx"):
        try:
            with zipfile.ZipFile(io.BytesIO(content_bytes)) as zf:
                xml_bytes = zf.read("word/document.xml")
            root = ET.fromstring(xml_bytes)
            paragraphs = []
            for elem in root.iter():
                if elem.tag.endswith("}t") and elem.text:
                    paragraphs.append(elem.text)
                elif elem.tag.endswith("}p"):
                    paragraphs.append("\n")
            text_parts.append("".join(paragraphs))
        except Exception as exc:
            raise ValidationException(f"Unable to parse DOCX document: {exc}")
    elif lower.endswith((".txt", ".md", ".csv", ".json")):
        text_parts.append(content_bytes.decode("utf-8", errors="ignore"))
    else:
        raise ValidationException("Unsupported SLA document format. Allowed: PDF, DOCX, TXT, MD, CSV.")

    full_text = "\n".join(text_parts).strip()
    if len(full_text) < 20:
        raise ValidationException("Uploaded SLA document contains insufficient readable text.")
    return full_text


def chunk_document_text(text: str, chunk_size: int = 550, overlap: int = 100) -> List[str]:
    """Split text into overlapping chunks preserving line boundaries where possible."""
    cleaned = re.sub(r"\r\n?", "\n", text).strip()
    if len(cleaned) <= chunk_size:
        return [cleaned]

    chunks: List[str] = []
    start = 0
    while start < len(cleaned):
        end = min(len(cleaned), start + chunk_size)
        if end < len(cleaned):
            nl = cleaned.rfind("\n", start + chunk_size // 2, end)
            if nl > start:
                end = nl
        piece = cleaned[start:end].strip()
        if piece:
            chunks.append(piece)
        if end >= len(cleaned):
            break
        start = max(end - overlap, start + 1)
    return chunks


def _cosine_top_k(query_vec: List[float], chunk_vecs: List[List[float]], k: int = 6) -> List[int]:
    """Rank chunk indices by cosine similarity using numpy."""
    if not query_vec or not chunk_vecs:
        return list(range(min(k, len(chunk_vecs))))
    q = np.asarray(query_vec, dtype=np.float32)
    q_norm = np.linalg.norm(q)
    if q_norm == 0:
        return list(range(min(k, len(chunk_vecs))))
    q = q / q_norm

    scores: List[Tuple[int, float]] = []
    for idx, vec in enumerate(chunk_vecs):
        v = np.asarray(vec, dtype=np.float32)
        if v.shape != q.shape:
            scores.append((idx, 0.0))
            continue
        v_norm = np.linalg.norm(v)
        sim = float(np.dot(q, v / v_norm)) if v_norm > 0 else 0.0
        scores.append((idx, sim))
    scores.sort(key=lambda x: x[1], reverse=True)
    return [idx for idx, _ in scores[:k]]


def _normalize_priority(raw: Optional[str]) -> str:
    val = str(raw or "MEDIUM").strip().upper()
    if val in VALID_PRIORITIES:
        return val
    if "CRIT" in val or "URG" in val or "P1" in val:
        return "CRITICAL"
    if "HIGH" in val or "EXP" in val or "P2" in val:
        return "HIGH"
    if "LOW" in val or "ECON" in val or "P4" in val:
        return "LOW"
    return "MEDIUM"


def _normalize_category(raw: Optional[str]) -> str:
    val = str(raw or "Normal").strip()
    low = val.lower()
    if "cool" in low or "chamber" in low or "cold" in low or "reefer" in low or "pharma" in low:
        return "Cooling Chamber"
    if "haz" in low or "chem" in low or "danger" in low:
        return "Hazardous"
    if "frag" in low or "glass" in low:
        return "Fragile"
    return "Normal"


def _extract_structured_table_rules(
    text: str,
    selected_modes: List[str],
    carrier_code: Optional[str],
    filename: str,
) -> List[SLARagCandidate]:
    """Parse section/table-structured SLA agreements deterministically (mode x category x priority)."""
    tier_match = re.search(r"Customer\s+Tier\s*[:|]?\s*(Tier\s*1\s*Strategic|Enterprise|Standard)", text, re.IGNORECASE)
    doc_tier = tier_match.group(1).strip() if tier_match else "Standard"
    if doc_tier.lower() == "enterprise":
        doc_tier = "Enterprise"
    elif "tier 1" in doc_tier.lower():
        doc_tier = "Tier 1 Strategic"
    else:
        doc_tier = "Standard"

    prefix = (carrier_code or "SLA").upper().replace(" ", "-")[:10]
    current_mode: Optional[str] = None
    current_category = "Normal"
    found: Dict[Tuple[str, str, str], SLARagCandidate] = {}

    lines = [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines() if ln.strip()]
    for idx, line in enumerate(lines):
        low = line.lower()

        # Detect mode section headers (e.g. "1. Ground (Road & Rail) Commitments")
        if re.match(r"^(?:#+\s*)?\d+\.?\s+ground\b", low) or "ground (road" in low:
            current_mode = "Ground"
            continue
        if re.match(r"^(?:#+\s*)?\d+\.?\s+air\b", low) or "air (air cargo)" in low:
            current_mode = "Air"
            continue
        if re.match(r"^(?:#+\s*)?\d+\.?\s+water\b", low) or "water (ocean" in low:
            current_mode = "Water"
            continue
        if re.match(r"^(?:#+\s*)?\d+\.?\s+(sla monitoring|sla violation|sla review|agreement approval)\b", low):
            current_mode = None
            continue

        # Detect category headers (e.g. "1.1 Category: Cooling Chamber ..." or "Category: Normal")
        if "category:" in low or re.match(r"^\d+\.\d+\s+category", low):
            current_category = _normalize_category(line)
            continue

        if current_mode not in selected_modes:
            continue

        # Match priority row in piped table or multi-line text window
        prio_m = re.match(r"^(CRITICAL|HIGH|MEDIUM|LOW)\b", line, re.IGNORECASE)
        if not prio_m:
            continue

        prio = prio_m.group(1).upper()
        # Combine current line with up to 4 following lines if non-piped OCR text wrapped across lines
        window_parts = [line]
        if "|" not in line:
            for nxt in lines[idx + 1 : idx + 5]:
                if re.match(r"^(CRITICAL|HIGH|MEDIUM|LOW)\b", nxt, re.IGNORECASE) or "category:" in nxt.lower() or re.match(r"^\d+\.", nxt):
                    break
                window_parts.append(nxt)
        window = " ".join(window_parts)

        # Extract numeric SLA metrics (supports INR/₹/Rs., USD/$, EUR/€, GBP/£)
        curr_code = "INR"
        if re.search(r"(\$|USD\b)", window, re.IGNORECASE) and not re.search(r"(₹|INR\b|Rs\.?)", window, re.IGNORECASE):
            curr_code = "USD"
        elif re.search(r"(€|EUR\b)", window, re.IGNORECASE):
            curr_code = "EUR"
        elif re.search(r"(£|GBP\b)", window, re.IGNORECASE):
            curr_code = "GBP"

        hrs = re.findall(r"(\d+(?:\.\d+)?)\s*hours?\b", window, re.IGNORECASE)
        mins = re.findall(r"(\d+)\s*min(?:ute)?s?\b", window, re.IGNORECASE)
        pen_m = re.search(r"(?:₹|INR|Rs\.?|\$|USD|€|EUR|£|GBP)\s*([\d,]+(?:\.\d+)?)\s*/\s*hr", window, re.IGNORECASE)
        cap_m = re.search(r"Cap\s*:\s*(?:₹|INR|Rs\.?|\$|USD|€|EUR|£|GBP)?\s*([\d,]+(?:\.\d+)?)", window, re.IGNORECASE)
        comp_m = re.search(r"(\d+(?:\.\d+)?)\s*%", window)

        if len(hrs) < 2 and not mins and not pen_m:
            continue

        pickup_h = float(hrs[0]) if len(hrs) >= 1 else 2.0
        delivery_h = float(hrs[1]) if len(hrs) >= 2 else 24.0
        grace_m = int(mins[0]) if mins else 30
        penalty = float(pen_m.group(1).replace(",", "")) if pen_m else 500.0
        cap = float(cap_m.group(1).replace(",", "")) if cap_m else 10000.0
        comp = float(comp_m.group(1)) if comp_m else 98.0

        # Extract customer expectation text
        expectation = None
        if "|" in line:
            parts = [p.strip() for p in line.split("|")]
            if len(parts) >= 2 and parts[1]:
                expectation = parts[1][:300]
        if not expectation:
            cleaned_exp = re.sub(r"^(CRITICAL|HIGH|MEDIUM|LOW)\s*", "", window, flags=re.IGNORECASE)
            cleaned_exp = re.split(r"\b\d+(?:\.\d+)?\s*hours?\b", cleaned_exp, maxsplit=1)[0].strip(" |-")
            if len(cleaned_exp) > 8:
                expectation = cleaned_exp[:300]

        key = (current_mode, current_category, prio)
        if key not in found:
            code = f"{prefix}-{current_mode[:3].upper()}-{prio[:3]}-{'CC' if current_category == 'Cooling Chamber' else 'NM'}-{uuid.uuid4().hex[:3].upper()}"
            found[key] = SLARagCandidate(
                rule_code=code,
                name=f"{current_mode} {current_category} ({prio} Priority)",
                priority=prio,
                fleet_type=current_mode,
                cargo_category=current_category,
                customer_tier=doc_tier,
                customer_expectations=expectation,
                pickup_deadline_hours=pickup_h,
                delivery_deadline_hours=delivery_h,
                grace_period_minutes=grace_m,
                delay_penalty_per_hour=penalty,
                max_penalty_cap=cap,
                contractual_currency=curr_code,
                target_compliance_pct=min(100.0, comp),
                description=f"Extracted from {filename} ({current_mode} • {current_category} • {prio}).",
            )

    return list(found.values())


def _heuristic_sla_fallback(
    text: str,
    selected_modes: List[str],
    carrier_code: Optional[str],
) -> List[SLARagCandidate]:
    """Deterministic SLA extractor if LLM output is unavailable or incomplete."""
    low = text.lower()
    categories = []
    if any(k in low for k in ("cooling chamber", "cold-chain", "cold chain", "refrigerated", "2°c", "8°c", "-20")):
        categories.append("Cooling Chamber")
    if "normal" in low or "ambient" in low or "standard" in low or not categories:
        categories.append("Normal")

    defaults_by_priority = {
        "CRITICAL": (1.0, 12.0, 15, 1200.0, 25000.0, 99.5),
        "HIGH": (2.0, 24.0, 20, 750.0, 15000.0, 99.0),
        "MEDIUM": (4.0, 48.0, 30, 500.0, 10000.0, 98.0),
        "LOW": (6.0, 72.0, 60, 250.0, 5000.0, 95.0),
    }

    candidates: List[SLARagCandidate] = []
    prefix = (carrier_code or "SLA").upper().replace(" ", "-")[:10]
    for mode in selected_modes:
        mode_factor = 0.5 if mode == "Air" else 2.5 if mode == "Water" else 1.0
        for cat in categories:
            for prio in ("CRITICAL", "HIGH", "MEDIUM"):
                pk, dl, gr, pen, cap, comp = defaults_by_priority[prio]
                dl_adj = round(max(4.0, dl * mode_factor), 1)
                code = f"{prefix}-{mode[:3].upper()}-{prio[:3]}-{'CC' if cat == 'Cooling Chamber' else 'NM'}-{uuid.uuid4().hex[:3].upper()}"
                candidates.append(
                    SLARagCandidate(
                        rule_code=code,
                        name=f"{mode} {cat} ({prio} Priority)",
                        priority=prio,
                        fleet_type=mode,
                        cargo_category=cat,
                        customer_tier="Tier 1 Strategic" if prio == "CRITICAL" else "Standard",
                        customer_expectations=f"{cat} handling via {mode} with {dl_adj}h delivery SLA.",
                        pickup_deadline_hours=pk,
                        delivery_deadline_hours=dl_adj,
                        grace_period_minutes=gr,
                        delay_penalty_per_hour=pen,
                        max_penalty_cap=cap,
                        target_compliance_pct=comp,
                        description=f"Extracted from SLA agreement for {mode} ({cat}, {prio}).",
                    )
                )
    return candidates


class SLARagService:
    """Orchestrates document chunking, dynamic embedding indexing, and dynamic LLM extraction."""

    def __init__(self, db: AsyncSession) -> None:
        from app.core.ai_config_store import load_runtime_ai_config
        from app.config import get_settings

        self.db = db
        cfg = load_runtime_ai_config()
        settings = get_settings()
        self.embedding_model = str(cfg.get("embedding_model") or EMBEDDING_MODEL)
        self.llm_model = str(cfg.get("ollama_model") or settings.OLLAMA_MODEL or EXTRACTION_LLM_MODEL)
        embed_base = settings.OLLAMA_BASE_URL if (cfg.get("provider") or "ollama") in {"groq", "anthropic", "gemini"} else cfg.get("ollama_base_url")
        self.embed_client = OllamaClient(base_url=embed_base, model=self.embedding_model, timeout_seconds=45.0, provider="ollama")
        self.llm_client = OllamaClient(model=self.llm_model, timeout_seconds=90.0)

    async def extract_from_document(
        self,
        filename: str,
        content_bytes: bytes,
        selected_modes: List[str],
        carrier_code: Optional[str] = None,
        on_progress: Optional[Any] = None,
    ) -> Dict[str, Any]:
        async def _emit(step_idx: int, pct: int, title: str, detail: str) -> None:
            if on_progress is not None:
                await on_progress(step_idx, pct, title, detail)

        modes = normalize_selected_modes(selected_modes)
        await _emit(0, 10, "Reading & Parsing Document", f"Extracting text from '{filename}' ({len(content_bytes):,} bytes)...")
        raw_text = extract_text_from_document(filename, content_bytes)

        await _emit(1, 25, "Chunking Agreement Text", f"Splitting {len(raw_text):,} characters into overlapping RAG chunks...")
        chunks = chunk_document_text(raw_text)

        # Embed chunks using configured embedding model
        await _emit(2, 42, "Generating Embeddings & Indexing", f"Embedding {len(chunks)} chunk(s) using {self.embedding_model}...")
        chunk_vectors = await self.embed_client.embed(chunks, model=self.embedding_model)

        # Persist chunks if carrier_code is known (or replace prior chunks for same doc+carrier)
        if chunk_vectors and carrier_code:
            await self.db.execute(
                delete(SLADocumentChunk).where(
                    SLADocumentChunk.carrier_code == carrier_code,
                    SLADocumentChunk.document_name == filename[:255],
                )
            )
            for idx, (chunk_txt, vec) in enumerate(zip(chunks, chunk_vectors)):
                self.db.add(
                    SLADocumentChunk(
                        carrier_code=carrier_code,
                        document_name=filename[:255],
                        selected_modes=modes,
                        chunk_index=idx,
                        chunk_text=chunk_txt,
                        embedding=vec,
                    )
                )
            await self.db.commit()
            await _emit(2, 56, "Generating Embeddings & Indexing", f"Indexed {len(chunks)} vector chunk(s) in PostgreSQL for {carrier_code}.")
        elif chunk_vectors:
            await _emit(2, 56, "Generating Embeddings & Indexing", f"Generated {len(chunks)} embedding vector(s) in memory.")
        else:
            await _emit(2, 56, "Generating Embeddings & Indexing", "Embedding runtime unavailable — continuing with direct text scan.")

        # Retrieval query scoped strictly to selected Transport Modes + Priority + Category
        await _emit(3, 66, "Retrieving Relevant SLA Clauses", f"Selecting top clauses for mode(s): {', '.join(modes)}...")
        retrieval_query = (
            f"SLA delivery deadlines pickup hours grace period delay penalty for transport modes "
            f"{', '.join(modes)}, shipment priorities CRITICAL HIGH MEDIUM LOW, and cargo categories "
            f"Cooling Chamber Cold-Chain Normal Hazardous."
        )
        if chunk_vectors:
            q_vecs = await self.embed_client.embed(retrieval_query, model=self.embedding_model)
            top_indices = _cosine_top_k(q_vecs[0], chunk_vectors, k=min(8, len(chunks))) if q_vecs else list(range(min(8, len(chunks))))
        else:
            top_indices = list(range(min(8, len(chunks))))

        retrieved_context = "\n\n---\n\n".join(
            sanitize_untrusted_text(chunks[i], max_len=900) for i in top_indices
        )

        await _emit(4, 78, "Extracting Structured SLA Rules", f"Analyzing {len(top_indices)} clause excerpt(s) with {self.llm_model}...")

        prompt = (
            f"Extract Service Level Agreement (SLA) rules ONLY for these selected transport modes: {', '.join(modes)}.\n"
            "Ignore any other transport modes not in that list.\n"
            "For each rule found in the document, return JSON with key `rules` containing a list of objects with:\n"
            "- `priority`: one of CRITICAL, HIGH, MEDIUM, LOW\n"
            f"- `fleet_type`: must be one of {modes}\n"
            "- `cargo_category`: e.g. 'Cooling Chamber', 'Normal', 'Hazardous', or 'Fragile'\n"
            "- `customer_tier`: e.g. 'Tier 1 Strategic', 'Enterprise', or 'Standard'\n"
            "- `customer_expectations`: concise summary of customer SLA expectation\n"
            "- `pickup_deadline_hours`: number (hours)\n"
            "- `delivery_deadline_hours`: number (hours)\n"
            "- `grace_period_minutes`: integer (minutes)\n"
            "- `delay_penalty_per_hour`: number (penalty per hour in contract currency)\n"
            "- `max_penalty_cap`: number (max penalty cap in contract currency)\n"
            "- `contractual_currency`: 3-letter ISO code detected from document (e.g. 'INR', 'USD', 'EUR', 'GBP'; default 'INR' for India)\n"
            "- `target_compliance_pct`: number (0-100)\n"
            "- `description`: short commitment summary\n\n"
            f"Document excerpts:\n{wrap_untrusted(retrieved_context, max_len=4000)}"
        )

        llm_raw = await self.llm_client.generate(
            prompt=prompt,
            system_prompt="You are a logistics SLA contract parser. Output strict valid JSON only.",
            format_json=True,
        )

        extracted_rules: List[SLARagCandidate] = []
        provider_used = f"{self.embedding_model} + {self.llm_model}"
        prefix = (carrier_code or "SLA").upper().replace(" ", "-")[:10]

        if llm_raw:
            try:
                parsed = json.loads(llm_raw)
                raw_list = parsed.get("rules") if isinstance(parsed, dict) else parsed
                if isinstance(raw_list, list):
                    for item in raw_list:
                        if not isinstance(item, dict):
                            continue
                        mode_norm = normalize_selected_modes([str(item.get("fleet_type") or item.get("modality") or modes[0])])[0]
                        if mode_norm not in modes:
                            continue
                        prio = _normalize_priority(item.get("priority"))
                        cat = _normalize_category(item.get("cargo_category"))
                        code = f"{prefix}-{mode_norm[:3].upper()}-{prio[:3]}-{'CC' if cat == 'Cooling Chamber' else 'NM'}-{uuid.uuid4().hex[:3].upper()}"
                        extracted_rules.append(
                            SLARagCandidate(
                                rule_code=code,
                                name=f"{mode_norm} {cat} ({prio} Priority)",
                                priority=prio,
                                fleet_type=mode_norm,
                                cargo_category=cat,
                                customer_tier=str(item.get("customer_tier") or "Standard")[:64],
                                customer_expectations=str(item.get("customer_expectations") or "")[:300] or None,
                                pickup_deadline_hours=max(0.5, float(item.get("pickup_deadline_hours") or 2.0)),
                                delivery_deadline_hours=max(1.0, float(item.get("delivery_deadline_hours") or 24.0)),
                                grace_period_minutes=max(0, int(item.get("grace_period_minutes") or 30)),
                                delay_penalty_per_hour=max(0.0, float(item.get("delay_penalty_per_hour") or 500.0)),
                                max_penalty_cap=max(0.0, float(item.get("max_penalty_cap") or 10000.0)),
                                contractual_currency=str(item.get("contractual_currency") or ("USD" if "$" in raw_text and "₹" not in raw_text and "INR" not in raw_text.upper() else "INR")).strip().upper()[:8],
                                target_compliance_pct=min(100.0, max(0.0, float(item.get("target_compliance_pct") or 98.0))),
                                description=str(item.get("description") or f"RAG-extracted from {filename}")[:400],
                            )
                        )
            except Exception as exc:
                logger.warning("Failed parsing gemma2:2b SLA JSON: %s", exc)

        table_rules = _extract_structured_table_rules(raw_text, modes, carrier_code, filename)

        if table_rules:
            # Merge: deterministic table rules provide exact multi-row fidelity; LLM supplements any extra rules
            by_key: Dict[Tuple[str, str, str], SLARagCandidate] = {
                (r.fleet_type, r.cargo_category, r.priority): r for r in table_rules
            }
            for r in extracted_rules:
                k = (r.fleet_type, r.cargo_category, r.priority)
                if k not in by_key:
                    by_key[k] = r
            extracted_rules = list(by_key.values())
            if not llm_raw:
                provider_used = f"{self.embedding_model} + structured_table_rag"
        elif not extracted_rules:
            provider_used = f"{self.embedding_model} + heuristic_fallback"
            extracted_rules = _heuristic_sla_fallback(raw_text, modes, carrier_code)

        await _emit(5, 92, "Validating & Archiving Document", f"Validated {len(extracted_rules)} SLA rule(s); preparing final review table...")

        return {
            "document_name": filename,
            "selected_modes": modes,
            "chunks_indexed": len(chunks),
            "embedding_model": self.embedding_model,
            "llm_model": self.llm_model,
            "provider": provider_used,
            "rules": extracted_rules,
        }

    async def ask_sla_question(
        self,
        question: str,
        carrier_code: Optional[str] = None,
        selected_modes: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """Answer questions over indexed SLA document chunks using qwen3-embedding:0.6b + gemma2:2b."""
        stmt = select(SLADocumentChunk)
        if carrier_code:
            stmt = stmt.where(SLADocumentChunk.carrier_code == carrier_code)
        rows = list((await self.db.execute(stmt.order_by(SLADocumentChunk.chunk_index.asc()))).scalars().all())
        if not rows:
            return {
                "answer": "No SLA agreement chunks have been indexed yet for this scope.",
                "sources": [],
                "embedding_model": self.embedding_model,
                "llm_model": self.llm_model,
            }

        q_vecs = await self.embed_client.embed(question, model=self.embedding_model)
        chunk_vecs = [r.embedding for r in rows]
        top_idx = _cosine_top_k(q_vecs[0], chunk_vecs, k=5) if q_vecs else list(range(min(5, len(rows))))
        context = "\n\n---\n\n".join(rows[i].chunk_text for i in top_idx)
        sources = sorted({rows[i].document_name for i in top_idx})

        mode_hint = f" Focus on transport modes: {', '.join(normalize_selected_modes(selected_modes))}." if selected_modes else ""
        prompt = (
            f"Answer the user's SLA question concisely using ONLY the retrieved contract excerpts.{mode_hint}\n"
            f"Question: {sanitize_untrusted_text(question, max_len=500)}\n\n"
            f"Excerpts:\n{wrap_untrusted(context, max_len=4000)}"
        )
        ans = await self.llm_client.generate(prompt=prompt, format_json=False)
        if not ans:
            ans = f"Top matching SLA excerpts ({', '.join(sources)}):\n\n{context[:800]}"

        return {
            "answer": ans,
            "sources": sources,
            "embedding_model": self.embedding_model,
            "llm_model": self.llm_model,
        }
