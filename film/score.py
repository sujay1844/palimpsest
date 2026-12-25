"""Plays the film's score from its cue sheet: python3 film/score.py cues.json score.wav"""
import json
import sys
import wave

import numpy as np

RATE, BAR = 48000, 10 / 3
BEAT = BAR / 4
rng = np.random.default_rng(1364)
cues = json.load(open(sys.argv[1]))
starts, notes, length = cues["starts"], cues["notes"], cues["length"]
N = int((length + 1) * RATE)
dry, wet = np.zeros((N, 2)), np.zeros((N, 2))

NAMES = dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)


def hz(name):
    step = NAMES[name[0]] + name.count("#") - name.count("b")
    return 440 * 2 ** ((step + 12 * int(name[-1]) - 57) / 12)


def put(sound, at, level=1.0, pan=0.0, room=0.5):
    """Lays a sound into the mix; `room` is the share sent to the hall."""
    i = int(at * RATE)
    if sound.ndim == 1:
        sound = np.stack([sound * np.cos((pan + 1) * np.pi / 4), sound * np.sin((pan + 1) * np.pi / 4)], 1) * 1.2
    sound = sound[: max(0, N - i)] * level
    dry[i : i + len(sound)] += sound * (1 - room)
    wet[i : i + len(sound)] += sound * room


def clock(seconds):
    return np.arange(int(seconds * RATE)) / RATE


def swell(t, rise, fall):
    end = t[-1]
    return np.clip(t / rise, 0, 1) ** 1.5 * np.clip((end - t) / fall, 0, 1) ** 1.5


def pad(f, seconds, bright=1.0):
    """Many slightly mistuned strings, each harmonic softer than the last."""
    t = clock(seconds)
    sides = []
    for _ in range(2):
        out = np.zeros_like(t)
        for cents in rng.uniform(-7, 7, 4):
            g = f * 2 ** (cents / 1200)
            drift = 0.0012 * np.sin(2 * np.pi * rng.uniform(0.1, 0.3) * t + rng.uniform(0, 6)) / 0.2
            for k in range(1, 9):
                if g * k < 6000:
                    out += np.sin(2 * np.pi * g * k * t + k * drift * g * 0.02 + rng.uniform(0, 6.28)) * np.exp(-k / (1.6 * bright)) / 4
        sides.append(out)
    return np.stack(sides, 1) * swell(t, min(1.1, seconds / 3), min(1.6, seconds / 3))[:, None]


def felt(f, seconds=4.0, hard=0.5):
    """A piano with cloth on its hammers."""
    t = clock(seconds)
    out = sum(np.sin(2 * np.pi * f * k * np.sqrt(1 + 0.0004 * k * k) * t) * np.exp(-t * (0.9 + 0.5 * k) * (f / 330) ** 0.5) * np.exp(-(k - 1) / (0.6 + hard)) for k in range(1, 8))
    knock = rng.standard_normal(len(t)) * np.exp(-t * 180) * 0.03
    return (out + knock) * np.clip(t / 0.006, 0, 1) * np.clip((seconds - t) / 0.3, 0, 1)


def bell(f, seconds=3.5):
    t = clock(seconds)
    return sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t * d) for r, a, d in [(1, 1, 1.3), (2.01, 0.45, 2), (2.99, 0.22, 3.4), (4.17, 0.13, 5)]) * np.clip(t / 0.003, 0, 1)


def bow(f, seconds):
    t = clock(seconds)
    phase = 2 * np.pi * f * t + 0.09 * f / 5 / 50 * np.sin(2 * np.pi * 5.1 * t) * np.clip(t / 0.8, 0, 1)
    return sum(np.sin(k * phase) * np.exp(-(k - 1) / 1.9) for k in range(1, 9)) * swell(t, min(0.5, seconds / 3), min(0.7, seconds / 3))


def drum(depth=52, seconds=1.4):
    t = clock(seconds)
    return np.sin(2 * np.pi * (depth * t + 14 * (1 - np.exp(-t * 22)) / 22 * 3)) * np.exp(-t * 4.2) + rng.standard_normal(len(t)) * np.exp(-t * 70) * 0.06


def noise(seconds, low, high):
    n = int(seconds * RATE)
    f = np.fft.rfftfreq(n, 1 / RATE)
    return np.stack([np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * np.exp(-((f / high) ** 2)) * (1 - np.exp(-((f / low) ** 2))), n) for _ in range(2)], 1)


def air(at, seconds, low, high, level, rise=2.0, fall=2.0):
    sound = noise(seconds, low, high)
    put(sound / np.abs(sound).max() * swell(clock(seconds), rise, fall)[: len(sound), None], at, level, room=0.3)


