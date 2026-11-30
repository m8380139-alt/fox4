const $ = (id) => document.getElementById(id);

const TOP = [
  { label: 'کتابخانه', run: () => setFocus('home') },
  { label: 'تنظیمات', run: () => openPanel('settings') },
  { label: 'راهنما', run: () => openPanel('help') },
  { label: 'خاموش', run: () => openPanel('power') },
];

let state = { config: {}, games: [] };
let focus = 'boot'; // boot | home | top | panel
let panel = '';
const pos = { home: 0, top: 0, panel: 0 };
let busy = false;
let draft = null; // PC game being added

// All sounds are synthesized here (original to Fox4), so no audio files are needed.
let audio, ambient;
function tone(freq, { at = 0, length = 0.2, volume = 0.05, attack = 0.008, out = audio.destination } = {}) {
  const start = audio.currentTime + at;
  const osc = audio.createOscillator(), gain = audio.createGain();
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(out);
  osc.start(start);
  osc.stop(start + length);
}

const SOUNDS = {
  move: () => tone(880, { length: 0.09, volume: 0.035 }),
  accept: () => { tone(660, { length: 0.25 }); tone(990, { at: 0.06, length: 0.35 }); },
  back: () => { tone(620, { length: 0.18 }); tone(415, { at: 0.06, length: 0.25 }); },
  boot: () => [196, 294, 392, 587, 784].forEach((f, i) => tone(f, { at: i * 0.18, length: 2.6, attack: 0.25, volume: 0.04 })),
};

function play(name) {
  if (!state.config.sound) return;
  audio ??= new AudioContext();
  SOUNDS[name]();
}

// Quiet background chords; silent when sound is off or a game is in front.
function ambientStep() {
  if (!state.config.sound || focus === 'boot' || !document.hasFocus()) return;
  audio ??= new AudioContext();
  ambient = (ambient ?? -1) + 1;
  const chord = [[130.8, 196, 329.6], [110, 164.8, 261.6], [87.3, 174.6, 220], [98, 146.8, 246.9]][ambient % 4];
  chord.forEach((f) => tone(f, { length: 7.5, attack: 2.5, volume: 0.012 }));
}

function applySound() {
  if (!audio) return;
  if (state.config.sound && document.hasFocus()) audio.resume(); else audio.suspend();
}
addEventListener('blur', applySound);
addEventListener('focus', applySound);

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 3500);
}

// Home tiles: all games plus one tile for adding a folder.
function tiles() {
  return [
    ...state.games.map((g) => ({ ...g, sub: g.serial || 'برای اجرا تأیید را بزن', run: () => launch(g.id) })),
    { title: 'افزودن بازی', sub: 'بازی کامپیوتر یا پوشه‌ی بازی PS4', glyph: '+', run: () => openPanel('add') },
  ];
}

function rows() {
  const c = state.config;
  const onOff = (v) => (v ? 'روشن' : 'خاموش');
  const toggle = (label, key) => ({ label, value: onOff(c[key]), run: () => apply(window.fox.toggle(key)) });
  if (panel === 'add') {
    return [
      { label: 'بازی کامپیوتر', value: 'فایل exe', run: pickGame },
      { label: 'پوشه‌ی بازی‌های PS4', value: 'اجرا با shadPS4', run: () => apply(window.fox.addFolder()) },
    ];
  }
  if (panel === 'newGame') {
    return [
      { label: 'نام بازی', input: true, run: () => {} },
      { label: 'عکس آیکون', value: 'انتخاب عکس', image: draft.icon, run: async () => { await ask(async () => { draft = { ...(await window.fox.pickGameIcon()), title: draft.title }; }); } },
      { label: 'ذخیره', value: '', run: async () => {
        await apply(window.fox.saveGame(draft.title));
        pos.home = state.games.filter((g) => g.pc).length - 1; // the new game
        draft = null; setFocus('home');
      } },
      { label: 'انصراف', value: '', run: () => { draft = null; setFocus('home'); } },
    ];
  }
  if (panel === 'settings') {
    return [
      { label: 'فایل شبیه‌ساز shadPS4', value: { bundled: 'داخلی (همراه Fox4)', custom: c.emulatorPath, none: 'انتخاب نشده' }[state.emulator], run: () => apply(window.fox.pickEmulator()) },
      ...(state.emulator === 'custom' ? [{ label: 'برگشت به شبیه‌ساز داخلی', value: '', run: () => apply(window.fox.useBundled()) }] : []),
      { label: 'افزودن بازی', value: '', run: () => openPanel('add') },
      ...state.games.filter((g) => g.pc).map((g) => ({ label: 'حذف بازی از لیست', value: g.title, run: () => apply(window.fox.removeGame(g.id)) })),
      ...c.gameFolders.map((f) => ({ label: 'حذف پوشه از لیست', value: f, run: () => apply(window.fox.removeFolder(f)) })),
      { label: 'جست‌وجوی دوباره‌ی بازی‌ها', value: `${state.games.length} بازی`, run: () => apply(window.fox.rescan()) },
      toggle('اجرای تمام‌صفحه', 'fullscreen'),
      toggle('نمایش FPS', 'showFps'),
      toggle('اولویت بالای پردازنده برای بازی', 'highPriority'),
      toggle('صدای منو', 'sound'),
    ];
  }
  if (panel === 'power') {
    return [
      { label: 'بستن Fox4', value: '', run: () => window.fox.quit() },
      { label: 'برگشت', value: '', run: back },
    ];
  }
  return [
    ['بازی PS4', 'کاشی + ← پوشه‌ی بازی‌هایی که خودت داری'],
    ['بازی کامپیوتر', 'کاشی + ← بازی کامپیوتر'],
    ['حرکت', 'کلیدهای جهت / دی‌پد'],
    ['تأیید', 'Enter / دکمه‌ی پایین دسته'],
    ['برگشت', 'Esc / دکمه‌ی راست دسته'],
    ['قدرت اجرا', 'shadPS4 (متن‌باز)'],
  ].map(([label, value]) => ({ label, value, run: () => {} }));
}

