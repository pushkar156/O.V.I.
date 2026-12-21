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
PORTS = (3000, 8000)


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
def chat_server(local=False, api_port=8000):
    # Mount the real chat route alone. core.main starts audio and device services.
    from fastapi import FastAPI
    from fastapi.middleware.cors import CORSMiddleware
    import uvicorn
    turns = []
    if local:
        from core.local_app import create_app
        app = create_app()
    else:
        from core.api import chat
        app = FastAPI()
        app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000"],
                           allow_methods=["GET", "POST"], allow_headers=["Content-Type"])

        @app.post("/api/chat")
        async def record(request: chat.ChatRequest):
            result = await chat.chat_endpoint(request)
            turns.append((request.message, result.response))
            print("FastAPI turn:", turns[-1], flush=True)
            return result

        @app.get("/health")
        def health():
            return {"model": MODEL}

    server = uvicorn.Server(uvicorn.Config(app, host=HOST, port=api_port))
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
        thread.join(10)
        if thread.is_alive():
            raise RuntimeError("Local API did not shut down")


def select_model(models, name):
    for model in models:
        if (model["name"] == name and not model.get("remote_host")
                and not model.get("remote_model") and "cloud" not in name.lower()):
            return name
    raise RuntimeError(f"Model {name} is unavailable locally. Choose an installed model from ollama list.")


def run(work, *, local=False, model=MODEL, storage=None, probe=False, stage=""):
    # Keep all generated files in a fresh sibling of the installed node_modules.
    for name in ("next.config.mjs", "package.json", "postcss.config.js",
                 "tailwind.config.ts", "tsconfig.json", "next-env.d.ts"):
        shutil.copyfile(WEB / name, work / name)
    shutil.copytree(WEB / "src", work / "src")
    profile = work / "profile"
    profile.mkdir()
    if stage and (not local or not probe or storage is None):
        raise ValueError("Restart checks require an isolated local probe")
    os.environ["OVI_RESTART_STAGE"] = stage
    db = (storage or work) / "chat.db"
    guest = local and os.getenv("OVI_GUEST") == "1"
    if guest and storage is not None:
        raise ValueError("Guest sessions require temporary storage")
    with socket.socket() as sock, socket.socket() as web_socket, socket.socket() as api_socket:
        sock.bind((HOST, 0))
        address = f"{HOST}:{sock.getsockname()[1]}"
        web_port, api_port = PORTS
        if local:
            web_socket.bind((HOST, 0))
            api_socket.bind((HOST, 0))
            web_port = web_socket.getsockname()[1]
            api_port = api_socket.getsockname()[1]
    os.environ.update(
        NEXT_PUBLIC_OVI_GUEST="1" if guest else "0",
        OVI_WEB_PORT=str(web_port), NEXT_PUBLIC_OVI_API_PORT=str(api_port),
        OVI_CHAT_TEST="0" if local else "1", NEXT_PUBLIC_OVI_CHAT_TEST="1",
        OVI_LOCAL="1" if local else "0", NEXT_PUBLIC_OVI_LOCAL="1" if local else "0", OVI_TEST_PROFILE=str(profile),
        MEMORY_DB_PATH=str(db), DEFAULT_MODEL=model, OLLAMA_NUM_CTX="2048",
        OLLAMA_HOST=address, OLLAMA_URL="http://" + address, OLLAMA_NO_CLOUD="1",
        OLLAMA_NOPRUNE="1", NO_PROXY="*", CI="1", NEXT_TELEMETRY_DISABLED="1",
        NEXT_IGNORE_INCORRECT_LOCKFILE="1", npm_config_offline="true",
        NEXT_DISABLE_SWC_WASM="1")
    subprocess.run(["node", "-e", "require('@next/swc-win32-x64-msvc')"], cwd=work, check=True)
    os.chdir(work)
    sys.path.insert(0, str(ROOT))
    with desktop_processes() as start:
        ollama = start("ollama", "serve")
        models = json.loads(ready(ollama, int(address.split(":")[1]), "/api/tags"))
        print("Local model:", select_model(models["models"], model), flush=True)
        with chat_server(local, api_port) as turns:
            web = start("node", WEB / "node_modules/next/dist/bin/next",
                        "dev", "-H", HOST, "-p", str(web_port), cwd=work)
            ready(web, web_port, "/")
            desktop = start(ROOT / "node_modules/electron/dist/electron.exe",
                            ROOT, "--ovi-local" if local else "--ovi-chat-test",
                            *(["--ovi-chat-test"] if probe else []), "--user-data-dir=" + str(profile))
            if local and not probe:
                if desktop.wait():
                    raise RuntimeError("Electron exited unexpectedly")
                return
            code = desktop.wait(timeout=240 if stage else 125)
            failure = profile / "failure.txt"
            if stage and failure.is_file():
                raise RuntimeError(failure.read_text(encoding="utf8"))
            marker = profile / "rendered.txt"
            if (code or (not local and turns != [("Reply with only the word OK.", "OK")])
                    or not marker.is_file() or marker.read_text() != "OK"):
                raise RuntimeError(f"Desktop chat failed (Electron exit {code})")
            print("PASS:", stage or "Electron composer -> FastAPI -> local model -> rendered OK", flush=True)
            if stage == "accessibility":
                report = json.loads((profile / "layout.json").read_text())
                print("Views:", report["count"], "minimum contrast:", report["contrast"],
                      "configurations:", len(report["sizes"]), "maximized:", report["sizes"][-1][1], flush=True)


def launch(**options):
    for port in (() if options.get("local") else PORTS):
        with socket.socket() as check:
            try:
                check.bind((HOST, port))
            except OSError as exc:
                raise OSError(f"Cannot use local port {port}. Existing services were left running.") from exc
    with tempfile.TemporaryDirectory(dir=WEB, prefix=".ovi-test-") as directory:
        try:
            run(Path(directory), **options)
        finally:
            os.chdir(ROOT)


if __name__ == "__main__":
    launch()
