"""Makes the hangboard timer's sounds (app/assets/sounds): plain sine tones, so their origin is
this script and nothing else.   uv run python scripts/make-sounds.py"""
import math
import struct
import wave
from pathlib import Path

RATE = 22050
OUT = Path(__file__).resolve().parent.parent / 'app/assets/sounds'


def tone(name: str, hz: float, seconds: float, volume: float = 0.6):
    n = int(RATE * seconds)
    fade = int(RATE * 0.01)  # 10 ms in and out: no click
    frames = bytearray()
    for i in range(n):
        env = min(1.0, i / fade, (n - i) / fade) * (1 - 0.5 * i / n)
        frames += struct.pack('<h', int(32767 * volume * env * math.sin(2 * math.pi * hz * i / RATE)))
    with wave.open(str(OUT / name), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(bytes(frames))


tone('tick.wav', 880, 0.11, 0.45)  # each second of a countdown
tone('go.wav', 1318.5, 0.45)  # hang (E6)
tone('stop.wav', 659.25, 0.45)  # rest (E5)
