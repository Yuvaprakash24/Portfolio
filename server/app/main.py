"""Portfolio voice agent: relays a visitor's voice to the Gemini Live API.

The browser streams 16 kHz PCM mic audio over Socket.IO ("mic_audio"). This server
forwards it to Gemini Live and streams the 24 kHz spoken reply straight back as it is
generated ("bot_audio"), with live captions of both sides ("transcript").

The model answers from data/profile.json, which goes into its system instruction when
each session starts. Audio and transcripts are relayed, never stored or logged.

Run locally:  uvicorn app.main:app --port 8000   (from the server folder)
"""
import asyncio
import base64
import json
import logging
import os
import time
from collections import defaultdict, deque
from pathlib import Path

import socketio
import websockets
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .prompt import GREETING_CUE, build_instruction, load_profile

load_dotenv(Path(__file__).resolve().parent.parent / ".env")


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        return default


API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
MODEL = os.getenv("GEMINI_MODEL", "models/gemini-4-live").strip()
if not MODEL.startswith("models/"):
    MODEL = "models/" + MODEL
VOICE = os.getenv("GEMINI_VOICE", "").strip()
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv(
        "ALLOWED_ORIGINS",
        "https://yuvaprakashsai.web.app,http://localhost:5520,http://127.0.0.1:5520",
    ).split(",")
    if o.strip()
]
MAX_SESSIONS = _int("MAX_SESSIONS", 4)                      # calls at the same time
MAX_SESSION_SECONDS = _int("MAX_SESSION_SECONDS", 300)      # each call ends after this
SESSIONS_PER_IP_PER_HOUR = _int("SESSIONS_PER_IP_PER_HOUR", 12)
MAX_CHUNK_BYTES = 64 * 1024                                 # ~2 s of 16 kHz audio

GEMINI_URL = (
    "wss://generativelanguage.googleapis.com/ws/"
    "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
)
INSTRUCTION = build_instruction(load_profile())

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("voice")

sio = socketio.AsyncServer(
    async_mode="asgi",
    cors_allowed_origins=ALLOWED_ORIGINS,
    max_http_buffer_size=1_000_000,
)
api = FastAPI(title="Portfolio voice agent", docs_url=None, redoc_url=None, openapi_url=None)
api.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_methods=["GET"])
app = socketio.ASGIApp(sio, other_asgi_app=api)


class Session:
    def __init__(self, sid: str):
        self.sid = sid
        self.ws = None
        self.ready = False
        self.tasks: list[asyncio.Task] = []
        self.started = time.monotonic()


sessions: dict[str, Session] = {}
_starts_by_ip: dict[str, deque] = defaultdict(deque)


def _allow_ip(ip: str) -> bool:
    now, q = time.monotonic(), _starts_by_ip[ip]
    while q and now - q[0] > 3600:
        q.popleft()
    if len(q) >= SESSIONS_PER_IP_PER_HOUR:
        return False
    q.append(now)
    return True


