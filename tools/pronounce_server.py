"""Local pronunciation server for the Language Learning extension, built on OpenPronounce.

    python tools/pronounce_server.py                    # phone model only (~1.2 GB, multilingual)
    python tools/pronounce_server.py --with-transcription  # + the ASR model of each language used (~1.2 GB each)

Same API as OpenPronounce's own server.py (POST /pronunciation with file, expected_text, lang; GET /health),
but it never runs the "acoustic distance" step, so the English wav2vec2-large-960h checkpoint is never
downloaded. A German-only learner downloads just the multilingual phone model (and, with
--with-transcription, jonatasgrosman/wav2vec2-large-xlsr-53-german).

Requires: pip install torch --index-url https://download.pytorch.org/whl/cpu ; pip install "openpronounce[app]"
plus ffmpeg (browser recordings are webm/opus) and, for languages other than English, espeak-ng.

This file uses OpenPronounce, which is licensed AGPL-3.0-or-later; so is this file.
"""

import argparse
import os
import shutil
import sys
import tempfile

# Windows consoles default to a legacy code page; print IPA and quotes in UTF-8 instead of failing.
for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

# espeak-ng on Windows installs outside PATH; point OpenPronounce at it before importing it.
if not os.environ.get("OPENPRONOUNCE_ESPEAK") and not shutil.which("espeak-ng"):
    for candidate in (r"C:\Program Files\eSpeak NG\espeak-ng.exe", r"C:\Program Files (x86)\eSpeak NG\espeak-ng.exe"):
        if os.path.exists(candidate):
            os.environ["OPENPRONOUNCE_ESPEAK"] = candidate
            break

import uvicorn  # noqa: E402
from fastapi import FastAPI, File, Form, HTTPException, UploadFile  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from openpronounce import audio, speech  # noqa: E402
from openpronounce.languages import LANGUAGES  # noqa: E402

TRANSCRIPTION = False  # set from --with-transcription
MAX_UPLOAD = 10 * 1024 * 1024

app = FastAPI(title="Language Learning pronunciation server (OpenPronounce)")
# The extension calls from its background worker; CORS also lets local test pages call it. Other websites may not:
# they would otherwise be able to keep this machine busy scoring recordings.
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^(chrome-extension://[a-p]{32}|https?://(localhost|127\.0\.0\.1)(:\d+)?)$",
    allow_methods=["*"],
    allow_headers=["*"],
)


def log_result(expected_text, lang, filename, size, result):
    """Print what was heard, so the learner can check in the console that their voice arrives."""
    quality = result.get("audio_quality") or {}
    scores = result.get("scores") or {}
    lines = [
        "",
        f"── {lang} · “{expected_text}”",
        f"   audio: {filename} {size / 1024:.1f} KB · {quality.get('duration', '?')} s · level {quality.get('level_db')} dB"
        + (f" · issues: {', '.join(quality['issues'])}" if quality.get("issues") else ""),
        f"   score {result.get('score')} · accuracy {scores.get('accuracy')} · fluency {scores.get('fluency')} · prosody {scores.get('prosodic')}"
        + ("" if result.get("reliable", True) else f" · NOT RELIABLE: {'; '.join(result.get('reasons') or [])}"),
    ]
    if result.get("transcribe"):
        lines.append(f"   heard text: {result['transcribe']}")
    for w in (result.get("differences") or {}).get("words", []):
        status = "missing" if w.get("missing") else "WRONG  " if w.get("mispronounced") else "ok     "
        lines.append(f"   {w.get('word', ''):<14} {status} expected /{''.join(w.get('expected') or [])}/  heard /{''.join(w.get('actual') or [])}/")
    print("\n".join(lines), flush=True)


@app.get("/health")
def health():
    return {"status": "ok", "transcription": TRANSCRIPTION, "languages": sorted(LANGUAGES)}


@app.post("/pronunciation")
async def pronunciation(file: UploadFile = File(...), expected_text: str = Form(...), lang: str = Form("en")):
    if lang not in LANGUAGES:
        raise HTTPException(status_code=422, detail=f"unsupported language: {lang}")
    suffix = os.path.splitext(file.filename or "")[1] or ".webm"
    fd, path = tempfile.mkstemp(suffix=suffix)
    try:
        with os.fdopen(fd, "wb") as out:
            data = await file.read(MAX_UPLOAD + 1)  # a spoken line is a few hundred KB
            if len(data) > MAX_UPLOAD:
                raise HTTPException(status_code=413, detail="recording too large")
            out.write(data)
        size = os.path.getsize(path)
        sound = audio.load(path)  # ffmpeg decodes webm/opus and resamples to 16 kHz mono
        # acoustic=False: skip the TTS reference + English embedding model; scores come from the phone model.
        result = speech.compare_audio_with_text(sound, expected_text, lang=lang, acoustic=False, transcription=TRANSCRIPTION)
        try:
            log_result(expected_text, lang, file.filename, size, result)
        except Exception as err:  # logging must never break the analysis
            print(f"(could not log this analysis: {err})", flush=True)
        return result
    except HTTPException:
        raise
    except Exception as err:  # keep the extension's message useful
        raise HTTPException(status_code=500, detail=f"{type(err).__name__}: {err}") from err
    finally:
        try:
            os.remove(path)
        except OSError:
            pass


def main():
    global TRANSCRIPTION
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--with-transcription", action="store_true", help="also load the language's ASR model (shows what was heard)")
    args = parser.parse_args()
    TRANSCRIPTION = args.with_transcription
    print(f"espeak-ng: {os.environ.get('OPENPRONOUNCE_ESPEAK') or shutil.which('espeak-ng') or 'NOT FOUND (needed for German)'}", flush=True)
    print(f"ffmpeg: {shutil.which('ffmpeg') or 'NOT FOUND (needed for browser recordings)'}", flush=True)
    print("Each analysis is printed below with what was heard.", flush=True)
    uvicorn.run(app, host=args.host, port=args.port)


if __name__ == "__main__":
    main()
