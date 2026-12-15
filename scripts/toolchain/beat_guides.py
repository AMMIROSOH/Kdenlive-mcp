#!/usr/bin/env python3
"""Beat guide generator for Kdenlive timelines.

Re-implements the workflow of marttasch/Kdenlive-Beat-Detection without
vendoring its code: detect beats with librosa, then emit

  * a plain text guide list (`HH:MM:SS.mmm <index>`) that Kdenlive imports via
    Guides -> Import Marker from TXT file, and
  * an optional JSON marker list expressed in integer project frames, ready to
    be posted to the MCP `marker_edit` tool without arithmetic in the model.

Requires librosa (pip install --user librosa).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path


def parse_offset(value: str) -> float:
    parts = [float(part) for part in value.split(":")]
    while len(parts) < 3:
        parts.insert(0, 0.0)
    hours, minutes, seconds = parts[-3:]
    return hours * 3600 + minutes * 60 + seconds


def format_timecode(seconds: float) -> str:
    if seconds < 0:
        seconds = 0.0
    whole = int(seconds)
    millis = int(round((seconds - whole) * 1000))
    if millis == 1000:
        whole += 1
        millis = 0
    hours, remainder = divmod(whole, 3600)
    minutes, secs = divmod(remainder, 60)
    return f"{hours:02d}:{minutes:02d}:{secs:02d}.{millis:03d}"


def detect_beats(path: Path, bpm: float | None, tightness: float) -> tuple[float, list[float]]:
    try:
        import librosa  # noqa: PLC0415 - optional dependency, resolved at call time
    except ImportError:
        raise SystemExit(
            "librosa is not installed. Run: python -m pip install --user librosa"
        ) from None

    samples, sample_rate = librosa.load(str(path), mono=True)
    tempo, frames = librosa.beat.beat_track(
        y=samples, sr=sample_rate, bpm=bpm, tightness=tightness, units="time"
    )
    tempo_value = float(tempo[0]) if hasattr(tempo, "__len__") else float(tempo)
    return tempo_value, [float(value) for value in frames]


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Generate Kdenlive beat guides from audio")
    parser.add_argument("--input", required=True, help="audio file (.wav/.mp3/.flac/.m4a)")
    parser.add_argument("--out", help="text guide file (HH:MM:SS.mmm <index>)")
    parser.add_argument("--json", dest="json_path", help="optional marker JSON in project frames")
    parser.add_argument("--fps", type=float, default=25.0, help="project FPS for frame markers")
    parser.add_argument("--bpm", type=float, default=None, help="initial BPM guess")
    parser.add_argument("--tightness", type=float, default=100.0)
    parser.add_argument("--offset", default="0:00:00", help="offset added to every beat")
    args = parser.parse_args(argv)

    source = Path(args.input).expanduser()
    if not source.is_file():
        print(f"Input not found: {source}", file=sys.stderr)
        return 1

    offset = parse_offset(args.offset)
    tempo, beats = detect_beats(source, args.bpm, args.tightness)
    if not beats:
        print("No beats detected.", file=sys.stderr)
        return 1

    out_path = Path(args.out) if args.out else source.with_suffix(".beats.txt")
    lines = [f"{format_timecode(beat + offset)} {index}" for index, beat in enumerate(beats)]
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    print(f"{source.name}: {len(beats)} beats at {tempo:.2f} BPM -> {out_path}")

    if args.json_path:
        fps = args.fps if args.fps > 0 else 25.0
        markers = [
            {
                "frame": int(round((beat + offset) * fps)),
                "label": f"beat {index}",
                "comment": f"{tempo:.2f} BPM",
            }
            for index, beat in enumerate(beats)
        ]
        payload = {
            "source": str(source),
            "bpm": round(tempo, 3),
            "fps": fps,
            "offsetSec": offset,
            "markers": markers,
        }
        Path(args.json_path).write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
        print(f"markers -> {args.json_path} ({len(markers)} frames @ {fps:g} fps)")

    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
