import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine


@pytest.fixture
def local_store(tmp_path, monkeypatch):
    from core import local_app
    from core.memory import database, short_term
    monkeypatch.delenv("OVI_PROJECT", raising=False)
    engine = create_async_engine("sqlite+aiosqlite:///" + (tmp_path / "test.db").as_posix())
    monkeypatch.setattr(database, "engine", engine)
    monkeypatch.setattr(database, "AsyncSessionLocal", async_sessionmaker(engine))
    monkeypatch.setattr(short_term, "AsyncSessionLocal", async_sessionmaker(engine))
    monkeypatch.setattr(local_app.settings, "OLLAMA_URL", "http://127.0.0.1:11434")
    return local_app.create_app()