function render() {
  const items = tiles();
  pos.home = Math.min(pos.home, items.length - 1);

  $('top').replaceChildren(...TOP.map((t, i) => {
    const b = document.createElement('button');
    b.textContent = t.label;
    b.className = focus === 'top' && pos.top === i ? 'sel' : '';
    b.onclick = () => { pos.top = i; focus = 'top'; accept(); };
    return b;
  }));

  $('home').hidden = focus === 'panel';
  $('panel').hidden = focus !== 'panel';
  $('home').classList.toggle('menu', focus === 'top');
  // Rebuild tiles only when the list changes, so selection changes can animate.
  const key = JSON.stringify(items.map((item) => [item.title, item.icon]));
  if ($('tiles').dataset.key !== key) {
    $('tiles').dataset.key = key;
    $('tiles').replaceChildren(...items.map((item, i) => {
    const el = document.createElement('div');
    el.className = 'tile';
    el.style.animationDelay = `${Math.min(i, 10) * 70}ms`;
    if (item.icon) {
      const img = document.createElement('img');
      img.src = item.icon;
      img.alt = '';
      el.append(img);
    } else el.textContent = item.glyph || [...item.title][0];
    el.onclick = () => {
      const again = focus === 'home' && pos.home === i;
      pos.home = i; focus = 'home';
      if (again) accept(); else render();
    };
    return el;
    }));
  }
  [...$('tiles').children].forEach((el, i) => el.classList.toggle('sel', i === pos.home));
  const vh = window.innerHeight / 100;
  $('tiles').style.transform = `translateX(${-pos.home * (18 * vh + window.innerWidth * 0.006)}px)`;
  if ($('title').textContent !== items[pos.home].title) {
    for (const el of [$('title'), $('sub')]) { el.classList.remove('slide'); void el.offsetWidth; el.classList.add('slide'); }
  }
  $('title').textContent = items[pos.home].title;
  $('sub').textContent = items[pos.home].sub;

  if (focus === 'panel') {
    const list = rows();
    pos.panel = Math.min(pos.panel, list.length - 1);
    $('panelTitle').textContent = { add: 'افزودن بازی', newGame: 'بازی جدید', settings: 'تنظیمات', help: 'راهنما', power: 'خاموش' }[panel];
    $('list').replaceChildren(...list.map((row, i) => {
      const li = document.createElement('li');
      li.className = i === pos.panel ? 'sel' : '';
      const name = document.createElement('span'), value = document.createElement('bdi');
      name.textContent = row.label;
      value.textContent = row.value ?? '';
      if (row.input) {
        const field = document.createElement('input');
        field.value = draft.title;
        field.maxLength = 80;
        field.dir = 'auto';
        field.oninput = () => (draft.title = field.value);
        value.append(field);
      }
      if (row.image) {
        const img = document.createElement('img');
        img.src = row.image;
        img.alt = '';
        value.append(' ', img);
      }
      li.append(name, value);
      li.onclick = (e) => { pos.panel = i; if (e.target.tagName !== 'INPUT') accept(); };
      return li;
    }));
    $('list').children[pos.panel].scrollIntoView({ block: 'nearest' });
    if (list[pos.panel].input) {
      const field = $('list').children[pos.panel].querySelector('input');
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    }
  }
  $('hint').textContent = focus === 'panel' ? 'Enter: انتخاب   •   Esc: برگشت' : 'Enter: انتخاب   •   ↑: منوی بالا';
}