def _setup_message() -> dict:
    generation = {"responseModalities": ["AUDIO"]}
    if VOICE:
        generation["speechConfig"] = {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": VOICE}}}
    return {
        "setup": {
            "model": MODEL,
            "generationConfig": generation,
            "systemInstruction": {"parts": [{"text": INSTRUCTION}]},
            "inputAudioTranscription": {},
            "outputAudioTranscription": {},
        }
    }


@api.api_route("/", methods=["GET", "HEAD"])
async def root():
    return {"service": "portfolio-voice-agent"}


@api.api_route("/health", methods=["GET", "HEAD"])  # uptime monitors often send HEAD
async def health():
    return {
        "ok": bool(API_KEY),
        "model": MODEL.removeprefix("models/"),
        "busy": len(sessions) >= MAX_SESSIONS,
        "max_seconds": MAX_SESSION_SECONDS,
    }


async def _fail(sid: str, code: str, message: str):
    await sio.emit("session_error", {"code": code, "message": message}, to=sid)


async def end_session(sid: str, reason: str, notify: bool = True):
    s = sessions.pop(sid, None)
    if not s:
        return
    current = asyncio.current_task()
    for t in s.tasks:
        if t is not current:
            t.cancel()
    if s.ws is not None:
        try:
            await s.ws.close()
        except Exception:
            pass
    log.info("session %s ended: %s after %.0fs", sid, reason, time.monotonic() - s.started)
    if notify:
        await sio.emit("session_ended", {"reason": reason}, to=sid)


async def _pump_from_gemini(s: Session):
    """Forward Gemini's audio, captions and turn events to the browser as they arrive."""
    reason = "upstream_closed"
    try:
        async for raw in s.ws:
            msg = json.loads(raw)
            sc = msg.get("serverContent")
            if sc:
                for part in (sc.get("modelTurn") or {}).get("parts", []):
                    blob = part.get("inlineData") or {}
                    if blob.get("mimeType", "").startswith("audio/pcm") and blob.get("data"):
                        await sio.emit("bot_audio", base64.b64decode(blob["data"]), to=s.sid)
                said = (sc.get("inputTranscription") or {}).get("text")
                if said:
                    await sio.emit("transcript", {"role": "user", "text": said}, to=s.sid)
                spoke = (sc.get("outputTranscription") or {}).get("text")
                if spoke:
                    await sio.emit("transcript", {"role": "agent", "text": spoke}, to=s.sid)
                if sc.get("interrupted"):
                    await sio.emit("interrupted", to=s.sid)
                if sc.get("turnComplete"):
                    await sio.emit("turn_complete", to=s.sid)
            if "goAway" in msg:
                log.info("session %s: Gemini sent goAway", s.sid)
    except websockets.ConnectionClosed as e:
        log.info("session %s: Gemini closed the connection (%s)", s.sid, e.rcvd.code if e.rcvd else "no code")
    except asyncio.CancelledError:
        raise
    except Exception:
        log.exception("session %s: relay failed", s.sid)
        reason = "error"
    if sessions.get(s.sid) is s:
        await end_session(s.sid, reason)


async def _time_limit(s: Session):
    await asyncio.sleep(MAX_SESSION_SECONDS)
    if sessions.get(s.sid) is s:
        await end_session(s.sid, "time_limit")


@sio.event
async def connect(sid, environ, auth=None):
    forwarded = environ.get("HTTP_X_FORWARDED_FOR", "")
    ip = (forwarded.split(",")[0] if forwarded else environ.get("REMOTE_ADDR", "")).strip() or "unknown"
    await sio.save_session(sid, {"ip": ip})


@sio.event
async def disconnect(sid, reason=None):
    await end_session(sid, "disconnected", notify=False)


@sio.on("start_session")
async def start_session(sid, data=None):
    if sid in sessions:
        return
    if not API_KEY:
        return await _fail(sid, "unavailable", "The voice agent isn't set up on this server.")
    if len(sessions) >= MAX_SESSIONS:
        return await _fail(sid, "busy", "Too many people are talking to me right now. Please try again in a minute.")
    ip = (await sio.get_session(sid)).get("ip", "unknown")
    if not _allow_ip(ip):
        return await _fail(sid, "rate_limited", "You've started a lot of calls this hour. Please try again later.")

    s = Session(sid)
    sessions[sid] = s
    try:
        s.ws = await websockets.connect(
            GEMINI_URL,
            additional_headers={"x-goog-api-key": API_KEY},
            max_size=None,
            ping_interval=20,
            open_timeout=15,
        )
        await s.ws.send(json.dumps(_setup_message()))
        reply = json.loads(await asyncio.wait_for(s.ws.recv(), timeout=15))
        if "setupComplete" not in reply:
            raise RuntimeError(f"unexpected setup reply: {list(reply)}")
    except Exception as e:
        log.warning("session %s: Gemini setup failed: %s", sid, e)
        await end_session(sid, "setup_failed", notify=False)
        return await _fail(sid, "upstream", "I couldn't reach the voice model. Please try again.")

    if sessions.get(sid) is not s:  # the visitor left while the session was starting
        return
    s.ready = True
    s.tasks = [asyncio.create_task(_pump_from_gemini(s)), asyncio.create_task(_time_limit(s))]
    log.info("session %s started (%d open)", sid, len(sessions))
    await sio.emit(
        "session_ready",
        {"model": MODEL.removeprefix("models/"), "max_seconds": MAX_SESSION_SECONDS},
        to=sid,
    )
    await s.ws.send(json.dumps({
        "clientContent": {
            "turns": [{"role": "user", "parts": [{"text": GREETING_CUE}]}],
            "turnComplete": True,
        }
    }))


@sio.on("mic_audio")
async def mic_audio(sid, data=None):
    s = sessions.get(sid)
    if not s or not s.ready:
        return
    if not isinstance(data, (bytes, bytearray)) or not data or len(data) > MAX_CHUNK_BYTES or len(data) % 2:
        return
    try:
        await s.ws.send(json.dumps({
            "realtimeInput": {
                "audio": {"data": base64.b64encode(data).decode("ascii"), "mimeType": "audio/pcm;rate=16000"}
            }
        }))
    except websockets.ConnectionClosed:
        await end_session(sid, "upstream_closed")


@sio.on("stop_session")
async def stop_session(sid, data=None):
    await end_session(sid, "stopped", notify=False)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=_int("PORT", 8000))
