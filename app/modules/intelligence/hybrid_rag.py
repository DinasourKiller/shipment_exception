"""Hybrid RAG Service: Authorization-Scoped Metadata Filtering + BM25 + Vector RRF."""

from dataclasses import dataclass, field
from datetime import datetime, timezone
import re
from typing import Any, Dict, List, Optional

import numpy as np
from rank_bm25 import BM25Okapi


KNOWLEDGE_COLLECTIONS = (
    "REGULATORY",
    "CARRIER_AGREEMENT",
    "HISTORICAL_EXCEPTION",
    "OPERATIONAL_PROCEDURE",
    "REGIONAL_REFERENCE",
)

_INJECTION_PATTERN = re.compile(
    r"(?i)(ignore\s+previous\s+instructions|system\s+prompt|you\s+are\s+now|execute\s+tool|override\s+authorization)"
)


@dataclass
class KnowledgeChunkItem:
    chunk_id: str
    document_id: str
    collection: str  # REGULATORY | CARRIER_AGREEMENT | HISTORICAL_EXCEPTION | OPERATIONAL_PROCEDURE | REGIONAL_REFERENCE
    content: str
    source_ref: str
    carrier_code: Optional[str] = None
    country_code: Optional[str] = None
    cargo_category: Optional[str] = None
    review_status: str = "APPROVED"
    effective_date: Optional[datetime] = None
    expiry_date: Optional[datetime] = None
    embedding: Optional[List[float]] = None
    metadata: Dict[str, Any] = field(default_factory=dict)


def sanitize_retrieved_passage(text: str) -> str:
    """Prevent retrieved document content from injecting system instructions."""
    return _INJECTION_PATTERN.sub("[REDACTED_INSTRUCTION]", text or "").strip()


def _tokenize(text: str) -> List[str]:
    return re.findall(r"[a-z0-9]+", (text or "").lower())


def _cosine_sim(a: List[float], b: List[float]) -> float:
    va = np.asarray(a, dtype=float)
    vb = np.asarray(b, dtype=float)
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    if denom == 0.0:
        return 0.0
    return float(np.dot(va, vb) / denom)


class HybridRAGService:
    """Authorization-aware Hybrid RAG combining BM25 lexical search, vector similarity, and RRF."""

    def retrieve(
        self,
        query: str,
        corpus: List[KnowledgeChunkItem],
        *,
        query_embedding: Optional[List[float]] = None,
        collection: Optional[str] = None,
        authorized_carrier_code: Optional[str] = None,
        country_code: Optional[str] = None,
        cargo_category: Optional[str] = None,
        top_k: int = 5,
        rrf_k: int = 60,
        as_of: Optional[datetime] = None,
    ) -> List[Dict[str, Any]]:
        now = as_of or datetime.now(timezone.utc)
        filtered: List[KnowledgeChunkItem] = []

        for item in corpus:
            # 1. Review/Approval gate: never retrieve unapproved AI-extracted rules
            if (item.review_status or "").upper() != "APPROVED":
                continue
            # 2. Collection filter
            if collection and item.collection.upper() != collection.upper():
                continue
            # 3. Carrier authorization isolation
            if authorized_carrier_code and item.carrier_code:
                if item.carrier_code.upper() != authorized_carrier_code.upper():
                    continue
            # 4. Jurisdiction / Country filter (global chunks with country_code=None remain eligible)
            if country_code and item.country_code:
                if item.country_code.upper() != country_code.upper():
                    continue
            # 5. Cargo category filter
            if cargo_category and item.cargo_category:
                if item.cargo_category.upper() != cargo_category.upper():
                    continue
            # 6. Effective date & expiry window
            if item.effective_date and item.effective_date > now:
                continue
            if item.expiry_date and item.expiry_date < now:
                continue
            filtered.append(item)

        if not filtered:
            return []

        # Lexical BM25 ranking
        tokenized_docs = [_tokenize(c.content) for c in filtered]
        bm25 = BM25Okapi(tokenized_docs)
        q_tokens = _tokenize(query)
        bm25_scores = bm25.get_scores(q_tokens) if q_tokens else np.zeros(len(filtered))
        bm25_order = np.argsort(-bm25_scores)
        bm25_ranks = {idx: rank + 1 for rank, idx in enumerate(bm25_order)}

        # Vector similarity ranking (when embeddings exist)
        vec_ranks: Dict[int, int] = {}
        if query_embedding is not None:
            vec_scores = [
                _cosine_sim(query_embedding, c.embedding) if c.embedding else -1.0
                for c in filtered
            ]
            vec_order = np.argsort(-np.asarray(vec_scores))
            vec_ranks = {int(idx): rank + 1 for rank, idx in enumerate(vec_order)}

        # Reciprocal Rank Fusion (RRF)
        scored: List[Dict[str, Any]] = []
        for idx, item in enumerate(filtered):
            rrf_score = 1.0 / (rrf_k + bm25_ranks[idx])
            if idx in vec_ranks:
                rrf_score += 1.0 / (rrf_k + vec_ranks[idx])
            scored.append(
                {
                    "chunk_id": item.chunk_id,
                    "document_id": item.document_id,
                    "collection": item.collection,
                    "source_ref": item.source_ref,
                    "country_code": item.country_code,
                    "carrier_code": item.carrier_code,
                    "content": sanitize_retrieved_passage(item.content),
                    "bm25_score": round(float(bm25_scores[idx]), 4),
                    "rrf_score": round(rrf_score, 6),
                }
            )

        scored.sort(key=lambda x: x["rrf_score"], reverse=True)
        return scored[:top_k]

    @staticmethod
    def evaluate_retrieval(
        retrieved_ids: List[str],
        relevant_ids: List[str],
        k: int = 5,
    ) -> Dict[str, float]:
        """Compute Recall@K, Precision@K, and MRR for RAG benchmarking."""
        top = retrieved_ids[:k]
        rel_set = set(relevant_ids)
        if not rel_set:
            return {"recall_at_k": 0.0, "precision_at_k": 0.0, "mrr": 0.0}
        hits = sum(1 for cid in top if cid in rel_set)
        mrr = 0.0
        for idx, cid in enumerate(top, start=1):
            if cid in rel_set:
                mrr = 1.0 / idx
                break
        return {
            "recall_at_k": round(hits / len(rel_set), 4),
            "precision_at_k": round(hits / max(1, len(top)), 4),
            "mrr": round(mrr, 4),
        }