function setFocus(next) { focus = next; render(); }
function openPanel(name) { panel = name; pos.panel = 0; setFocus('panel'); }
function back() { setFocus(focus === 'panel' ? 'top' : 'home'); }

async function apply(promise) {
  busy = true;
  try { state = await promise; } finally { busy = false; }
  applySound();
  render();
}

// Waits for a system dialog while ignoring other input.
async function ask(job) {
  busy = true;
  try { await job(); } finally { busy = false; }
  render();
}

async function pickGame() {
  await ask(async () => {
    const picked = await window.fox.pickGameExe();
    if (picked) { draft = picked; openPanel('newGame'); }
  });
}

async function launch(id) {
  busy = true;
  toast('در حال اجرای بازی…');
  try {
    const result = await window.fox.launch(id);
    if (result.error) toast(result.error);
  } finally { busy = false; }
}

function accept() {
  if (busy) return;
  play('accept');
  if (focus === 'home') tiles()[pos.home].run();
  else if (focus === 'top') TOP[pos.top].run();
  else if (rows()[pos.panel].input) pos.panel++; // confirm the name, go to the next row
  else rows()[pos.panel].run();
  render();
}

function input(action) {
  if (focus === 'boot') return endBoot();
  if (busy) return;
  if (action === 'accept') return accept();
  if (action === 'back') { play('back'); return back(); }
  const horizontal = action === 'left' || action === 'right';
  const step = action === 'left' || action === 'up' ? -1 : 1;
  const move = (count) => { pos[focus] = Math.max(0, Math.min(count - 1, pos[focus] + step)); };
  if (focus === 'panel') { if (horizontal) return; move(rows().length); }
  else if (horizontal) move(focus === 'home' ? tiles().length : TOP.length);
  else focus = action === 'up' ? 'top' : 'home';
  play('move');
  render();
}

function endBoot() {
  if (focus !== 'boot') return;
  $('boot').hidden = true;
  $('app').hidden = false;
  setFocus('home');
  ambientStep();
}

const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'accept', ' ': 'accept', Escape: 'back', Backspace: 'back' };
addEventListener('keydown', (e) => {
  const action = KEYS[e.key];
  if (!action) return;
  // While typing a name, these keys belong to the text field.
  if (e.target.tagName === 'INPUT' && ['ArrowLeft', 'ArrowRight', ' ', 'Backspace'].includes(e.key)) return;
  e.preventDefault();
  if (e.repeat && (action === 'accept' || action === 'back')) return;
  input(action);
});
addEventListener('resize', () => { if (focus !== 'boot') render(); });

// Gamepad (standard mapping): act on press, repeat while a direction is held.
const BUTTONS = { 0: 'accept', 1: 'back', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
const held = {};
function poll(now) {
  const pad = [...navigator.getGamepads()].find(Boolean);
  $('pad').hidden = !pad;
  const down = new Set();
  if (pad && document.hasFocus()) { // ignore the pad while a game is in front
    for (const [i, action] of Object.entries(BUTTONS)) if (pad.buttons[i]?.pressed) down.add(action);
    const [x, y] = pad.axes;
    if (x < -0.6) down.add('left');
    if (x > 0.6) down.add('right');
    if (y < -0.6) down.add('up');
    if (y > 0.6) down.add('down');
  }
  for (const action of Object.values(BUTTONS)) {
    if (!down.has(action)) delete held[action];
    else if (!(action in held)) { held[action] = now + 400; input(action); }
    else if (now > held[action] && action !== 'accept' && action !== 'back') { held[action] = now + 130; input(action); }
  }
  requestAnimationFrame(poll);
}

function tick() { $('clock').textContent = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }

window.fox.onGameClosed(() => apply(window.fox.state()));
window.fox.state().then((s) => {
  state = s;
  tick();
  setInterval(tick, 10000);
  requestAnimationFrame(poll);
  setTimeout(endBoot, 3500);
  play('boot');
  setInterval(ambientStep, 6000);
  for (let i = 0; i < 28; i++) {
    const dot = document.createElement('i'), size = 2 + Math.random() * 4;
    Object.assign(dot.style, { left: `${Math.random() * 100}%`, width: `${size}px`, height: `${size}px`,
      animationDuration: `${12 + Math.random() * 18}s`, animationDelay: `${-Math.random() * 30}s` });
    $('sparks').append(dot);
  }
  $('boot').onclick = endBoot;
});
