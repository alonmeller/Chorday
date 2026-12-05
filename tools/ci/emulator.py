#!/usr/bin/env python3
"""Installs the APK on a running emulator, opens it, plays a little and saves
screenshots plus the app's log. usage: emulator.py chorday.apk out-dir"""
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


def wait_for(pattern, seconds):
    end = time.time() + seconds
    while time.time() < end:
        m = re.findall(pattern, log())
        if m:
            return m[-1]
        time.sleep(1)
    return None


print(adb('install', '-r', APK, check=True))
for perm in ('RECORD_AUDIO', 'CAMERA'):
    adb('shell', 'pm', 'grant', PKG, 'android.permission.' + perm)
# no "viewing full screen" explainer over the first launch
adb('shell', 'settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed')
adb('logcat', '-c')
adb('shell', 'am', 'start', '-W', '-n', PKG + '/.MainActivity', '--ez', 'selftest', 'true')

layout_json = wait_for(r'chorday-layout (\{.*\})', 60)
time.sleep(2)
shot('01-start')
report = {'layout': bool(layout_json)}
if not layout_json:
    open(os.path.join(OUT, 'logcat.txt'), 'w').write(adb('logcat', '-d'))
    json.dump(report, open(os.path.join(OUT, 'report.json'), 'w'), indent=1)
    raise SystemExit('the app did not report its layout: it probably failed to start')

L = json.loads(layout_json)
density = L['dpr']
pad = L.get('pad', [0, 0])


def px(x, y):
    return str(round(pad[0] + x * density)), str(round(pad[1] + y * density))


def tap(p):
    adb('shell', 'input', 'tap', *px(p['x'] + p.get('w', 0) / 2, p['y'] + p.get('h', 0) / 2))


def hold(p, ms):
    x, y = px(p['x'] + p.get('w', 0) / 2, p['y'] + p.get('h', 0) / 2)
    return subprocess.Popen(['adb', 'shell', 'input', 'swipe', x, y, x, y, str(ms)])


keys = {k['degree']: k for k in L['keys']}
# hold the home chord and look at it
h = hold(keys[0], 2500)
time.sleep(1.4)
shot('02-chord')
h.wait()
# two more chords, a melody key
for d in (3, 4):
    hold(keys[d], 500).wait()
hold(L['melody'][2], 400).wait()
time.sleep(0.5)
shot('03-after-playing')
# open each display page
for f in L['funcs'] + L['tops']:
    tap(f)
    time.sleep(1.2)
    shot('page-' + f['id'])
    tap(f)
    time.sleep(0.4)
# drums: start the transport, look, stop
tap({'x': L['buttons'][0]['x'], 'y': L['buttons'][0]['y']})
time.sleep(2.5)
shot('04-transport')
tap({'x': L['buttons'][0]['x'], 'y': L['buttons'][0]['y']})
# settings sheet
tap(L['gear'])
time.sleep(1.5)
shot('05-settings')
adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
time.sleep(1)

selftest = wait_for(r'chorday-selftest (\{.*\})', 30)
report['selftest'] = json.loads(selftest) if selftest else None
text = log()
report['js_errors'] = [l for l in text.splitlines() if 'Uncaught' in l or 'js-error' in l][:40]
report['version'] = adb('shell', 'dumpsys', 'package', PKG).split('versionName=')[-1].split()[0]
report['webview'] = adb('shell', 'dumpsys', 'webviewupdate').strip()[:400]
open(os.path.join(OUT, 'logcat.txt'), 'w').write(text)
open(os.path.join(OUT, 'crash.txt'), 'w').write(adb('logcat', '-d', '-b', 'crash'))
json.dump(report, open(os.path.join(OUT, 'report.json'), 'w'), indent=1)
print(json.dumps(report, indent=1))
