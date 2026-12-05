# chorday

A pocket chord instrument for Android.

Seven round keys hold the seven chords of the key you choose, so whatever you press sounds right together. A thumb stick bends the chord you are holding into a 7th, a 9th, a sus chord or its major/minor twin while it rings. A row of melody keys only offers notes that fit the chord of the moment.

## What it does

- **Seven chords** from any key, in nine scales (major, minor and the modes).
- **Thumb stick**: up swaps major and minor, right adds a 7th, down makes it sus4, left adds a 9th; the diagonals combine them.
- **Glide**: slide a finger from one key to the next and the notes glide into each other.
- **Melody keys**: eight keys under the display that follow the chord being played.
- **Play as**: block chord, strum, three arpeggios, broken chord, pulse, bass + chord.
- **Drums**: a 16-step drum machine with five voices, three kits and eight starting beats.
- **Looper**: record chords and melody against the beat, add layers, undo, clear.
- **Hum**: hum a tune and get chords for it, ready to loop.
- **Ear** (play along): finds the key of music playing in the room.
- **Air**: a hand over the front camera opens and closes the tone.
- **Rec**: films an upright clip of what you play, with or without your face.
- **Computer**: sends notes over Wi-Fi to Ableton Live, Logic Pro or FL Studio (network MIDI) and follows their tempo from MIDI clock. The steps are in the app under the settings button.

Eight sounds, three body colours, Hebrew and English.

## Install

Open the latest entry under [Releases](../../releases) on the phone, download `chorday.apk` and open it. Android asks once to allow installing from the browser. Needs Android 10 or newer.

## How it is built

The instrument is a web app (`app/src/main/assets/www`) drawn on one canvas, with sound from the Web Audio API. A small Android shell (`app/src/main/java`) shows it in a WebView and adds what a page cannot do alone: MIDI over Wi-Fi, saving clips to the gallery, haptics and permissions. There are no third-party libraries.

Every push to `main` builds and signs the APK with GitHub Actions and publishes it as a release. The same run installs the APK on an Android emulator, plays it, opens every page and lets the app check its own microphone, camera and clip recording; the screenshots and report of the latest run are kept on the `ci` branch. Builds are signed with the debug key in `app/debug.keystore`; it is in the repository on purpose (it is not a secret), so that every build carries the same signature and a new version installs over the old one.

```
node tools/tests/theory.test.mjs   # chords, voicings, melody notes
node tools/tests/dsp.test.mjs      # pitch, key finding, tune -> chords
sh tools/tests/rtpmidi/run.sh      # network MIDI against a pretend computer
./gradlew assembleRelease          # needs the Android SDK
```

## Not in here

Ableton Link is not included; tempo sync uses MIDI clock.

## Credits

Fonts: Bricolage Grotesque, Tiny5, Jersey 15 and Rubik, all under the SIL Open Font License (see `licenses/`).
