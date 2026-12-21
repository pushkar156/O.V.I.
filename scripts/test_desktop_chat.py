"""Windows only. Run with venv/Scripts/python.exe -B scripts/test_desktop_chat.py."""
import ctypes
import http.client
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import contextmanager

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "apps/web"
HOST = "127.0.0.1"
MODEL = "qwen3.5:4b"


@contextmanager
def desktop_processes():
    # One private Windows job owns only this run's children, including Next workers
    # and the Ollama runner. No scanning or stopping existing processes by port.
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = ctypes.c_void_p
    job = ctypes.c_void_p(kernel.CreateJobObjectW(None, None))
    if not job:
        raise ctypes.WinError(ctypes.get_last_error())
    processes = []

    def start(*args, cwd=ROOT):
        child = subprocess.Popen(args, cwd=cwd, creationflags=subprocess.CREATE_NO_WINDOW)
        if not kernel.AssignProcessToJobObject(job, ctypes.c_void_p(int(child._handle))):
            error = ctypes.get_last_error()
            child.terminate()
            child.wait()
            raise ctypes.WinError(error)
        processes.append(child)
        return child

    try:
        yield start
    finally:
        kernel.TerminateJobObject(job, 1)
        kernel.CloseHandle(job)
        for child in processes:
            child.wait(timeout=10)


def ready(child, port, path):
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        if child.poll() is not None:
            raise RuntimeError(f"{child.args[0]} exited early ({child.returncode})")
        conn = http.client.HTTPConnection(HOST, port, timeout=75)
        try:
            conn.request("GET", path)
            response = conn.getresponse()
            data = response.read()
            if response.status != 200:
                raise RuntimeError(f"{path}: HTTP {response.status}")
            return data
        except ConnectionRefusedError:
            time.sleep(0.25)
        finally:
            conn.close()
    raise TimeoutError(path)


@contextmanager
def chat_server():
    # Mount the real chat route alone. core.main starts audio and device services.
    from fastapi import FastAPI
    from fastapi.middleware.cors import CORSMiddleware
    import uvicorn
    from core.api import chat
    app = FastAPI()
    app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000"],
                       allow_methods=["GET", "POST"], allow_headers=["Content-Type"])
    turns = []

    @app.post("/api/chat")
    async def record(request: chat.ChatRequest):
        result = await chat.chat_endpoint(request)
        turns.append((request.message, result.response))
        print("FastAPI turn:", turns[-1], flush=True)
        return result

    @app.get("/health")
    def health():
        return {"model": MODEL}

    server = uvicorn.Server(uvicorn.Config(app, host=HOST, port=8000))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        for _ in range(100):
            if server.started:
                yield turns
                return
            if not thread.is_alive():
                break
            time.sleep(0.1)
        raise RuntimeError("Chat API did not start")
    finally:
        server.should_exit = True
        thread.join(5)


def run(work):
    # Keep all generated files in a fresh sibling of the installed node_modules.
    for name in ("next.config.mjs", "package.json", "postcss.config.js",
                 "tailwind.config.ts", "tsconfig.json", "next-env.d.ts"):
        shutil.copyfile(WEB / name, work / name)
    shutil.copytree(WEB / "src", work / "src")
    profile = work / "profile"
    profile.mkdir()
    db = work / "chat.db"
    with socket.socket() as sock:
        sock.bind((HOST, 0))
        address = f"{HOST}:{sock.getsockname()[1]}"
    os.environ.update(
        OVI_CHAT_TEST="1", NEXT_PUBLIC_OVI_CHAT_TEST="1", OVI_TEST_PROFILE=str(profile),
        MEMORY_DB_PATH=str(db), DEFAULT_MODEL=MODEL, OLLAMA_NUM_CTX="2048",
        OLLAMA_HOST=address, OLLAMA_URL="http://" + address, OLLAMA_NO_CLOUD="1",
        OLLAMA_NOPRUNE="1", NO_PROXY="*", CI="1", NEXT_TELEMETRY_DISABLED="1",
        NEXT_IGNORE_INCORRECT_LOCKFILE="1", npm_config_offline="true",
        NEXT_DISABLE_SWC_WASM="1")
    subprocess.run(["node", "-e", "require('@next/swc-win32-x64-msvc')"], cwd=work, check=True)
    os.chdir(work)
    sys.path.insert(0, str(ROOT))
    with desktop_processes() as start:
        ollama = start("ollama", "serve", cwd=work)
        models = json.loads(ready(ollama, int(address.split(":")[1]), "/api/tags"))
        if not any(m["name"] == MODEL and not m.get("remote_host") and
                   not m.get("remote_model") for m in models["models"]):
            raise RuntimeError("Local Qwen 3.5 4B unavailable")
        print("Local model:", MODEL, flush=True)
        with chat_server() as turns:
            web = start("node", WEB / "node_modules/next/dist/bin/next",
                        "dev", "-H", HOST, "-p", "3000", cwd=work)
            ready(web, 3000, "/")
            desktop = start(ROOT / "node_modules/electron/dist/electron.exe",
                            ROOT, "--ovi-chat-test", "--user-data-dir=" + str(profile))
            code = desktop.wait(timeout=125)
            marker = profile / "rendered.txt"
            if (code or turns != [("Reply with only the word OK.", "OK")]
                    or not marker.is_file() or marker.read_text() != "OK"):
                raise RuntimeError(f"Desktop chat failed (Electron exit {code})")
            print("PASS: Electron V3 composer -> FastAPI -> Qwen -> rendered OK", flush=True)


if __name__ == "__main__":
    for port in (3000, 8000):
        with socket.socket() as check:
            check.bind((HOST, port))
    with tempfile.TemporaryDirectory(dir=WEB, prefix=".ovi-test-") as directory:
        try:
            run(Path(directory))
        finally:
            os.chdir(ROOT)
