#!/usr/bin/env python3
"""Installs the APK on a running emulator and tries it like a person would:
opens it, plays, opens every display page and the settings, then lets the app
check its own microphone, camera and clip recording (answering Android's
permission questions on the way). Saves screenshots, the app's log and a report.

usage: emulator.py chorday.apk out-dir"""
import json
import os
import re
import subprocess
import sys
import time

APK, OUT = sys.argv[1], sys.argv[2]
PKG = 'io.github.alonmeller.chorday'
os.makedirs(OUT, exist_ok=True)


def adb(*args, check=False, binary=False, timeout=120):
    r = subprocess.run(['adb', *args], capture_output=True, timeout=timeout)
    if check and r.returncode != 0:
        raise SystemExit('adb %s failed: %s' % (' '.join(args), r.stderr.decode(errors='replace')))
    return r.stdout if binary else r.stdout.decode(errors='replace')


def shot(name):
    png = adb('exec-out', 'screencap', '-p', binary=True)
    with open(os.path.join(OUT, name + '.png'), 'wb') as f:
        f.write(png)


def log():
    return adb('logcat', '-d', '-v', 'brief', '-s', 'chorday:*')


def wait_for(pattern, seconds, each=None):
    end = time.time() + seconds
    while time.time() < end:
        m = re.findall(pattern, log())
        if m:
            return m[-1]
        if each:
            each()
        time.sleep(1)
    return None


def tap_button(labels):
    """Taps the on-screen button labelled exactly with one of `labels` (first label wins)."""
    adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml')
    xml = adb('shell', 'cat', '/sdcard/ui.xml')
    found = {}
    for node in re.findall(r'<node [^>]*>', xml):
        text = re.search(r' text="([^"]*)"', node)
        bounds = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node)
        if text and bounds:
            found[text.group(1).strip().lower()] = tuple(map(int, bounds.groups()))
    for label in labels:
        if label.lower() in found:
            x1, y1, x2, y2 = found[label.lower()]
            adb('shell', 'input', 'tap', str((x1 + x2) // 2), str((y1 + y2) // 2))
            return label
    return None


report = {}
print(adb('install', '-r', APK, check=True))
# no "viewing full screen" explainer over the first launch
adb('shell', 'settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed')
adb('logcat', '-c')
adb('shell', 'am', 'start', '-W', '-n', PKG + '/.MainActivity')

layout_json = wait_for(r'chorday-layout (\{.*\})', 60)
time.sleep(2)
shot('01-start')
report['started'] = bool(layout_json)
if not layout_json:
    open(os.path.join(OUT, 'logcat.txt'), 'w').write(adb('logcat', '-d'))
    json.dump(report, open(os.path.join(OUT, 'report.json'), 'w'), indent=1)
    raise SystemExit('the app did not report its layout: it probably failed to start')

L = json.loads(layout_json)
density = L['dpr']
pad = L.get('pad', [0, 0])


def px(x, y):
    return str(round(pad[0] + x * density)), str(round(pad[1] + y * density))


def centre(p):
    return p['x'] + p.get('w', 0) / 2, p['y'] + p.get('h', 0) / 2


def tap(p):
    adb('shell', 'input', 'tap', *px(*centre(p)))


def hold(p, ms):
    x, y = px(*centre(p))
    return subprocess.Popen(['adb', 'shell', 'input', 'swipe', x, y, x, y, str(ms)])


def slide(a, b, ms):
    x1, y1 = px(*centre(a))
    x2, y2 = px(*centre(b))
    adb('shell', 'input', 'swipe', x1, y1, x2, y2, str(ms))


keys = {k['degree']: k for k in L['keys']}
# hold the home chord and look at it
h = hold(keys[0], 2500)
time.sleep(1.4)
shot('02-chord')
h.wait()
# a glide from one key to its neighbour, two more chords, a melody key
slide(keys[5], keys[4], 900)
for d in (3, 4):
    hold(keys[d], 500).wait()
hold(L['melody'][2], 400).wait()
time.sleep(0.5)
shot('03-after-playing')
# every display page
for f in L['funcs'] + L['tops']:
    tap(f)
    time.sleep(1.2)
    shot('page-' + f['id'])
    tap(f)
    time.sleep(0.4)
# start the beat and record a short loop over it
tap(L['buttons'][0])
time.sleep(1.5)
tap(L['buttons'][1])
hold(keys[0], 1100).wait()
hold(keys[3], 1100).wait()
time.sleep(1.0)
shot('04-beat-and-loop')
tap(L['buttons'][0])
# settings
tap(L['gear'])
time.sleep(1.5)
shot('05-settings')
adb('shell', 'input', 'swipe', '540', '1800', '540', '700', '400')
time.sleep(1)
shot('06-settings-lower')
adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
time.sleep(1)
shot('07-back-closes-settings')

# second launch: the app tests itself, and Android asks about microphone and camera
adb('shell', 'am', 'force-stop', PKG)
time.sleep(3)
adb('logcat', '-c')
for attempt in range(3):
    report['second_launch'] = adb('shell', 'am', 'start', '-W', '-n', PKG + '/.MainActivity', '--ez', 'selftest', 'true').strip()[-300:]
    if wait_for(r'chorday-layout (\{.*\})', 30):
        break
    adb('shell', 'am', 'force-stop', PKG)
    time.sleep(3)
answered = []


def answer():
    hit = tap_button(['While using the app', 'Only this time', 'Allow'])
    if hit:
        answered.append(hit)


selftest = wait_for(r'chorday-selftest (\{.*\})', 90, each=answer)
shot('08-after-selftest')
report['permission_prompts_answered'] = answered
report['selftest'] = json.loads(selftest) if selftest else None
text = log()
report['js_errors'] = [l for l in text.splitlines() if 'Uncaught' in l or 'js-error' in l][:40]
report['version'] = adb('shell', 'dumpsys', 'package', PKG).split('versionName=')[-1].split()[0]
report['clips_saved'] = adb('shell', 'ls', '/sdcard/Movies/chorday').split()
report['webview'] = re.findall(r'Current WebView package[^\n]*', adb('shell', 'dumpsys', 'webviewupdate'))
open(os.path.join(OUT, 'logcat.txt'), 'w').write(text)
open(os.path.join(OUT, 'crash.txt'), 'w').write(adb('logcat', '-d', '-b', 'crash'))
json.dump(report, open(os.path.join(OUT, 'report.json'), 'w'), indent=1)
print(json.dumps(report, indent=1))
ok = report['selftest'] and not report['js_errors'] and not report['selftest'].get('error')
sys.exit(0 if ok else 1)
