const $ = (id) => document.getElementById(id);

// icon: SVG path data (24x24, drawn for Fox4)
const TOP = [
  { label: 'کتابخانه', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', run: () => setFocus('home') },
  { label: 'افزودن بازی', icon: 'M12 4v16M4 12h16', run: () => openPanel('add') },
  { label: 'تنظیمات', icon: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 4.5v5M10 14.5v5', run: () => openPanel('settings') },
  { label: 'راهنما', icon: 'M9 9a3 3 0 1 1 4 2.8c-.7.3-1 .9-1 1.7v.5M12 18h.01', run: () => openPanel('help') },
  { label: 'خاموش', icon: 'M12 3v9M7 6.5a8 8 0 1 0 10 0', run: () => openPanel('power') },
];

const LAYOUTS = {
  fa: ['۱۲۳۴۵۶۷۸۹۰', 'ضصثقفغعهخحجچ', 'شسیبلاتنمکگ', 'ظطزرذدپوژآئ'],
  en: ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM-:.'],
};

let state = { config: {}, games: [] };
let focus = 'boot'; // boot | profiles | keys | home | top | panel
let panel = '';
const pos = { home: 0, top: 0, panel: 0, profiles: 0 };
let me = null; // active profile
let desktop = []; // programs found on the desktop
let osk = null; // on-screen keyboard: { title, value, max, done, cancel, row, col, lang, typed }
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
  if (!state.config.sound || state.config.lite || focus === 'boot' || !document.hasFocus()) return;
  audio ??= new AudioContext();
  ambient = (ambient ?? -1) + 1;
  const chord = [[130.8, 196, 329.6], [110, 164.8, 261.6], [87.3, 174.6, 220], [98, 146.8, 246.9]][ambient % 4];
  chord.forEach((f) => tone(f, { length: 7.5, attack: 2.5, volume: 0.012 }));
}

function applySound() {
  if (!audio) return;
  if (state.config.sound && document.hasFocus()) audio.resume(); else audio.suspend();
}
function applyMode() {
  document.documentElement.classList.toggle('lite', Boolean(state.config.lite));
  document.documentElement.classList.toggle('paused', !document.hasFocus());
  applySound();
}
addEventListener('blur', applyMode);
addEventListener('focus', applyMode);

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
    { title: 'افزودن بازی', sub: 'بازی دسکتاپ یا پوشه‌ی بازی PS4', glyph: '+', add: true, run: () => openPanel('add') },
  ];
}

