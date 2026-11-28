from fastapi import APIRouter

from app.config import get_settings
from app.memory import memory_backend

router = APIRouter(tags=["ops"])


@router.get("/health")
def health() -> dict:
    settings = get_settings()
    return {
        "status": "ok",
        # App LLM (Guide/Trainer/chat/canonicalize)
        "llm_provider": "gemini",
        "gemini_configured": settings.gemini_configured,
        # Cognis fact extraction still needs Groq when using Cognis
        "groq_configured": settings.groq_configured,
        "memory_backend": memory_backend(),
    }
