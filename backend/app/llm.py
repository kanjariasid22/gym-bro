"""App LLM client — Gemini for chat / agents / canonicalize.

Provider split (intentional):
- Gemini (this module): Guide, Trainer, intent router, handoff summaries,
  exercise name canonicalize, and local-memory fact extraction fallback.
- Groq: Cognis *fact extraction only* (see app.memory._cognis_*). Cognis
  embeddings still use GEMINI_API_KEY via the Cognis library.

Do not point CognisConfig.llm_model at Gemini here without an explicit
product decision — extraction stays on Groq for now.
"""

from __future__ import annotations

import json
import re
from typing import Any

import httpx

from app.config import get_settings

# Default under Free-tier-friendly Flash; override with GEMINI_MODEL / GEMINI_FAST_MODEL.
_DEFAULT_GEMINI = "gemini-3.1-flash-lite"


class LLMError(RuntimeError):
    pass


def _default_model() -> str:
    return get_settings().gemini_model or _DEFAULT_GEMINI


def _fast_model() -> str:
    return get_settings().gemini_fast_model or _DEFAULT_GEMINI


def _api_key() -> str:
    settings = get_settings()
    if not settings.gemini_configured:
        raise LLMError("GEMINI_API_KEY is not configured (required for app LLM)")
    return settings.gemini_api_key.strip()


def _parse_json_content(content: str) -> dict[str, Any]:
    content = content.strip()
    # Strip common markdown fences
    if content.startswith("```"):
        content = re.sub(r"^```(?:json)?\s*", "", content)
        content = re.sub(r"\s*```$", "", content)
    try:
        return json.loads(content)
    except json.JSONDecodeError:
        start = content.find("{")
        end = content.rfind("}")
        if start < 0 or end <= start:
            raise LLMError(f"Could not parse JSON from model: {content[:300]}") from None
        try:
            return json.loads(content[start : end + 1])
        except json.JSONDecodeError as exc:
            raise LLMError(f"Could not parse JSON from model: {content[:300]}") from exc


def _to_gemini_contents(
    messages: list[dict[str, str]],
) -> tuple[str | None, list[dict[str, Any]]]:
    """Map OpenAI-style messages → Gemini systemInstruction + contents."""
    system_parts: list[str] = []
    contents: list[dict[str, Any]] = []
    for msg in messages:
        role = msg.get("role", "user")
        text = msg.get("content") or ""
        if role == "system":
            system_parts.append(text)
            continue
        gemini_role = "model" if role == "assistant" else "user"
        # Gemini requires alternating user/model; merge consecutive same-role turns.
        if contents and contents[-1]["role"] == gemini_role:
            contents[-1]["parts"][0]["text"] += "\n" + text
        else:
            contents.append({"role": gemini_role, "parts": [{"text": text}]})
    if not contents:
        contents = [{"role": "user", "parts": [{"text": "(empty)"}]}]
    # First content must be user
    if contents[0]["role"] != "user":
        contents.insert(0, {"role": "user", "parts": [{"text": "(continue)"}]})
    system = "\n\n".join(system_parts) if system_parts else None
    return system, contents


def _generate(
    messages: list[dict[str, str]],
    *,
    model: str,
    temperature: float,
    max_tokens: int,
    json_mode: bool = False,
) -> str:
    system, contents = _to_gemini_contents(messages)
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:generateContent"
    )
    generation_config: dict[str, Any] = {
        "temperature": temperature,
        "maxOutputTokens": max_tokens,
    }
    if json_mode:
        # Native JSON mime type reduces fence/prose wrapping vs free-form text.
        generation_config["responseMimeType"] = "application/json"

    body: dict[str, Any] = {
        "contents": contents,
        "generationConfig": generation_config,
    }
    if system:
        body["systemInstruction"] = {"parts": [{"text": system}]}

    # Brief retries for transient 503 capacity spikes (common on Free Flash models).
    last_err = ""
    for attempt in range(3):
        resp = httpx.post(
            url,
            params={"key": _api_key()},
            headers={"Content-Type": "application/json"},
            json=body,
            timeout=90.0,
        )
        if resp.status_code == 503 and attempt < 2:
            import time

            time.sleep(1.5 * (attempt + 1))
            continue
        if resp.status_code >= 400:
            last_err = f"Gemini error {resp.status_code}: {resp.text[:500]}"
            raise LLMError(last_err)

        data = resp.json()
        try:
            parts = data["candidates"][0]["content"]["parts"]
            texts = [p.get("text", "") for p in parts if isinstance(p, dict)]
            return "".join(texts).strip()
        except (KeyError, IndexError, TypeError) as exc:
            raise LLMError(f"Unexpected Gemini response shape: {str(data)[:400]}") from exc
    raise LLMError(last_err or "Gemini request failed")


def chat(
    messages: list[dict[str, str]],
    *,
    model: str | None = None,
    temperature: float = 0.4,
    max_tokens: int = 1024,
) -> str:
    """Free-form chat completion via Gemini (not Groq)."""
    return _generate(
        messages,
        model=model or _default_model(),
        temperature=temperature,
        max_tokens=max_tokens,
        json_mode=False,
    )


def chat_json(
    messages: list[dict[str, str]],
    *,
    model: str | None = None,
    temperature: float = 0.1,
    max_tokens: int = 1024,
) -> dict[str, Any]:
    """Structured JSON via Gemini.

    max_tokens defaults to 1024 (below typical free Groq OTPM issues we hit before;
    keep plan tool args compact in agent prompts).
    """
    msgs = list(messages)
    guard = (
        "Respond with ONE JSON object only. "
        "Do NOT call tools/functions. Do NOT wrap in markdown. "
        "Keep tool args compact (short exercise lists; avoid huge duplicated text)."
    )
    if msgs and msgs[0].get("role") == "system":
        msgs[0] = {**msgs[0], "content": msgs[0]["content"] + "\n" + guard}
    else:
        msgs.insert(0, {"role": "system", "content": guard})

    content = _generate(
        msgs,
        model=model or _fast_model(),
        temperature=temperature,
        max_tokens=max_tokens,
        json_mode=True,
    )
    return _parse_json_content(content)