function rows() {
  const c = state.config;
  const onOff = (v) => (v ? 'روشن' : 'خاموش');
  const toggle = (label, key) => ({ label, value: onOff(c[key]), run: () => apply(window.fox.toggle(key)) });
  if (panel === 'add') {
    return [
      { label: 'بازی‌های روی دسکتاپ', value: 'با دسته هم کار می‌کند', run: openDesktop },
      { label: 'انتخاب فایل بازی', value: 'فایل exe (با موس)', run: pickGame },
      { label: 'پوشه‌ی بازی‌های PS4', value: 'اجرا با shadPS4', run: () => apply(window.fox.addFolder()) },
    ];
  }
  if (panel === 'desktop') {
    if (!desktop.length) return [{ label: 'میان‌بر یا برنامه‌ای روی دسکتاپ پیدا نشد', value: 'برگشت', run: back }];
    return desktop.map((d) => ({ label: d.title, icon: d.icon, value: d.added ? '✓ اضافه شده' : 'افزودن', run: async () => {
      if (d.added) return;
      await apply(window.fox.addDesktop(d.key));
      d.added = true;
      render();
      toast(`${d.title} اضافه شد`);
    } }));
  }
  if (panel === 'newGame') {
    return [
      { label: 'نام بازی', value: draft.title, run: () => {
        const row = pos.panel;
        const done = (text) => { draft.title = text; openPanel('newGame'); pos.panel = row + 1; render(); };
        openKeys('نام بازی', draft.title, 80, done, () => { openPanel('newGame'); });
      } },
      { label: 'عکس آیکون', value: 'انتخاب عکس', image: draft.icon, run: async () => { await ask(async () => { draft = { ...(await window.fox.pickGameIcon()), title: draft.title }; }); } },
      { label: 'ذخیره', value: '', run: async () => {
        await apply(window.fox.saveGame(draft.title));
        pos.home = Math.max(0, state.games.filter((g) => g.pc).length - 1); // the new game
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
      ...state.games.filter((g) => g.pc).flatMap((g) => [
        { label: 'تغییر عکس بازی (با موس)', value: g.title, run: () => apply(window.fox.changeIcon(g.id)) },
        { label: 'حذف بازی از لیست', value: g.title, run: () => apply(window.fox.removeGame(g.id)) },
      ]),
      ...c.gameFolders.map((f) => ({ label: 'حذف پوشه از لیست', value: f, run: () => apply(window.fox.removeFolder(f)) })),
      { label: 'جست‌وجوی دوباره‌ی بازی‌ها', value: `${state.games.length} بازی`, run: () => apply(window.fox.rescan()) },
      toggle('اجرای تمام‌صفحه', 'fullscreen'),
      toggle('نمایش FPS', 'showFps'),
      toggle('اولویت بالای پردازنده برای بازی', 'highPriority'),
      toggle('صدای منو', 'sound'),
      toggle('حالت سبک (برای سیستم ضعیف)', 'lite'),
      { label: 'حذف این کاربر', value: me?.name ?? '', run: async () => { await apply(window.fox.removeProfile(me.id)); showProfiles(); } },
    ];
  }
  if (panel === 'power') {
    return [
      { label: 'تعویض کاربر', value: me?.name ?? '', run: showProfiles },
      { label: 'بستن Fox4', value: '', run: () => window.fox.quit() },
      { label: 'برگشت', value: '', run: back },
    ];
  }
  return [
    ['بازی PS4', 'کاشی + ← پوشه‌ی بازی‌هایی که خودت داری'],
    ['بازی دسکتاپ', 'افزودن بازی ← بازی‌های روی دسکتاپ'],
    ['حرکت', 'کلیدهای جهت / دی‌پد'],
    ['تأیید', 'Enter / دکمه‌ی پایین دسته'],
    ['برگشت', 'Esc / دکمه‌ی راست دسته'],
    ['تنظیمات سریع', 'دکمه‌ی Start دسته'],
    ['قدرت اجرا', 'shadPS4 (متن‌باز)'],
  ].map(([label, value]) => ({ label, value, run: () => {} }));
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function people() {
  return [
    ...state.config.profiles.map((p) => ({ ...p, glyph: [...p.name][0], run: () => { me = p; pos.home = 0; setFocus('home'); } })),
    ...(state.config.profiles.length < 6 ? [{ name: 'کاربر جدید', glyph: '+', isNew: true, run: newProfile }] : []),
  ];
}

function showProfiles() { me = null; pos.profiles = 0; setFocus('profiles'); }

function newProfile() {
  openKeys('اسمت را بنویس', '', 24, async (name) => {
    if (!name.trim()) return showProfiles();
    await apply(window.fox.addProfile(name));
    me = state.config.profiles.at(-1); pos.home = 0; setFocus('home');
  }, showProfiles);
}

function openKeys(title, value, max, done, cancel) {
  osk = { title, value, max, done, cancel, row: 1, col: 0, lang: 'fa', typed: false };
  setFocus('keys');
}

function type(text) { osk.value = [...(osk.value + text)].slice(0, osk.max).join(''); }
function erase() { osk.value = [...osk.value].slice(0, -1).join(''); }

function keyRows() {
  return [
    ...LAYOUTS[osk.lang].map((line) => [...line].map((c) => ({ label: c, run: () => type(c) }))),
    [
      { label: osk.lang === 'fa' ? 'English' : 'فارسی', run: () => (osk.lang = osk.lang === 'fa' ? 'en' : 'fa') },
      { label: 'فاصله', run: () => type(' ') },
      { label: 'پاک کردن', run: erase },
      { label: 'تأیید', run: () => osk.done(osk.value) },
      { label: 'انصراف', run: () => osk.cancel() },
    ],
  ];
}

function renderKeys() {
  const grid = keyRows();
  osk.col = Math.min(osk.col, grid[osk.row].length - 1);
  $('oskTitle').textContent = osk.title;
  $('oskValue').textContent = osk.value;
  $('keys').replaceChildren(...grid.map((line, r) => {
    const div = el('div');
    div.append(...line.map((key, c) => {
      const b = el('button', r === osk.row && c === osk.col ? 'sel' : '', key.label);
      b.onclick = () => { osk.row = r; osk.col = c; accept(); };
      return b;
    }));
    return div;
  }));
}

function render() {
  if (focus === 'boot') return;
  $('boot').hidden = true;
  $('profiles').hidden = focus !== 'profiles';
  $('osk').hidden = focus !== 'keys';
  $('app').hidden = focus === 'profiles' || focus === 'keys';
  if (focus === 'keys') return renderKeys();
  if (focus === 'profiles') {
    const list = people();
    pos.profiles = Math.min(pos.profiles, list.length - 1);
    $('people').replaceChildren(...list.map((p, i) => {
      const card = el('div', `person${i === pos.profiles ? ' sel' : ''}${p.isNew ? ' new' : ''}`);
      const avatar = el('div', 'avatar', p.glyph);
      if (!p.isNew) avatar.style.setProperty('--hue', p.hue);
      card.append(avatar, el('bdi', '', p.name));
      card.onclick = () => { pos.profiles = i; accept(); };
      return card;
    }));
    return;
  }
  $('me').hidden = !me;
  if (me) {
    $('me').querySelector('i').textContent = [...me.name][0];
    $('me').querySelector('i').style.setProperty('--hue', me.hue);
    $('me').querySelector('bdi').textContent = me.name;
  }
  const items = tiles();
  pos.home = Math.min(pos.home, items.length - 1);

  $('top').replaceChildren(...TOP.map((t, i) => {
    const b = el('button');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    line.setAttribute('d', t.icon);
    svg.append(line);
    b.append(svg, el('span', '', t.label));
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
    const tile = document.createElement('div');
    tile.className = item.add ? 'tile add' : 'tile';
    tile.style.animationDelay = `${Math.min(i, 10) * 70}ms`;
    if (item.icon) {
      const img = document.createElement('img');
      img.src = item.icon;
      img.alt = '';
      // Small program icons look blurry when stretched, so show them centred.
      img.onload = () => img.classList.toggle('small', img.naturalWidth <= 64);
      tile.append(img);
    } else tile.textContent = item.glyph || [...item.title][0];
    tile.onclick = () => {
      const again = focus === 'home' && pos.home === i;
      pos.home = i; focus = 'home';
      if (again) accept(); else render();
    };
    return tile;
    }));
  }
  [...$('tiles').children].forEach((tile, i) => tile.classList.toggle('sel', i === pos.home));
  const art = items[pos.home].icon;
  $('backdrop').classList.toggle('on', Boolean(art));
  if (art) $('backdrop').style.backgroundImage = `url(${JSON.stringify(art)})`;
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
    $('panelTitle').textContent = { add: 'افزودن بازی', desktop: 'بازی‌های روی دسکتاپ', newGame: 'بازی جدید', settings: 'تنظیمات', help: 'راهنما', power: 'خاموش' }[panel];
    $('list').replaceChildren(...list.map((row, i) => {
      const li = document.createElement('li');
      li.className = i === pos.panel ? 'sel' : '';
      const name = document.createElement('span'), value = document.createElement('bdi');
      name.textContent = row.label;
      value.textContent = row.value ?? '';
      if (row.icon) {
        const img = el('img');
        img.src = row.icon;
        img.alt = '';
        name.prepend(img);
      }
      if (row.image) {
        const img = document.createElement('img');
        img.src = row.image;
        img.alt = '';
        value.append(' ', img);
      }
      li.append(name, value);
      li.onclick = () => { pos.panel = i; accept(); };
      return li;
    }));
    $('list').children[pos.panel].scrollIntoView({ block: 'nearest' });
  }
  $('hint').textContent = focus === 'panel' ? 'Enter / دکمه‌ی پایین: انتخاب   •   Esc / دکمه‌ی راست: برگشت' : 'Enter / دکمه‌ی پایین: انتخاب   •   بالا: منو   •   Start: تنظیمات';
}

function setFocus(next) { focus = next; render(); }
function openPanel(name) { panel = name; pos.panel = 0; setFocus('panel'); }
function back() { setFocus(focus === 'panel' ? 'top' : 'home'); }

async function apply(promise) {
  busy = true;
  try { state = await promise; } finally { busy = false; }
  applyMode();
  render();
}

// Waits for a system dialog while ignoring other input.
async function ask(job) {
  busy = true;
  try { await job(); } finally { busy = false; }
  render();
}

async function openDesktop() {
  await ask(async () => {
    desktop = await window.fox.desktopGames();
    openPanel('desktop');
  });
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
  if (focus === 'keys') keyRows()[osk.row][osk.col].run();
  else if (focus === 'profiles') people()[pos.profiles].run();
  else if (focus === 'home') tiles()[pos.home].run();
  else if (focus === 'top') TOP[pos.top].run();
  else rows()[pos.panel].run();
  render();
}

function input(action) {
  if (focus === 'boot') return endBoot();
  if (busy) return;
  if (action === 'accept') return accept();
  const horizontal = action === 'left' || action === 'right';
  const step = action === 'left' || action === 'up' ? -1 : 1;
  const move = (value, count) => Math.max(0, Math.min(count - 1, value + step));
  if (focus === 'keys') {
    osk.typed = false;
    if (action === 'back') { play('back'); return osk.cancel(); }
    if (action === 'menu') return osk.done(osk.value);
    if (action === 'erase') erase();
    else if (horizontal) osk.col = move(osk.col, keyRows()[osk.row].length);
    else {
      const grid = keyRows(), next = move(osk.row, grid.length);
      // Keep roughly the same horizontal place between rows of different length.
      osk.col = Math.round(osk.col * (grid[next].length - 1) / Math.max(1, grid[osk.row].length - 1));
      osk.row = next;
    }
  } else if (action === 'erase') return;
  else if (focus === 'profiles') {
    if (!horizontal) return;
    pos.profiles = move(pos.profiles, people().length);
  } else if (action === 'menu') openPanel('settings');
  else if (action === 'back') { play('back'); return back(); }
  else if (focus === 'panel') { if (horizontal) return; pos.panel = move(pos.panel, rows().length); }
  else if (horizontal) pos[focus] = move(pos[focus], focus === 'home' ? tiles().length : TOP.length);
  else focus = action === 'up' ? 'top' : 'home';
  play('move');
  render();
}

function endBoot() {
  if (focus !== 'boot') return;
  showProfiles();
  ambientStep();
}

const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'accept', ' ': 'accept', Escape: 'back', Backspace: 'back' };
addEventListener('keydown', (e) => {
  // On the on-screen keyboard a real keyboard can type directly.
  if (focus === 'keys' && !busy && !e.ctrlKey && !e.altKey && !e.metaKey) {
    if (e.key === 'Backspace' || e.key.length === 1) {
      e.preventDefault();
      if (e.key === 'Backspace') erase(); else type(e.key);
      osk.typed = true;
      return render();
    }
    if (e.key === 'Enter' && osk.typed) { e.preventDefault(); if (!e.repeat) osk.done(osk.value); return; }
  }
  const action = KEYS[e.key];
  if (!action) return;
  e.preventDefault();
  if (e.repeat && (action === 'accept' || action === 'back')) return;
  input(action);
});
addEventListener('resize', render);

// Gamepad (standard mapping): act on press, repeat while a direction is held.
const BUTTONS = { 0: 'accept', 1: 'back', 2: 'erase', 9: 'menu', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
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
    else if (now > held[action] && !['accept', 'back', 'menu'].includes(action)) { held[action] = now + 130; input(action); }
  }
  requestAnimationFrame(poll);
}

function tick() {
  const now = new Date();
  $('clock').textContent = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  $('date').textContent = now.toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' });
}

window.fox.onGameClosed(() => apply(window.fox.state()));
window.fox.state().then((s) => {
  state = s;
  applyMode();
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