# One line a bar: bass note, then the chord above it.
SONG = """
D2 -|D2 -|D2 F3 A3 E4|Bb1 F3 A3 D4|G1 Bb3 D4 A4
D2 F3 A3 E4|Bb1 F3 D4 A4|F2 A3 C4 G4|C2 G3 C4 E4|G1 Bb3 D4 F4
Bb1 F3 A3 D4|G1 Bb3 D4 A4|A1 A3 D4 E4|D2 F#3 A3 E4
D2 F#3 A3 D4|G1 G3 B3 D4|A1 A3 C#4 E4
D2 F#3 A3 E4|C#2 E3 A3 E4|B1 F#3 A3 D4|A1 F#3 A3 D4|G1 F#3 B3 D4|F#1 F#3 A3 D4|E1 G3 B3 F#4
B1 F#3 B3 D4|G1 G3 B3 D4|E1 G3 B3 E4
G1 F#3 B3 D4|F#1 A3 D4 E4|E1 G3 B3 F#4
B1 F#3 D4 A4|G1 G3 D4 B4|D2 A3 D4 F#4|A1 A3 D4 E4
G1 G3 B3 D4|A1 A3 C#4 E4|B1 B3 D4 F#4
G1 B3 D4 A4|A1 A3 D4 E4|D2 F#3 A3 E4
""".strip().replace("\n", "|").split("|")
CHORDS = [(b, [c for c in chord if c != "-"]) for b, *chord in (line.split() for line in SONG)]
scene = [next(s for s in reversed(starts) if starts[s] <= k * BAR + 0.01) for k in range(len(CHORDS))]
FORCE = dict(seed=0.6, history=0.8, dive=0.95, growth=0.7, why=0.55, lost=0.55, night=0.5, out=1.05, midwinter=0.9, tennica=0.95, hollyking=1.0, title=0.8)

for k, (bass, chord) in enumerate(CHORDS):
    at, force, last = k * BAR, FORCE[scene[k]], k == len(CHORDS) - 1
    for i, note in enumerate(chord):
        put(pad(hz(note), BAR * 1.35, 0.7 + force * 0.8), at - 0.15 if k else 0, 0.06 * force**1.5, room=0.55)
    t = clock(BAR * 1.3)
    f = hz(bass)
    low = (np.sin(2 * np.pi * f * t) + 0.5 * np.sin(4 * np.pi * f * t) + 0.22 * np.sin(6 * np.pi * f * t)) * swell(t, 0.5 if k > 1 else 1.5, 1.1)
    put(low, at, 0.075 * force**1.5, room=0.15)
    if scene[k] == "history":
        rung = [note[:-1] + str(int(note[-1]) + o) for o in (0, 1) for note in chord]
        for s in range(8):
            put(felt(hz(rung[[0, 2, 1, 3, 2, 4, 3, 5][s] % len(rung)]), 2.2, 0.35), at + s * BEAT / 2, 0.055 + 0.012 * (k - 5), pan=0.5 * np.sin(s * 2.1), room=0.4)
        for beat in (0, 1.5, 2.5) if k > 5 else (0,):
            put(drum(), at + beat * BEAT, 0.16 + 0.03 * (k - 5), room=0.35)
    if scene[k] == "growth":
        rung = [note[:-1] + str(int(note[-1]) + o) for o in (0, 1) for note in chord]
        steps = 8 if k == 14 else 12 if k == 15 else 16
        for s in range(steps):
            put(felt(hz(rung[[0, 1, 2, 4, 3, 5, 4, 2][s % 8] % len(rung)]), 1.8, 0.4), at + s * BAR / steps, 0.075, pan=0.6 * np.sin(s * 1.7), room=0.4)
    if scene[k] in ("why", "night"):
        for s, i in enumerate([0, 2, 1]):
            put(felt(hz(chord[i][:-1] + str(int(chord[i][-1]) + 1)), 3.5, 0.2), at + s * BEAT * 1.5 + 0.02, 0.075, pan=-0.3 + 0.3 * s, room=0.5)
    if scene[k] == "out":
        for s in range(8):
            put(felt(hz(chord[s % 3][:-1] + str(int(chord[s % 3][-1]) + 1)), 2.4, 0.4), at + s * BEAT / 2, 0.05 + 0.01 * (k - 30), pan=0.6 * np.sin(s * 2.4), room=0.5)
    if scene[k] in ("midwinter", "tennica", "hollyking") or k == 37:
        put(drum(46, 2), at, 0.34, room=0.4)
        for note in chord:
            put(felt(hz(note), 3.4, 0.6), at, 0.11, room=0.4)

# The question: four notes that climb and stop short. Only the title lets it come to rest.
def ask(at, tune, voice, level, room=0.55):
    for beat, beats, note in tune:
        put(voice(hz(note), beats * BEAT * (1.05 if voice is bow else 1) + (0 if voice is bow else 3)), at + beat * BEAT, level, pan=-0.1, room=room)

