import pytest
from fastapi.testclient import TestClient

from core.memory import explicit


def test_local_setup_and_restart(local_store):
    with TestClient(local_store) as c:
        assert c.get("/api/profile").json()["revision"] == 0
        for invalid in ("123", "API key", "Name\nrole", "A" * 65):
            assert c.post("/api/profile", json=dict(name=invalid, revision=0)).status_code == 422
        assert c.post("/api/profile", json=dict(name="  मीरा  ", revision=0)).json()["name"] == "मीरा"
        assert c.post("/api/profile", json=dict(name="Ada", revision=0)).status_code == 409
    with TestClient(local_store) as c:
        assert c.get("/api/profile").json()["name"] == "मीरा"


def test_conflict_preserves_memory(local_store, monkeypatch):
    async def embed(text):
        return [1.]
    monkeypatch.setattr(explicit, "embed", embed)
    with TestClient(local_store) as c:
        c.post("/api/memory", json={"text": "My name is Lina"})
        update = dict(name="Ada", revision=0)
        assert c.post("/api/profile", json=update).status_code == 409
        assert c.post("/api/profile", json=dict(**update, confirm_conflict=True)).status_code == 200
        assert c.get("/api/memory").json()["items"][0]["text"] == "My name is Lina"
