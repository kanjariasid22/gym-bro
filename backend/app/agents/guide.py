"""Guide agent node — intake, planning, paste plan, post-handoff."""

from __future__ import annotations

import json
import logging
from typing import Any

from sqlalchemy.orm import Session

from app.agents.tools import TOOL_SPECS, dispatch_tool, tool_get_today_plan
from app.llm import LLMError, chat, chat_json
from app.models import User

logger = logging.getLogger(__name__)

GUIDE_TOOLS = {"get_today_plan", "upsert_program", "start_workout"}

# Keep Guide JSON under model output limits: large upsert_program blobs were
# truncating mid-string and crashing /chat with JSONDecodeError.
_GUIDE_JSON_MAX_TOKENS = 4096


def run_guide(
    db: Session,
    user: User,
    message: str,
    *,
    memory_context: str,
    handoff_summary: str | None = None,
) -> dict[str, Any]:
    plan = tool_get_today_plan(db, user)
    tool_docs = [t for t in TOOL_SPECS if t["name"] in GUIDE_TOOLS]
    handoff_block = (
        f"\nPost-workout handoff summary from Trainer:\n{handoff_summary}\n"
        if handoff_summary
        else ""
    )
    # Cap context size so the model has room to finish a valid JSON object.
    mem = (memory_context or "(none)")[:1500]
    system = (
        "You are GymBro Guide. Help the user plan training. "
        "Before creating a new plan, obtain goals AND a plan end date (ask if missing), "
        "OR accept a pasted/typed existing plan and structure it via upsert_program. "
        "Do not log sets. You may suggest starting a workout via start_workout if they are ready.\n"
        "CRITICAL for upsert_program args (must stay small so JSON is not truncated):\n"
        "- Send a COMPACT template only (at most 7 days, at most 6 exercises per day). "
        "The server expands it into a day-by-day calendar through end_date — "
        "do NOT emit one entry per calendar date.\n"
        "- Include Rest as a day with an empty exercises list when the rotation needs rest.\n"
        "- Always set end_date (YYYY-MM-DD). Omit scheduled_date on template days.\n"
        "- Exercise raw_name short (2–4 words). target_reps short (e.g. '8' or '8-10').\n"
        "- notes fields empty or one short phrase. Put long coaching in reply, not in tool args.\n"
        f"Current program snapshot: {json.dumps(plan)[:1200]}\n"
        f"Memory context:\n{mem}\n"
        f"{handoff_block}"
        f"Available tools: {json.dumps(tool_docs)}\n"
        "Respond with JSON only: "
        '{"tools":[{"name":"...","args":{...}}],"reply":"final user-facing reply"}.'
    )
    try:
        decision = chat_json(
            [
                {"role": "system", "content": system},
                {"role": "user", "content": message},
            ],
            max_tokens=_GUIDE_JSON_MAX_TOKENS,
        )
    except LLMError as exc:
        # Catches truncated JSON, Gemini 429/503, parse failures — not only "plan too big".
        logger.warning("Guide chat_json failed: %s", exc)
        return {
            "reply": (
                "I couldn't finish saving a structured plan just now "
                f"({type(exc).__name__}: {str(exc)[:180]}). "
                "Ask for a shorter 2–3 day template (not one entry per calendar day), "
                "or create/edit it on the Plan page."
            ),
            "tool_results": [],
            "mode": "guide",
        }

    tool_results: list[dict[str, Any]] = []
    for call in decision.get("tools") or []:
        name = str(call.get("name") or "")
        if name not in GUIDE_TOOLS:
            tool_results.append({"name": name, "result": {"ok": False, "error": "not allowed"}})
            continue
        args = call.get("args") or {}
        result = dispatch_tool(db, user, name, args if isinstance(args, dict) else {})
        tool_results.append({"name": name, "result": result})

    reply = str(decision.get("reply") or "").strip()
    if not reply:
        reply = chat(
            [
                {
                    "role": "system",
                    "content": "You are GymBro Guide. Give a short helpful planning reply.",
                },
                {
                    "role": "user",
                    "content": f"User said: {message}\nTool results: {json.dumps(tool_results)}",
                },
            ],
            temperature=0.4,
            max_tokens=600,
        )
    return {"reply": reply, "tool_results": tool_results, "mode": "guide"}
