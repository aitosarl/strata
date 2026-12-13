#!/usr/bin/env python3
"""
Arabic Voiceover Audio-Driven Envelope Analyzer (`scripts/analyze-arabic-vo.py`)
===============================================================================
Decodes any Arabic narration audio file (WAV/MP3/M4A/FLAC/OGG) via FFmpeg into
16kHz mono PCM16 (pure Python stdlib — zero pip packages required) and computes
a deterministic per-frame JSON envelope for the Ligne Claire Cinema Engine:

  - `amplitude`    : normalized 0..1 vocal RMS envelope
  - `speechOnset`  : syllable / emphasis transient trigger (refractory-gated)
  - `mouthShape`   : 12fps-quantized Ligne Claire puppet viseme
                     ('closed' | 'small_o' | 'mid_ah' | 'wide_ee')
  - `lanternBoost` : 0..1 warm candle / oil-lantern flicker boost
  - `microPunch`   : 0..1 camera micro-punch impulse on emphatic onsets

Usage:
  python3 scripts/analyze-arabic-vo.py --input audio/arabic_vo.wav --fps 24 --out exports/arabic_vo_envelope.json
"""

import argparse
import json
import math
import os
import struct
import subprocess
import sys
from typing import List, Tuple


def decode_audio_to_pcm16_mono(input_path: str, sample_rate: int = 16000) -> List[float]:
    if not os.path.isfile(input_path):
        raise FileNotFoundError(f"Input audio file not found: {input_path}")

    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        input_path,
        "-ac",
        "1",
        "-ar",
        str(sample_rate),
        "-f",
        "s16le",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if proc.returncode != 0:
        err_msg = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"FFmpeg decode failed ({proc.returncode}): {err_msg}")

    raw = proc.stdout
    num_samples = len(raw) // 2
    if num_samples == 0:
        raise ValueError("Decoded audio stream contains 0 samples.")

    ints = struct.unpack(f"<{num_samples}h", raw[: num_samples * 2])
    inv_scale = 1.0 / 32768.0
    return [s * inv_scale for s in ints]


def compute_frame_features(
    samples: List[float], sample_rate: int, fps: int, target_frames: int
) -> List[Tuple[float, float]]:
    """Returns per-frame (raw_rms, zero_crossing_rate) tuples."""
    samples_per_frame = sample_rate / float(fps)
    natural_frames = max(1, int(math.ceil(len(samples) / samples_per_frame)))
    total_frames = target_frames if target_frames > 0 else natural_frames

    features: List[Tuple[float, float]] = []
    for f in range(total_frames + 1):
        start_idx = int(round(f * samples_per_frame))
        end_idx = int(round((f + 1) * samples_per_frame))
        start_idx = max(0, min(len(samples), start_idx))
        end_idx = max(start_idx, min(len(samples), end_idx))

        window = samples[start_idx:end_idx]
        if not window:
            features.append((0.0, 0.0))
            continue

        sq_sum = 0.0
        zcr_count = 0
        prev = window[0]
        for x in window:
            sq_sum += x * x
            if (x >= 0.0) != (prev >= 0.0):
                zcr_count += 1
            prev = x

        rms = math.sqrt(sq_sum / len(window))
        zcr = zcr_count / float(max(1, len(window) - 1))
        features.append((rms, zcr))

    return features


def quantize_mouth_shape(amp: float, zcr: float, frame12: int) -> str:
    if amp < 0.14:
        return "closed"
    if amp < 0.34:
        return "small_o"
    if amp < 0.62:
        # Higher zero-crossing ratio maps cleanly to brighter Arabic vowels (kasra / ya -> wide_ee)
        if zcr > 0.24:
            return "wide_ee"
        return "mid_ah" if (frame12 % 3 != 0) else "small_o"
    return "wide_ee" if (zcr > 0.18 or frame12 % 2 == 1) else "mid_ah"


