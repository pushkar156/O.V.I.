"""Local desktop API. Import no voice, tool, agent or telemetry services."""
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from core.config import settings
from core.llm.ollama_client import ollama_client


class Turn(BaseModel):
    message: str


def create_app():
    url = urlsplit(settings.OLLAMA_URL)
    if url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port:
        raise RuntimeError("Local desktop requires a loopback Ollama server")
    app = FastAPI()
    app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000"],
                       allow_methods=["GET", "POST"], allow_headers=["Content-Type"])

    @app.get("/health")
    async def health():
        return {"model": settings.DEFAULT_MODEL}

    @app.post("/api/chat")
    async def chat(turn: Turn):
        result = await ollama_client.chat([{"role": "user", "content": turn.message}])
        if not result.get("content"):
            raise HTTPException(502, "No local model response")
        return {"response": result["content"]}

    return app
