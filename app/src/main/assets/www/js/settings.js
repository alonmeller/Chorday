// settings.js — the settings sheet (ordinary HTML over the instrument), in Hebrew
// or English, including the "Connect to computer" walkthrough with live checks.
import { THEMES } from './ui.js';

const T = {
  he: {
    title: 'הגדרות',
    close: 'סגירה',
    connect: 'חיבור למחשב',
    connectLead: 'chorday שולח את מה שאתה מנגן ל-`Ableton Live`, ל-`Logic Pro` או ל-`FL Studio` דרך ה-Wi-Fi, ועוקב אחרי הטמפו של התוכנה.',
    midiOn: 'שליחת תווים למחשב',
    onlyApp: 'החיבור למחשב פועל באפליקציית האנדרואיד.',
    chkWifi: 'הטלפון מחובר ל-Wi-Fi',
    chkSeen: 'הטלפון מופיע ברשת בשם',
    chkPeer: 'המחשב מחובר',
    chkClock: 'הטמפו מגיע מהמחשב',
    manual: 'אם chorday לא מופיע ברשימה, אפשר להוסיף אותו שם ידנית בלחיצה על `+`, עם הכתובת והפורט האלה:',
    computer: 'המחשב שלי',
    daw: 'התוכנה שלי',
    steps: {
      mac: [
        'במחשב, פתח את `Audio MIDI Setup` (אפשר לחפש אותה ב-Spotlight).',
        'בתפריט `Window` בחר `Show MIDI Studio`, ולחץ פעמיים על הסמל `Network`.',
        'תחת `My Sessions` סמן את `Session 1`. אם הרשימה ריקה, לחץ על `+`.',
        'תחת `Directory` יופיע `chorday`. בחר בו ולחץ `Connect`.',
      ],
      win: [
        'התקן במחשב את `rtpMIDI` (חינמי, מאת Tobias Erichsen): `tobias-erichsen.de`',
        'פתח את `rtpMIDI`. תחת `My Sessions` לחץ על `+` וודא ש-`Enabled` מסומן.',
        'תחת `Directory` יופיע `chorday`. בחר בו ולחץ `Connect`.',
      ],
      'mac-live': [
        'ב-Live פתח `Settings` ואז `Link, Tempo & MIDI`. בשורה `Input: Network (Session 1)` הדלק את `Track`.',
        'לסנכרון טמפו: בשורה `Output: Network (Session 1)` הדלק את `Sync`.',
      ],
      'mac-logic': [
        'ב-Logic אין מה להגדיר: בחר ערוץ של כלי נגינה ונגן.',
        'לסנכרון טמפו: `File` ואז `Project Settings` ואז `Synchronization`, בלשונית `MIDI` בחר ביעד את `Network Session 1` וסמן `Clock`.',
      ],
      'mac-fl': [
        'ב-FL Studio פתח `Options` ואז `MIDI Settings`. ברשימה `Input` בחר את `Network Session 1` ולחץ `Enable`.',
        'לסנכרון טמפו: ברשימה `Output` בחר את אותו חיבור והדלק `Send master sync`.',
      ],
      'win-live': [
        'ב-Live פתח `Options` ואז `Preferences` ואז `Link, Tempo & MIDI`. בשורת ה-`Input` של rtpMIDI (היא נקראת בשם המחשב שלך) הדלק את `Track`.',
        'לסנכרון טמפו: בשורת ה-`Output` של rtpMIDI הדלק את `Sync`.',
      ],
      'win-logic': ['`Logic Pro` קיימת רק ל-Mac. בחר תוכנה אחרת, או עבור ל-Mac ברשימה למעלה.'],
      'win-fl': [
        'ב-FL Studio פתח `Options` ואז `MIDI Settings`. ברשימה `Input` בחר את החיבור של rtpMIDI ולחץ `Enable`.',
        'לסנכרון טמפו: ברשימה `Output` בחר את אותו חיבור והדלק `Send master sync`.',
      ],
    },
    channels: 'האקורדים נשלחים בערוץ 1, המלודיה בערוץ 2 והתופים בערוץ 10.',
    trouble: 'לא רואים את chorday במחשב? ודא שהטלפון והמחשב על אותה רשת Wi-Fi ושהאפליקציה פתוחה על המסך.',
    sound: 'צליל',
    local: 'לנגן גם ברמקול של הטלפון',
    localHint: 'כבה כדי לשמוע רק את הכלים שבמחשב.',
    drumsOut: 'לשלוח למחשב גם את התופים',
    feel: 'תחושה ומראה',
    haptics: 'רטט קל בנגיעה במקשים',
    lefty: 'פריסה לשמאליים',
    colour: 'צבע המכשיר',
    language: 'שפה',
    about: 'על chorday',
    aboutText: 'כלי אקורדים לכיס: שבעה אקורדים מתוך הסולם, סטיק שמשנה אותם תוך כדי נגינה, מקשי מלודיה שתמיד מתאימים, תופים ולופר.',
    privacy: 'המיקרופון והמצלמה מנותחים בטלפון בלבד. שום דבר לא נשלח ולא נשמר, חוץ מקליפים שבחרת לשמור או לשתף.',
    version: 'גרסה',
    stick: 'הסטיק',
    stickText: 'החזק אקורד והטה את הסטיק: למעלה מחליף בין מז׳ור למינור, ימינה מוסיף 7, למטה sus4, שמאלה מוסיף 9. האלכסונים משלבים: למעלה-ימינה האקורד המוחלף עם 7, למטה-ימינה 7sus4, למטה-שמאלה sus2, למעלה-שמאלה האקורד המוחלף עם 9. כשמרפים, האקורד חוזר לעצמו.',
  },
  en: {
    title: 'Settings',
    close: 'Close',
    connect: 'Connect to computer',
    connectLead: 'chorday sends what you play to `Ableton Live`, `Logic Pro` or `FL Studio` over Wi-Fi, and follows their tempo.',
    midiOn: 'Send notes to the computer',
    onlyApp: 'Connecting to a computer works in the Android app.',
    chkWifi: 'Phone is on Wi-Fi',
    chkSeen: 'Phone shows up on the network as',
    chkPeer: 'Computer connected',
    chkClock: 'Tempo is coming from the computer',
    manual: 'If chorday is not in the list, add it there by hand with `+`, using this address and port:',
    computer: 'My computer',
    daw: 'My music app',
    steps: {
      mac: [
        'On the Mac, open `Audio MIDI Setup` (search for it in Spotlight).',
        'In the `Window` menu choose `Show MIDI Studio`, then double-click the `Network` icon.',
        'Under `My Sessions` tick `Session 1`. If the list is empty, press `+`.',
        '`chorday` appears under `Directory`. Select it and press `Connect`.',
      ],
      win: [
        'Install `rtpMIDI` on the PC (free, by Tobias Erichsen): `tobias-erichsen.de`',
        'Open `rtpMIDI`. Under `My Sessions` press `+` and make sure `Enabled` is ticked.',
        '`chorday` appears under `Directory`. Select it and press `Connect`.',
      ],
      'mac-live': [
        'In Live open `Settings`, then `Link, Tempo & MIDI`. On the row `Input: Network (Session 1)` switch on `Track`.',
        'For tempo: on the row `Output: Network (Session 1)` switch on `Sync`.',
      ],
      'mac-logic': [
        'Nothing to set up in Logic: select a software instrument track and play.',
        'For tempo: `File`, `Project Settings`, `Synchronization`, and on the `MIDI` tab choose `Network Session 1` as a destination and tick `Clock`.',
      ],
      'mac-fl': [
        'In FL Studio open `Options`, then `MIDI Settings`. In the `Input` list select `Network Session 1` and press `Enable`.',
        'For tempo: in the `Output` list select the same connection and switch on `Send master sync`.',
      ],
      'win-live': [
        'In Live open `Options`, `Preferences`, then `Link, Tempo & MIDI`. On the rtpMIDI `Input` row (it carries your PC\'s name) switch on `Track`.',
        'For tempo: on the rtpMIDI `Output` row switch on `Sync`.',
      ],
      'win-logic': ['`Logic Pro` is Mac only. Choose another app, or switch to Mac above.'],
      'win-fl': [
        'In FL Studio open `Options`, then `MIDI Settings`. In the `Input` list select the rtpMIDI connection and press `Enable`.',
        'For tempo: in the `Output` list select the same connection and switch on `Send master sync`.',
      ],
    },
    channels: 'Chords go out on channel 1, the melody on channel 2 and drums on channel 10.',
    trouble: 'Can\'t see chorday on the computer? Check that the phone and the computer are on the same Wi-Fi and that the app is open on screen.',
    sound: 'Sound',
    local: 'Play through the phone too',
    localHint: 'Switch off to hear only the instruments on the computer.',
    drumsOut: 'Send the drums to the computer too',
    feel: 'Feel and look',
    haptics: 'A light buzz when you touch a key',
    lefty: 'Left-handed layout',
    colour: 'Body colour',
    language: 'Language',
    about: 'About chorday',
    aboutText: 'A pocket chord instrument: seven chords from the key, a stick that changes them while they ring, melody keys that always fit, drums and a looper.',
    privacy: 'The microphone and camera are analysed on the phone only. Nothing is sent or kept, except clips you choose to save or share.',
    version: 'Version',
    stick: 'The stick',
    stickText: 'Hold a chord and tilt the stick: up swaps major and minor, right adds a 7th, down makes it sus4, left adds a 9th. The diagonals combine them: up-right is the swapped chord with a 7th, down-right 7sus4, down-left sus2, up-left the swapped chord with a 9th. Let go and the chord returns to itself.',
  },
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
// `like this` marks names as they appear on the computer screen
const rich = (s) => esc(s).replace(/`([^`]+)`/g, '<b dir="ltr">$1</b>');

export class Settings {
  constructor(app, ui) {
    this.app = app;
    this.ui = ui;
    this.el = document.getElementById('sheet');
    this.os = 'mac';
    this.daw = 'live';
    this.open = false;
    this.el.addEventListener('click', (e) => this.onClick(e));
    app.on(() => { if (this.open) this.refreshStatus(); });
  }

  get lang() {
    const l = this.app.state.lang;
    if (l === 'he' || l === 'en') return l;
    return (navigator.language || 'en').toLowerCase().startsWith('he') ? 'he' : 'en';
  }

  show() {
    this.open = true;
    this.shownAt = performance.now();
    this.render();
    this.el.hidden = false;
  }

  hide() {
    this.open = false;
    this.el.hidden = true;
    this.el.innerHTML = '';
  }

  sw(id, label, on, hint) {
    return `<button type="button" class="row sw" role="switch" aria-checked="${on}" data-act="${id}"><span class="txt">${esc(label)}${hint ? `<small>${esc(hint)}</small>` : ''}</span><span class="knob" aria-hidden="true"></span></button>`;
  }

  seg(group, options, value) {
    return `<div class="seg" role="group">${options.map(([v, l]) => `<button type="button" data-act="${group}" data-v="${v}" aria-pressed="${v === value}">${esc(l)}</button>`).join('')}</div>`;
  }

  checks() {
    const t = T[this.lang];
    const m = this.app.midi;
    const st = m ? m.status : { peers: [] };
    const tick = (ok, text) => `<li class="${ok ? 'ok' : ''}"><span class="mark" aria-hidden="true">${ok ? '✓' : ''}</span><span>${text}</span></li>`;
    const peer = st.peers && st.peers.length ? ` <bdi>(${esc(st.peers.join(', '))})</bdi>` : '';
    const clock = m && m.clockAlive;
    return `<ul class="checks">
      ${tick(!!st.ip, esc(t.chkWifi) + (st.ip ? ` <bdi dir="ltr">${esc(st.ip)}</bdi>` : ''))}
      ${tick(!!st.advertised, `${esc(t.chkSeen)} <b dir="ltr">${esc(st.name || 'chorday')}</b>`)}
      ${tick(!!(st.peers && st.peers.length), esc(t.chkPeer) + peer)}
      ${tick(!!clock, esc(t.chkClock) + (clock ? ` <bdi dir="ltr">${m.clockBpm.toFixed(1)} bpm</bdi>` : ''))}
    </ul>${st.ip && st.port ? `<p class="note">${rich(t.manual)} <b dir="ltr">${esc(st.ip)}</b> <b dir="ltr">${st.port}</b></p>` : ''}`;
  }

  refreshStatus() {
    const box = this.el.querySelector('[data-checks]');
    if (box) box.innerHTML = this.checks();
  }

  render() {
    const app = this.app;
    const s = app.state;
    const lang = this.lang;
    const t = T[lang];
    const theme = THEMES[s.body] || THEMES.sky;
    const dark = s.body === 'night';
    const midi = app.midi;
    const steps = [...t.steps[this.os], ...t.steps[`${this.os}-${this.daw}`]];
    const version = (app.native && app.native.appVersion && app.native.appVersion()) || 'web';
    this.el.style.setProperty('--sheet', dark ? '#1D2231' : '#F4F7FB');
    this.el.style.setProperty('--card', dark ? '#262D40' : '#FFFFFF');
    this.el.style.setProperty('--ink', dark ? '#E8EDF8' : '#17223B');
    this.el.style.setProperty('--soft', dark ? '#8E9AB5' : '#56678A');
    this.el.style.setProperty('--line', dark ? '#343C52' : '#DCE4EF');
    this.el.style.setProperty('--accent', dark ? '#82ABFF' : '#2E61D8');
    this.el.style.setProperty('--body', theme.body);
    const scroll = this.el.querySelector('.panel') ? this.el.querySelector('.panel').scrollTop : 0;
    this.el.innerHTML = `
    <div class="panel" dir="${lang === 'he' ? 'rtl' : 'ltr'}" lang="${lang}" role="dialog" aria-label="${esc(t.title)}">
      <header><h1>${esc(t.title)}</h1><button type="button" class="x" data-act="close" aria-label="${esc(t.close)}">×</button></header>

      <section>
        <h2>${esc(t.connect)}</h2>
        <p>${rich(t.connectLead)}</p>
        ${midi && midi.available
    ? `${this.sw('midiOn', t.midiOn, !!s.midiOn)}
          <div data-checks ${s.midiOn ? '' : 'hidden'}>${this.checks()}</div>`
    : `<p class="note">${esc(t.onlyApp)}</p>`}
        <h3>${esc(t.computer)}</h3>
        ${this.seg('os', [['mac', 'Mac'], ['win', 'Windows']], this.os)}
        <h3>${esc(t.daw)}</h3>
        ${this.seg('daw', [['live', 'Ableton Live'], ['logic', 'Logic Pro'], ['fl', 'FL Studio']], this.daw)}
        <ol class="steps">${steps.map((x) => `<li>${rich(x)}</li>`).join('')}</ol>
        <p class="note">${esc(t.channels)}</p>
        <p class="note">${esc(t.trouble)}</p>
      </section>

      <section>
        <h2>${esc(t.sound)}</h2>
        ${this.sw('localSound', t.local, !!s.localSound, t.localHint)}
        ${this.sw('sendDrums', t.drumsOut, !!s.sendDrums)}
      </section>

      <section>
        <h2>${esc(t.feel)}</h2>
        ${this.sw('haptics', t.haptics, !!s.haptics)}
        ${this.sw('lefty', t.lefty, !!s.lefty)}
        <h3>${esc(t.colour)}</h3>
        ${this.seg('body', Object.entries(THEMES).map(([id, th]) => [id, th.name]), s.body)}
        <h3>${esc(t.language)}</h3>
        ${this.seg('lang', [['he', 'עברית'], ['en', 'English']], lang)}
      </section>

      <section>
        <h2>${esc(t.stick)}</h2>
        <p>${esc(t.stickText)}</p>
      </section>

      <section>
        <h2>${esc(t.about)}</h2>
        <p>${esc(t.aboutText)}</p>
        <p class="note">${esc(t.privacy)}</p>
        <p class="note">${esc(t.version)} <bdi dir="ltr">${esc(String(version))}</bdi></p>
      </section>
    </div>`;
    this.el.querySelector('.panel').scrollTop = scroll;
  }

  onClick(e) {
    if (e.target === this.el) {
      // the tap that opened the sheet also lands here as a click: not a wish to close it
      if (performance.now() - this.shownAt > 450) this.hide();
      return;
    }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const app = this.app;
    const s = app.state;
    const act = btn.dataset.act;
    const v = btn.dataset.v;
    app.haptic('tick');
    switch (act) {
      case 'close': this.hide(); return;
      case 'midiOn': if (app.midi) app.midi.enable(!s.midiOn); break;
      case 'localSound': s.localSound = !s.localSound; app.engine.setLocalSound(s.localSound); app.touch(); break;
      case 'sendDrums': s.sendDrums = !s.sendDrums; app.out.sendDrums = s.sendDrums; app.touch(); break;
      case 'haptics': s.haptics = !s.haptics; app.touch(); break;
      case 'lefty': s.lefty = !s.lefty; this.ui.layout(); app.touch(); break;
      case 'body': s.body = v; app.touch(); if (app.native && app.native.setBodyColor) app.native.setBodyColor(THEMES[v].body); document.body.style.background = THEMES[v].body; break;
      case 'lang': s.lang = v; app.touch(); break;
      case 'os': this.os = v; break;
      case 'daw': this.daw = v; break;
      default: return;
    }
    this.render();
  }
}
