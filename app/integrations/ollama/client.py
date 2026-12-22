"""Ollama Local AI REST Client.

Provides async client connectivity to local Ollama inference server (defaulting to gemma2:2b),
with structured JSON generation and error isolation.
"""

import json
from typing import Any, AsyncIterator, Dict, List, Optional, Union
import httpx

from app.config import get_settings
from app.core.logging import get_logger
from app.core.ssrf import validate_outbound_url

logger = get_logger("control_tower.integrations.ollama")
settings = get_settings()


class OllamaClient:
    """Async client communicating with local Ollama runtime."""

    def __init__(
        self,
        base_url: Optional[str] = None,
        model: Optional[str] = None,
        timeout_seconds: Optional[float] = None,
        transport: Optional[httpx.AsyncBaseTransport] = None,
        provider: Optional[str] = None,
        api_key: Optional[str] = None,
    ) -> None:
        from app.core.ai_config_store import load_runtime_ai_config
        cfg = load_runtime_ai_config()
        self.base_url = validate_outbound_url(base_url or cfg.get("ollama_base_url") or settings.OLLAMA_BASE_URL, allow_private_dev=True).rstrip("/")
        self.model = model or cfg.get("ollama_model") or settings.OLLAMA_MODEL
        self.timeout = timeout_seconds or float(cfg.get("timeout_seconds") or settings.OLLAMA_TIMEOUT_SECONDS)
        self.transport = transport
        self.provider = (provider or cfg.get("provider") or "ollama").lower()
        self.api_key = api_key if api_key is not None else (cfg.get("api_key") or "")
        self.temperature = float(cfg.get("temperature", 0.2))
        self.top_p = float(cfg.get("top_p", 1.0))
        self.reasoning_effort = str(cfg.get("reasoning_effort", "medium")).lower()
        self.max_tokens = int(cfg.get("max_tokens", 2048))

    def _is_openai_compat(self) -> bool:
        return self.provider in {"groq", "openai", "openai_compatible"} or self.base_url.endswith("/v1") or "api.groq.com" in self.base_url

    def _auth_headers(self) -> Dict[str, str]:
        if self.api_key:
            return {"Authorization": f"Bearer {self.api_key}"}
        return {}

    async def check_health(self) -> Dict[str, Any]:
        """Verify connectivity to Ollama or OpenAI-compatible (e.g. Groq) runtime and list models."""
        is_oai = self._is_openai_compat()
        url = f"{self.base_url}/models" if is_oai else f"{self.base_url}/api/tags"
        try:
            async with httpx.AsyncClient(timeout=5.0, transport=self.transport, follow_redirects=False) as client:
                res = await client.get(url, headers=self._auth_headers())
                if res.status_code == 200:
                    body = res.json()
                    if is_oai:
                        models = [m.get("id") for m in body.get("data", []) if m.get("id")]
                    else:
                        models = [m.get("name") for m in body.get("models", []) if m.get("name")]
                    has_model = any(self.model in m for m in models)
                    return {
                        "status": "online",
                        "model_configured": self.model,
                        "model_available": has_model,
                        "installed_models": models,
                    }
                return {"status": "degraded", "http_status": res.status_code, "reason": res.text[:200]}
        except Exception as err:
            logger.debug("AI runtime healthcheck failed: %s", err)
            return {
                "status": "offline",
                "model_configured": self.model,
                "reason": str(err),
            }

    async def generate(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        format_json: bool = True,
    ) -> Optional[str]:
        """Invokes Ollama /api/generate or OpenAI-compatible /chat/completions (e.g. Groq)."""
        is_oai = self._is_openai_compat()
        if is_oai:
            url = f"{self.base_url}/chat/completions"
            messages = []
            if system_prompt:
                messages.append({"role": "system", "content": system_prompt})
            messages.append({"role": "user", "content": prompt})
            payload: Dict[str, Any] = {
                "model": self.model,
                "messages": messages,
                "temperature": self.temperature,
                "top_p": self.top_p,
                "max_completion_tokens": self.max_tokens,
                "stream": False,
            }
            if self.reasoning_effort in {"low", "medium", "high"} and ("gpt-oss" in self.model.lower() or "o1" in self.model.lower() or "o3" in self.model.lower() or "reasoning" in self.model.lower()):
                payload["reasoning_effort"] = self.reasoning_effort
            if format_json:
                payload["response_format"] = {"type": "json_object"}
        else:
            url = f"{self.base_url}/api/generate"
            payload = {
                "model": self.model,
                "prompt": prompt,
                "stream": False,
            }
            if system_prompt:
                payload["system"] = system_prompt
            if format_json:
                payload["format"] = "json"

        try:
            logger.info("Dispatching prompt to %s model '%s'", self.provider, self.model)
            async with httpx.AsyncClient(timeout=self.timeout, transport=self.transport) as client:
                res = await client.post(url, json=payload, headers=self._auth_headers())
                if res.status_code == 200:
                    data = res.json()
                    if is_oai:
                        choices = data.get("choices") or []
                        return (choices[0].get("message", {}).get("content", "") if choices else "").strip()
                    return data.get("response", "").strip()
                else:
                    logger.warning("AI provider returned non-200 status: %s - %s", res.status_code, res.text[:300])
                    return None
        except httpx.ConnectError:
            logger.info("AI server is not reachable at %s. Engaging deterministic fallback.", self.base_url)
            return None
        except httpx.TimeoutException:
            logger.warning("AI inference timed out after %s seconds. Engaging fallback.", self.timeout)
            return None
        except Exception as err:
            logger.warning("Unexpected error during AI generation: %s", err)
            return None

    async def generate_stream(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        format_json: bool = False,
    ) -> AsyncIterator[str]:
        """Streams tokens incrementally from Ollama /api/generate with stream=True."""
        url = f"{self.base_url}/api/generate"
        payload: Dict[str, Any] = {
            "model": self.model,
            "prompt": prompt,
            "stream": True,
        }
        if system_prompt:
            payload["system"] = system_prompt
        if format_json:
            payload["format"] = "json"

        try:
            logger.info("Dispatching streaming prompt to Ollama model '%s'", self.model)
            async with httpx.AsyncClient(timeout=self.timeout, transport=self.transport) as client:
                async with client.stream("POST", url, json=payload) as res:
                    if res.status_code != 200:
                        body = await res.aread()
                        logger.warning("Ollama stream returned non-200 status: %s - %s", res.status_code, body[:500])
                        return
                    async for line in res.aiter_lines():
                        if not line:
                            continue
                        try:
                            chunk = json.loads(line)
                        except ValueError:
                            continue
                        token = chunk.get("response")
                        if token:
                            yield token
                        if chunk.get("done"):
                            break
        except httpx.ConnectError:
            logger.info("Local Ollama server is not running at %s. Engaging deterministic fallback.", self.base_url)
            return
        except httpx.TimeoutException:
            logger.warning("Ollama streaming inference timed out after %s seconds.", self.timeout)
            return
        except Exception as err:
            logger.warning("Unexpected error during Ollama streaming generation: %s", err)
            return

    async def embed(
        self,
        inputs: Union[str, List[str]],
        model: str = "qwen3-embedding:0.6b",
    ) -> Optional[List[List[float]]]:
        """Generate embedding vectors via Ollama /api/embed (defaulting to qwen3-embedding:0.6b)."""
        texts = [inputs] if isinstance(inputs, str) else list(inputs)
        if not texts:
            return []

        url = f"{self.base_url}/api/embed"
        try:
            async with httpx.AsyncClient(timeout=self.timeout, transport=self.transport) as client:
                res = await client.post(url, json={"model": model, "input": texts})
                if res.status_code == 200:
                    data = res.json()
                    embs = data.get("embeddings")
                    if isinstance(embs, list) and len(embs) == len(texts):
                        return [[float(x) for x in vec] for vec in embs]
                # Legacy Ollama fallback (/api/embeddings one-by-one)
                if res.status_code == 404:
                    vectors: List[List[float]] = []
                    for t in texts:
                        r2 = await client.post(
                            f"{self.base_url}/api/embeddings",
                            json={"model": model, "prompt": t},
                        )
                        if r2.status_code != 200:
                            return None
                        vec = r2.json().get("embedding")
                        if not isinstance(vec, list):
                            return None
                        vectors.append([float(x) for x in vec])
                    return vectors
                logger.warning("Ollama embed returned status %s: %s", res.status_code, res.text)
                return None
        except Exception as err:
            logger.warning("Ollama embed failed (%s): %s", model, err)
            return None