def analyze_vo_to_envelope(
    input_path: str,
    fps: int = 24,
    puppet_fps: int = 12,
    source_label: str = "",
    target_frames: int = 0,
) -> dict:
    sample_rate = 16000
    samples = decode_audio_to_pcm16_mono(input_path, sample_rate)
    raw_features = compute_frame_features(samples, sample_rate, fps, target_frames)

    rms_values = [r for r, _ in raw_features]
    sorted_rms = sorted(rms_values)
    # 95th percentile normalization avoids single plosive spikes crushing speech range
    p95_idx = min(len(sorted_rms) - 1, int(len(sorted_rms) * 0.95))
    peak_ref = max(1e-4, sorted_rms[p95_idx])
    noise_floor = peak_ref * 0.06

    # Smooth 3-frame symmetric RMS pass for natural breathing cadence
    norm_amps: List[float] = []
    for i, raw_r in enumerate(rms_values):
        gated = max(0.0, raw_r - noise_floor) / max(1e-4, peak_ref - noise_floor)
        norm_amps.append(min(1.0, gated))

    frames_out = []
    prev_amp = 0.0
    last_onset_frame = -10
    min_onset_gap = max(3, int(round(fps * 0.18)))

    # Quantize mouth shape strictly at puppet_fps (12fps on 2s)
    held_mouth = "closed"
    last_frame12 = -1

    for f, amp in enumerate(norm_amps):
        _, zcr = raw_features[f]
        delta = amp - prev_amp
        speech_onset = (
            delta > 0.20
            and amp > 0.40
            and (f - last_onset_frame) >= min_onset_gap
        )
        if speech_onset:
            last_onset_frame = f

        frame12 = int(math.floor((f * puppet_fps) / float(fps)))
        if frame12 != last_frame12:
            held_mouth = quantize_mouth_shape(amp, zcr, frame12)
            last_frame12 = frame12

        lantern_boost = max(0.0, min(1.0, amp * 0.64 + (0.32 if speech_onset else 0.0)))
        micro_punch = min(1.0, max(0.0, (amp - 0.30) * 1.25)) if speech_onset else 0.0

        frames_out.append(
            {
                "frame": f,
                "amplitude": round(amp, 4),
                "speechOnset": bool(speech_onset),
                "mouthShape": held_mouth,
                "lanternBoost": round(lantern_boost, 4),
                "microPunch": round(micro_punch, 4),
            }
        )
        prev_amp = amp

    label = source_label.strip() or f"Arabic VO ({os.path.basename(input_path)})"
    return {
        "version": 1,
        "sourceLabel": label,
        "fps": fps,
        "puppetFps": puppet_fps,
        "totalFrames": len(frames_out) - 1,
        "frames": frames_out,
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Analyze Arabic VO narration audio into a deterministic 24fps/12fps Ligne Claire JSON envelope."
    )
    parser.add_argument("--input", "-i", required=True, help="Path to Arabic VO audio file (WAV/MP3/M4A/etc.)")
    parser.add_argument("--out", "-o", required=True, help="Output JSON path")
    parser.add_argument("--fps", type=int, default=24, help="Master timeline FPS (default: 24)")
    parser.add_argument("--puppet-fps", type=int, default=12, help="Puppet lip-sync FPS (default: 12)")
    parser.add_argument("--target-frames", type=int, default=0, help="Optional fixed timeline totalFrames (0 = auto)")
    parser.add_argument("--label", type=str, default="", help="Optional sourceLabel override")
    args = parser.parse_args()

    envelope = analyze_vo_to_envelope(
        input_path=args.input,
        fps=max(1, args.fps),
        puppet_fps=max(1, args.puppet_fps),
        source_label=args.label,
        target_frames=max(0, args.target_frames),
    )

    out_dir = os.path.dirname(os.path.abspath(args.out))
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(envelope, fh, ensure_ascii=False, indent=2)

    onsets = sum(1 for item in envelope["frames"] if item["speechOnset"])
    print(
        f"[VO Analyzer] Wrote {len(envelope['frames'])} frames "
        f"({envelope['fps']}fps master / {envelope['puppetFps']}fps puppet, {onsets} speech onsets) -> {args.out}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