ask(2 * BAR, [(0, 2, "A4"), (2, 2, "D5"), (4, 1.5, "E5"), (5.5, 2.5, "F5"), (8, 3, "D5")], felt, 0.13)
ask(10 * BAR, [(0, 3, "D4"), (3, 1, "F4"), (4, 4, "G4"), (8, 3, "A4"), (11, 1, "B4"), (12, 5, "A4")], bow, 0.05)
ask(17 * BAR, [(0, 2, "A4"), (2, 2, "D5"), (4, 1.5, "E5"), (5.5, 3, "F#5")], felt, 0.13)
ask(21.2 * BAR, [(0, 3, "D4"), (3, 2, "F#4"), (5, 4, "B4")], bow, 0.045)
ask(24 * BAR, [(0, 3, "F#4"), (3, 1, "E4"), (4, 4, "D4"), (8, 4, "B3")], bow, 0.06)
ask(27 * BAR, [(0, 2, "A4"), (2, 2, "D5"), (4, 1.5, "E5"), (5.5, 3, "F#5"), (9, 2.5, "E5")], felt, 0.12)
ask(30 * BAR, [(0, 4, "D4"), (4, 4, "G4"), (8, 3, "A4"), (11, 1, "D5"), (12, 4.5, "E5")], bow, 0.055)
ask(37 * BAR, [(0, 2, "A4"), (2, 2, "D5"), (4, 1.5, "E5"), (5.5, 2.5, "F#5"), (8, 6, "D5")], felt, 0.15)
ask(37 * BAR, [(8, 4.3, "D4"), (8, 4.3, "A4")], bow, 0.035)

# The world's own sounds.
air(starts["seed"] + 4.6, 13, 20, 90, 0.16, 3, 3)
air(starts["dive"], 13.3, 120, 700, 0.09, 6, 2.5)
air(starts["dive"] + 9.5, 14, 300, 2200, 0.03, 3, 3)
air(starts["why"] + 14, 5.6, 90, 800, 0.10, 2.6, 2.4)
air(starts["lost"] + 5.4, 4, 40, 500, 0.10, 0.8, 2.6)
air(starts["out"], 11, 80, 600, 0.10, 6, 3)
put(drum(38, 3), starts["lost"] + 6.05, 0.5, room=0.5)
put(drum(40, 3), starts["seed"] + 5.0, 0.4, room=0.5)
for at in np.arange(starts["night"] + 5.2, starts["out"] + 5, 0.62):
    t = clock(0.34)
    chirp = np.sin(2 * np.pi * 4300 * t) * (np.sin(2 * np.pi * 26 * t) > 0.1) * np.hanning(len(t))
    put(chirp, at + rng.uniform(-0.05, 0.05), 0.007 * min(1, (at - starts["night"] - 5) / 3) * min(1, (starts["out"] + 5.2 - at) / 3), pan=rng.uniform(-0.8, 0.8), room=0.4)
for note in notes:
    t = clock(0.09)
    if note["kind"] == "key":
        put(rng.standard_normal(len(t)) * np.exp(-t * rng.uniform(130, 190)) * 0.6 + np.sin(2 * np.pi * rng.uniform(190, 240) * t) * np.exp(-t * 70), note["at"], 0.09, pan=rng.uniform(-0.2, 0.2), room=0.15)
    if note["kind"] == "click":
        put(np.sin(2 * np.pi * 1900 * t) * np.exp(-t * 260) + 0.5 * np.sin(2 * np.pi * 320 * t) * np.exp(-t * 90), note["at"], 0.16, room=0.25)
    if note["kind"] == "news":
        # Each headline rings a note of the chord it falls in.
        chord = CHORDS[int(note["at"] / BAR)][1]
        pick = chord[sum(map(ord, note["what"])) % len(chord)]
        dark = any(w in note["what"] for w in ("lague", "mountain", "sun"))
        put(bell(hz(pick[:-1] + str(int(pick[-1]) + (0 if dark else 2)))), note["at"], 0.09 if dark else 0.05, pan=rng.uniform(-0.6, 0.6), room=0.65)

# A stone hall.
t = clock(3.8)
hall = rng.standard_normal((len(t), 2)) * np.exp(-t * 1.75)[:, None]
size = 1 << int(np.ceil(np.log2(N + len(t))))
f = np.fft.rfftfreq(size, 1 / RATE)
tone = np.exp(-((f / 5200) ** 1.2)) * (1 - np.exp(-((f / 160) ** 2)))
wet = np.fft.irfft(np.fft.rfft(wet, size, axis=0) * np.fft.rfft(hall, size, axis=0) * tone[:, None], size, axis=0)[:N]
wet *= 0.02
mix = dry + wet
t = np.arange(N) / RATE
mix *= (np.clip((length - 0.05 - t) / 1.6, 0, 1) ** 1.3)[:, None]
mix = np.tanh(mix / np.quantile(np.abs(mix), 0.9998) * 0.9) * 0.89
with wave.open(sys.argv[2], "wb") as out:
    out.setnchannels(2); out.setsampwidth(2); out.setframerate(RATE)
    out.writeframes((mix[: int(length * RATE)] * 32767).astype("<i2").tobytes())
