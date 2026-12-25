# Composes the two call sounds. Both are original and loop without a click: echoes that pass the end continue at the start.
# Usage: python3 -I scripts/art/sounds.py   (writes into the call-service module, where react-native-incall-manager finds them by name)
import math, pathlib, struct, wave
OUT = pathlib.Path(__file__).resolve().parents[2] / 'apps/mobile/modules/call-service/android/src/main/res/raw'
def hz(name):
    n = {'C': 0, 'C#': 1, 'D': 2, 'D#': 3, 'E': 4, 'F': 5, 'F#': 6, 'G': 7, 'G#': 8, 'A': 9, 'A#': 10, 'B': 11}[name[:-1]]
    return 440 * 2 ** ((n + 12 * int(name[-1]) - 57) / 12)
def note(buf, rate, at, name, loud, parts, attack, length):   # parts: (multiple of the pitch, strength, seconds to fade to a third)
    f, start = hz(name), int(at * rate); total = int(length * rate); rel = int(.03 * rate)
    for i in range(total):
        t = i / rate; edge = min(1, (total - i) / rel); up = .5 - .5 * math.cos(math.pi * min(1, t / attack))
        buf[(start + i) % len(buf)] += loud * up * edge * sum(a * math.exp(-t / d) * math.sin(2 * math.pi * f * m * t) for m, a, d in parts)
def room(buf, rate, amount):   # a few soft echoes
    dry = buf[:]; n = len(buf)
    for ms, g in ((31, .5), (47, .42), (73, .34), (109, .25), (151, .18), (211, .12)):
        k = int(ms * rate / 1000)
        for i in range(n): buf[i] += amount * g * dry[i - k]
def save(name, buf, rate, peak):
    top = max(map(abs, buf)); OUT.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT / name), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(b''.join(struct.pack('<h', round(x / top * peak * 32767)) for x in buf))
    print(name, len(buf) / rate, 's')
# Heard while calling: two soft rising notes, then a pause. Quiet, because the phone is at the ear.
rate = 24000; b = [0.0] * int(3.0 * rate); soft = ((1, 1, .34), (2, .22, .2), (3, .06, .12))
note(b, rate, .02, 'D5', .9, soft, .02, 1.3); note(b, rate, .34, 'A5', .8, soft, .02, 1.4); note(b, rate, .34, 'D5', .3, soft, .02, 1.3)
room(b, rate, .5); save('incallmanager_ringback.wav', b, rate, .42)
# Heard when someone calls: a bright mallet melody over soft chords, twice with a different ending, then a breath.
rate = 44100; step = .165; b = [0.0] * int(32 * step * rate)
mallet = ((1, 1, .38), (2, .35, .22), (3.98, .22, .09), (9.1, .05, .03)); pad = ((1, 1, .9), (2, .3, .6), (3, .1, .4))
for i, n in ((0, 'E5'), (1, 'A5'), (2, 'B5'), (3, 'C#6'), (5, 'B5'), (6, 'E6'), (8, 'C#6'), (10, 'A5'), (12, 'E5'), (13, 'A5'), (14, 'B5'), (15, 'C#6'), (17, 'E6'), (18, 'F#6'), (20, 'E6'), (22, 'A6')):
    note(b, rate, i * step + .005, n, 1, mallet, .003, 1.4)
for i, chord in ((0, ('A4', 'C#5')), (6, ('F#4', 'A4')), (12, ('D5', 'F#4')), (18, ('E5', 'G#4')), (22, ('A4', 'E5'))):
    for n in chord: note(b, rate, i * step + .005, n, .3, pad, .03, 1.6)
room(b, rate, .4); save('incallmanager_ringtone.wav', b, rate, .89)
