import json
import math
from pathlib import Path
from subprocess import run, PIPE
from urllib.request import urlopen

import imageio_ffmpeg
import numpy as np

RATE = 44100
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
SOURCE = ("https://raw.githubusercontent.com/Mcamento8/open-game-sfx-index/"
          "34bbe8b525b5ceff3804915ea745532af11f6055/audio/impact-sounds/")
FILES = ("impactWood_light_002.ogg", "impactWood_medium_003.ogg",
         "impactWood_heavy_001.ogg", "impactGlass_light_003.ogg")
OUT = Path("public/audio")
OUT.mkdir(parents=True, exist_ok=True)
library = []
for filename in FILES:
    with urlopen(SOURCE + filename, timeout=20) as response:
        raw = response.read()
    pcm = run([FFMPEG, "-v", "error", "-i", "pipe:0", "-f", "f32le", "-ac", "1",
               "-ar", str(RATE), "pipe:1"], input=raw, stdout=PIPE, check=True).stdout
    buf = np.frombuffer(pcm, dtype="<f4").astype(float)
    start = max(0, np.argmax(np.abs(buf) > np.max(np.abs(buf)) * 0.02) - 40)
    library.append(buf[start : start + RATE // 4])

def fade(data, attack=0.005, release=0.025):
    data = data.copy()
    a = min(len(data), int(attack * RATE))
    b = min(len(data), int(release * RATE))
    if a > 0:
        data[:a] *= np.sin(np.linspace(0, math.pi / 2, a)) ** 2
    if b > 0:
        data[-b:] *= np.cos(np.linspace(0, math.pi / 2, b)) ** 2
    return data

def resonance(note, duration, weight=1):
    t = np.arange(int(RATE * duration)) / RATE
    hz = 293.665 * (2 ** (note / 12))
    body = sum(g * np.sin(2 * np.pi * hz * m * t) * np.exp(-t * rate)
               for g, m, rate in [(1, 1, 5.6), (.20, 2.49, 16), (.085, 3.8, 27)])
    return fade(body * weight, 0.006, min(.09, duration * .28))

def tap(material, note, length, body_mix=.6):
    raw = library[material]
    speed = 2 ** (note / 30)
    t = np.arange(int(length * RATE)) * speed
    transient = np.interp(t, np.arange(len(raw)), raw, right=0)
    transient = fade(transient / max(0.001, np.max(np.abs(transient))), .001, .015)
    if note is None:
        return transient
    return transient * .48 + resonance(note, length, body_mix)

def layer(out, data, offset, gain=1):
    start = round(offset * RATE)
    length = min(len(data), len(out) - start)
    out[start:start + length] += data[:length] * gain

def eq(data, high, low=55):
    f = np.fft.rfftfreq(len(data), 1 / RATE)
    response = (1 / (1 + (f / high) ** 8)) * (1 - np.exp(-(f / low) ** 2))
    return np.fft.irfft(np.fft.rfft(data) * response, n=len(data))

def target(data, rms, ceiling=.32):
    win = min(len(data), int(.24 * RATE))
    power = np.concatenate(([0.], np.cumsum(data * data)))
    level = np.sqrt(np.max((power[win:] - power[:-win]) / win))
    return data * min(rms / max(level, 1e-7), ceiling / max(np.max(np.abs(data)), 1e-7))

# Events list (duration, level, timbre, score in semitones, spacing, filter).
# Timbers are the four CC0 contact recordings in FILES, then original wood-like resonance.
events = {
    "click": (.095,.023,0,[0],.00,2400), "hover": (.065,.015,0,[7],.00,2350),
    "open": (.29,.054,0,[-5,2],.07,2450), "close": (.24,.048,0,[2,-5],.06,2200),
    "play": (.64,.118,1,[-12,0,7,12],.095,4100), "deny": (.30,.057,2,[0,-7],.08,1200),
    "join": (.45,.064,1,[-5,2,7],.075,3100), "leave": (.36,.049,0,[7,0,-5],.06,1950),
    "save": (.44,.072,1,[-12,4,9],.083,3400), "allReady": (.72,.119,1,[0,4,7,14],.115,4050),
    "intro": (.95,.121,2,[-12,-5,0,7,12],.13,3600), "deal": (.43,.061,0,[0,2,4],.07,2650),
    "yourTurn": (.59,.109,1,[2,7,12],.105,3650), "turn": (.22,.039,0,[4],.0,2350),
    "reactYes": (.28,.053,3,[4,9],.055,3200), "reactNo": (.26,.054,1,[2,-5],.050,1750),
    "reactMaybe": (.31,.049,0,[2,4,2],.06,2300), "guess": (.55,.072,2,[-12,-5,2],.105,2550),
    "voteYes": (.25,.055,3,[2,7],.049,3400), "voteNo": (.23,.052,1,[4,-5],.049,1875),
    "correct": (.72,.127,1,[0,4,7,12,16],.08,4200), "wrong": (.39,.071,2,[2,-5,-12],.085,1350),
    "out": (.43,.071,2,[-5,-12,-17],.09,1300), "reveal": (.60,.068,3,[0,7,14],.105,3550),
    "roundEnd": (.72,.075,1,[-12,-5,4,0],.12,3100),
    "drumroll": (.80,.058,0,[-12,-10,-12,-10,-12,-10,-5],.081,2250),
    "tick": (.08,.019,0,[4],.0,2150), "thud": (.25,.065,2,[-12],.0,1750),
    "win": (1.53,.138,1,[-12,0,4,7,12,16,19,24],.115,4300),
}

def cue(length, level, timbre, notes, spacing, cutoff):
    out = np.zeros(round(length * RATE))
    for i, note in enumerate(notes):
        kind = (3 if note >= 12 and timbre != 2 else timbre)
        layer(out, tap(kind, note, min(.38, length - i * spacing - .015), .70),
              i * spacing, .72 + .28 * (i + 1) / len(notes))
    if notes == events["win"][3]:
        for note in (0, 4, 7, 12):
            layer(out, resonance(note, .70, .32), .81)
    return target(fade(eq(out, cutoff), .003, .038), level)

def bed(chords, motif, level):
    length = 16
    out = np.zeros(RATE * length)
    for i, chord in enumerate(chords):
        t = np.arange(RATE * 4) / RATE
        envelope = np.sin(math.pi * t / 4) ** 1.45
        for n in chord:
            f = 293.665 * 2 ** (n / 12)
            tone = (np.sin(2 * np.pi * f * t) + .1 * np.sin(4 * np.pi * f * t))
            layer(out, tone * envelope, i * 4, .125)
    for i, (offset, note) in enumerate(motif):
        layer(out, tap(0, note, .46, .40), offset, .095 if i % 2 == 0 else .06)
    return target(fade(eq(out, 810, 38), .11, .15), level, .046)

beds = {
    "menu": ([[-24,-17,-12],[-20,-15,-12],[-22,-15,-10],[-24,-17,-8]], [(1, 2),(3.7,7),(7.1,9),(11.4,7),(14.8,4)], .023),
    "lobby": ([[-24,-17,-12],[-15,-8,-3],[-20,-15,-12],[-22,-15,-10]], [(2,4),(5.3,7),(8.2,2),(12.8,4)], .018),
    "round": ([[-24,-17,-12],[-24,-17,-15],[-22,-17,-12],[-24,-17,-12]], [(4.8,-5),(12,0)], .012),
    "results": ([[-20,-15,-12],[-22,-15,-10],[-24,-17,-12],[-24,-17,-8]], [(1.25,4),(3.3,7),(7.5,9),(11.6,12),(14,7)], .026),
}

def export(filename, clips, bitrate):
    index, data, position = {}, [], 0
    guard = np.zeros(round(RATE * .12))
    for key, clip in clips.items():
        index[key] = [round(position / RATE, 6), round(len(clip) / RATE, 6)]
        data.extend((clip, guard))
        position += len(clip) + len(guard)
    raw = np.concatenate(data).astype("<f4").tobytes()
    run([FFMPEG, "-y", "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1",
         "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", bitrate, str(OUT / filename)],
        input=raw, check=True)
    return index

effects = export("foley.mp3", {name:cue(*spec) for name,spec in events.items()}, "64k")
music = export("beds.mp3", {name:bed(*spec) for name,spec in beds.items()}, "48k")
Path("src/audio-cues.js").write_text(
    "// Generated by scripts/mix-audio.py. Entries are offset and duration in seconds.\n"
    + "export const effectCues = " + json.dumps(effects, indent=2) + ";\n"
    + "export const bedCues = " + json.dumps(music, indent=2) + ";\n",
    encoding="utf-8",
)
print(sum(file.stat().st_size for file in OUT.glob("*.mp3")), "bytes of MP3")
