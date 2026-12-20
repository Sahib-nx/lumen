#!/usr/bin/env python3
"""
Validates a candidate `hey_luma.onnx` classifier against the exact native
Android pipeline in `react-native-nitro-wakeword@0.2.3` (`OpenWakeWordEngine.kt`).

Usage:
  pip install onnxruntime numpy
  python scripts/validate_hey_luma_model.py assets/wakeword/hey_luma.onnx
  python scripts/validate_hey_luma_model.py assets/wakeword/hey_luma.onnx \
    --positives-dir path/to/positives --negatives-dir path/to/negatives \
    --threshold 0.6 --patience 2 --vad-threshold 0.3
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import wave
from pathlib import Path

import numpy as np
import onnxruntime as ort

ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT / "node_modules" / "react-native-nitro-wakeword" / "models"

SAMPLE_RATE = 16_000
CHUNK_SIZE = 1_280
MEL_CONTEXT = 480
MEL_WINDOW = 76
MEL_BINS = 32
EMBEDDING_DIM = 96
VAD_FRAME = 512
VAD_HISTORY = 12


def load_wav_pcm16(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as wf:
        if wf.getframerate() != SAMPLE_RATE or wf.getnchannels() != 1 or wf.getsampwidth() != 2:
            raise ValueError(
                f"{path.name}: expected 16 kHz mono PCM16, got "
                f"{wf.getframerate()} Hz, {wf.getnchannels()} ch, {wf.getsampwidth() * 8}-bit"
            )
        return np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32)


def append_frames(values: np.ndarray, count: int, buf: np.ndarray) -> None:
    if count <= 0:
        return
    if count >= buf.size:
        buf[:] = values[count - buf.size : count]
        return
    buf[:-count] = buf[count:]
    buf[-count:] = values[:count]


def inspect_classifier(classifier_path: Path) -> tuple[ort.InferenceSession, str, int]:
    if not classifier_path.exists():
        raise FileNotFoundError(f"Model file not found: {classifier_path}")
    size_bytes = classifier_path.stat().st_size
    if size_bytes < 10_000:
        raise ValueError(
            f"Model file looks too small/placeholder ({size_bytes} bytes). Refusing to accept."
        )

    session = ort.InferenceSession(str(classifier_path), providers=["CPUExecutionProvider"])
    inputs = session.get_inputs()
    outputs = session.get_outputs()
    if len(inputs) != 1 or len(outputs) != 1:
        raise ValueError(f"Expected 1 input and 1 output tensor; got {len(inputs)} / {len(outputs)}")

    in_meta = inputs[0]
    out_meta = outputs[0]
    if in_meta.type != "tensor(float)":
        raise ValueError(f"Expected float32 input tensor; got {in_meta.type}")
    if out_meta.type != "tensor(float)":
        raise ValueError(f"Expected float32 output tensor; got {out_meta.type}")

    shape = in_meta.shape
    if len(shape) != 3 or (isinstance(shape[2], int) and shape[2] != EMBEDDING_DIM):
        raise ValueError(f"Expected input shape [1, N, 96]; got {shape}")

    window = shape[1] if isinstance(shape[1], int) and shape[1] > 0 else 16
    # Smoke test with zero tensor matching OpenWakeWordEngine.kt
    probe = np.zeros((1, window, EMBEDDING_DIM), dtype=np.float32)
    out = session.run(None, {in_meta.name: probe})[0]
    flat = np.asarray(out, dtype=np.float32).flatten()
    if flat.size < 1:
        raise ValueError(f"Output tensor returned no scalar score: shape={out.shape}")

    print(
        json.dumps(
            {
                "file": str(classifier_path),
                "sizeBytes": size_bytes,
                "inputName": in_meta.name,
                "inputShape": shape,
                "inputType": in_meta.type,
                "outputName": out_meta.name,
                "outputShape": out_meta.shape,
                "outputType": out_meta.type,
                "resolvedWindow": window,
                "zeroProbeScore": float(flat[0]),
            },
            indent=2,
        )
    )
    return session, in_meta.name, window


def score_audio(
    audio: np.ndarray,
    mel_sess: ort.InferenceSession,
    emb_sess: ort.InferenceSession,
    clf_sess: ort.InferenceSession,
    clf_input_name: str,
    window: int,
    vad_sess: ort.InferenceSession | None,
    vad_threshold: float,
) -> tuple[np.ndarray, list[float]]:
    padded = np.concatenate([np.zeros(SAMPLE_RATE, np.float32), audio, np.zeros(SAMPLE_RATE, np.float32)])
    raw = np.zeros(CHUNK_SIZE + MEL_CONTEXT, np.float32)
    melbuf = np.ones(MEL_WINDOW * MEL_BINS, np.float32)
    feats = np.zeros(window * EMBEDDING_DIM, np.float32)
    h = np.zeros((2, 1, 64), np.float32)
    c = np.zeros((2, 1, 64), np.float32)
    pending: list[float] = []
    vscores = np.zeros(VAD_HISTORY, np.float32)
    vi = melseen = fseen = 0
    scores: list[float] = []
    latencies_ms: list[float] = []

    for i in range(0, len(padded) - (CHUNK_SIZE - 1), CHUNK_SIZE):
        t0 = time.perf_counter()
        chunk = padded[i : i + CHUNK_SIZE]
        if vad_sess is not None:
            pending.extend((chunk / 32768.0).tolist())
            latest = None
            while len(pending) >= VAD_FRAME:
                x = np.array(pending[:VAD_FRAME], np.float32)[None]
                del pending[:VAD_FRAME]
                out, h, c = vad_sess.run(
                    None,
                    {"input": x, "sr": np.array(SAMPLE_RATE, np.int64), "h": h, "c": c},
                )
                latest = float(out[0, 0])
            if latest is not None:
                vscores[vi] = latest
                vi = (vi + 1) % VAD_HISTORY

        raw[:MEL_CONTEXT] = raw[-MEL_CONTEXT:]
        raw[MEL_CONTEXT:] = chunk
        m = mel_sess.run(None, {"input": raw[None]})[0].flatten() / 10.0 + 2.0
        append_frames(m, len(m), melbuf)
        melseen += len(m) // MEL_BINS
        if melseen < MEL_WINDOW:
            continue

        e = emb_sess.run(None, {"input_1": melbuf.reshape(1, MEL_WINDOW, MEL_BINS, 1)})[0].flatten()
        append_frames(e, EMBEDDING_DIM, feats)
        fseen += 1
        if fseen < window:
            continue

        speech = vad_sess is None or float(vscores.max()) >= vad_threshold
        if not speech:
            score = 0.0
        else:
            score = float(
                clf_sess.run(None, {clf_input_name: feats.reshape(1, window, EMBEDDING_DIM)})[0].flatten()[0]
            )
        scores.append(score)
        latencies_ms.append((time.perf_counter() - t0) * 1000.0)

    return np.asarray(scores, dtype=np.float32), latencies_ms


def triggered(scores: np.ndarray, threshold: float, patience: int) -> int:
    count = 0
    consecutive = 0
    cooldown = 0
    for s in scores:
        if cooldown > 0:
            cooldown -= 1
            continue
        if s >= threshold:
            consecutive += 1
            if consecutive >= patience:
                count += 1
                consecutive = 0
                cooldown = 22  # ~1.76 s refractory at 80 ms/chunk
        else:
            consecutive = 0
    return count


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("classifier", type=Path)
    parser.add_argument("--positives-dir", type=Path, default=None)
    parser.add_argument("--negatives-dir", type=Path, default=None)
    parser.add_argument("--threshold", type=float, default=0.6)
    parser.add_argument("--patience", type=int, default=2)
    parser.add_argument("--vad-threshold", type=float, default=0.3)
    args = parser.parse_args()

    clf_sess, clf_input_name, window = inspect_classifier(args.classifier)

    mel_path = MODELS_DIR / "melspectrogram.onnx"
    emb_path = MODELS_DIR / "embedding_model.onnx"
    vad_path = MODELS_DIR / "silero_vad.onnx"
    if not (mel_path.exists() and emb_path.exists()):
        print("Warning: bundled openWakeWord base models not found in node_modules.", file=sys.stderr)
        return 0

    mel_sess = ort.InferenceSession(str(mel_path), providers=["CPUExecutionProvider"])
    emb_sess = ort.InferenceSession(str(emb_path), providers=["CPUExecutionProvider"])
    vad_sess = (
        ort.InferenceSession(str(vad_path), providers=["CPUExecutionProvider"])
        if args.vad_threshold > 0 and vad_path.exists()
        else None
    )

    # Full pipeline smoke test with 2 seconds of silence
    silence_scores, lat = score_audio(
        np.zeros(SAMPLE_RATE * 2, np.float32),
        mel_sess,
        emb_sess,
        clf_sess,
        clf_input_name,
        window,
        vad_sess,
        args.vad_threshold,
    )
    print(
        f"Pipeline smoke test OK: frames={len(silence_scores)}, "
        f"max_silence_score={float(silence_scores.max() if len(silence_scores) else 0):.4f}, "
        f"median_chunk_ms={float(np.median(lat)):.2f}"
    )

    if args.positives_dir and args.positives_dir.exists():
        wavs = sorted(args.positives_dir.rglob("*.wav"))
        hits = 0
        for wav in wavs:
            sc, _ = score_audio(
                load_wav_pcm16(wav), mel_sess, emb_sess, clf_sess, clf_input_name, window, vad_sess, args.vad_threshold
            )
            if triggered(sc, args.threshold, args.patience) > 0:
                hits += 1
        frr = 1.0 - (hits / len(wavs)) if wavs else 0.0
        print(f"Positives: {hits}/{len(wavs)} detected (FRR={frr:.3f}) @ threshold={args.threshold}, patience={args.patience}")

    if args.negatives_dir and args.negatives_dir.exists():
        wavs = sorted(args.negatives_dir.rglob("*.wav"))
        false_accepts = 0
        total_seconds = 0.0
        for wav in wavs:
            audio = load_wav_pcm16(wav)
            total_seconds += len(audio) / SAMPLE_RATE
            sc, _ = score_audio(
                audio, mel_sess, emb_sess, clf_sess, clf_input_name, window, vad_sess, args.vad_threshold
            )
            false_accepts += triggered(sc, args.threshold, args.patience)
        hours = max(total_seconds / 3600.0, 1e-6)
        print(
            f"Negatives: {false_accepts} false accepts across {total_seconds:.1f}s "
            f"(FAR/hr={false_accepts / hours:.2f})"
        )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
