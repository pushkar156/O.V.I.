import sys
from unittest.mock import AsyncMock, Mock, patch

from fastapi.testclient import TestClient

from core.main import app


def test_lifespan_shutdown(monkeypatch):
    # Replace the module before import so model setup and audio capture cannot run.
    listener = Mock(start=AsyncMock())
    monkeypatch.setitem(sys.modules, "core.voice.wake_word", Mock(wake_listener=listener))
    with (
        patch("core.main.init_db") as initialize,
        patch("core.main.close_db") as close,
        patch("core.main.ollama_client.check_health", return_value=True),
    ):
        with TestClient(app) as client:
            assert client.get("/health").status_code == 200
            initialize.assert_awaited_once()
            close.assert_not_awaited()
        listener.start.assert_awaited_once()
        close.assert_awaited_once()
