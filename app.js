/* Mishnayot — no build step, no dependencies. Everything user-specific lives in localStorage. */
'use strict';

const BUILD = 7;
const EINK = /\bKindle\b/i.test(navigator.userAgent);   // e-ink readers get the black-on-white theme by default   // shown in Settings so a stale copy is easy to spot
const FRAMED = (() => { try { return window.self !== window.top; } catch { return true; } })();

const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view');
const CHEV = dir => `<svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true" style="transform:scaleX(${dir === 'right' ? 1 : -1})"><path d="M2 2l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = n => n.toLocaleString('he-IL');

/* ---------- catalogue ---------- */
let SEDARIM = [];   // [{id, he, m:[mas]}]
let MAS = [];       // flat, in order: {id, he, c:[counts], seder, start, total, i}
let TOTAL = 0;
const byId = new Map();
const textCache = new Map();
let EXPLAINED = new Set();   // masechtot that have a plain-language explanation layer

function setCatalogue(index) {
  SEDARIM = index.sedarim;
  EXPLAINED = new Set(index.x || []);
  MAS = []; byId.clear(); TOTAL = 0;
  for (const seder of SEDARIM) {
    for (const mas of seder.m) {
      mas.seder = seder;
      mas.start = TOTAL;
      mas.total = mas.c.reduce((a, b) => a + b, 0);
      mas.i = MAS.length;
      TOTAL += mas.total;
      MAS.push(mas); byId.set(mas.id, mas);
    }
  }
}

/** Global mishnah number (0-based, whole Shas) -> {mas, p, m} with 1-based perek/mishnah. */
function locate(g) {
  const mas = MAS.find(x => g < x.start + x.total);
  let rest = g - mas.start;
  for (let p = 0; p < mas.c.length; p++) {
    if (rest < mas.c[p]) return { mas, p: p + 1, m: rest + 1 };
    rest -= mas.c[p];
  }
}

const textUrl = mas => `data/${mas.id}.json`;
const explainUrl = id => `data/explain/${id}.json`;
async function loadText(mas) {
  if (!textCache.has(mas.id)) {
    const get = async url => { const res = await fetch(url, { cache: 'no-cache' }); if (!res.ok) throw new Error(res.status); return res.json(); };
    const [text, explain] = await Promise.all([get(textUrl(mas)), EXPLAINED.has(mas.id) ? get(explainUrl(mas.id)) : null]);
    textCache.set(mas.id, { ...text, e: explain ? explain.e : null, intro: explain ? explain.intro : '' });
  }
  return textCache.get(mas.id);
}

/* ---------- dates ---------- */
const DAY = 864e5;
const dayNum = (d = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
const dayToDate = n => { const u = new Date(n * DAY); return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate()); };

/** Hebrew numeral: 3 -> ג׳, 15 -> ט״ו, 787 -> תשפ״ז */
function gem(n) {
  const ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
  const tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
  const hundreds = ['', 'ק', 'ר', 'ש', 'ת'];
  let s = '', h = Math.floor(n / 100);
  while (h > 4) { s += 'ת'; h -= 4; }
  s += hundreds[h];
  n %= 100;
  s += n === 15 ? 'טו' : n === 16 ? 'טז' : tens[Math.floor(n / 10)] + ones[n % 10];
  return s.length > 1 ? s.slice(0, -1) + '״' + s.slice(-1) : s + '׳';
}

/* Hebrew calendar, computed here so dates never depend on the browser's locale data
   (some browsers, the Kindle's among them, silently fall back to the civil calendar). */
const HEB_MONTHS = ['תשרי', 'חשוון', 'כסלו', 'טבת', 'שבט', 'אדר', 'ניסן', 'אייר', 'סיוון', 'תמוז', 'אב', 'אלול'];
const HEB_MONTHS_LEAP = [...HEB_MONTHS.slice(0, 5), 'אדר א׳', 'אדר ב׳', ...HEB_MONTHS.slice(6)];
const WEEKDAYS = ['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'שבת'];
const CIVIL_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const HEB_EPOCH = -2092590;   // shifts the molad arithmetic below onto dayNum (days since 1 Jan 1970)

function hebElapsed(y) {      // days from the calendar's epoch to the molad-based start of year y
  const months = Math.floor((235 * y - 234) / 19);
  const parts = 12084 + 13753 * months;
  let day = months * 29 + Math.floor(parts / 25920);
  if ((3 * (day + 1)) % 7 < 3) day++;
  return day;
}
const roshCache = new Map();
function roshHashana(y) {     // dayNum of 1 Tishrei, after the postponement rules
  if (!roshCache.has(y)) {
    const prev = hebElapsed(y - 1), cur = hebElapsed(y), next = hebElapsed(y + 1);
    roshCache.set(y, HEB_EPOCH + cur + (next - cur === 356 ? 2 : cur - prev === 382 ? 1 : 0));
  }
  return roshCache.get(y);
}
/** dayNum -> { y, month (Hebrew name), d } */
function toHebrew(day) {
  let y = dayToDate(day).getFullYear() + 3760;
  while (roshHashana(y + 1) <= day) y++;
  while (roshHashana(y) > day) y--;
  const len = roshHashana(y + 1) - roshHashana(y), leap = (7 * y + 1) % 19 < 7;
  const lengths = [30, len % 10 === 5 ? 30 : 29, len % 10 === 3 ? 29 : 30, 29, 30].concat(leap ? [30] : [], [29, 30, 29, 30, 29, 30, 29]);
  let d = day - roshHashana(y), i = 0;
  while (d >= lengths[i]) d -= lengths[i++];
  return { y, month: (leap ? HEB_MONTHS_LEAP : HEB_MONTHS)[i], d: d + 1 };
}
function hebDate(d, withYear = false) {
  const h = toHebrew(dayNum(d));
  return `${gem(h.d)} ב${h.month}` + (withYear ? ` ה׳${gem(h.y % 1000)}` : '');
}
const civilDate = d => `${d.getDate()} ב${CIVIL_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
const weekday = d => WEEKDAYS[d.getDay()];
const daysLabel = n => n === 1 ? 'יום אחד' : n === 2 ? 'יומיים' : `${num(n)} ימים`;

/** Shabbat and Yom Tov (Israel calendar): days that should not break a streak. */
const YOM_TOV = new Set(['תשרי 1', 'תשרי 2', 'תשרי 10', 'תשרי 15', 'תשרי 22', 'ניסן 15', 'ניסן 21', 'סיוון 6']);
const restCache = new Map();
function isRest(day) {
  if (!restCache.has(day)) {
    const h = toHebrew(day);
    restCache.set(day, dayToDate(day).getDay() === 6 || YOM_TOV.has(`${h.month} ${h.d}`));
  }
  return restCache.get(day);
}

/* ---------- Mishna Yomit: two mishnayot a day since 20 May 1947 ---------- */
const YOMIT_START = Math.floor(Date.UTC(1947, 4, 20) / DAY);
const yomitIndex = day => (((day - YOMIT_START) % (TOTAL / 2)) + TOTAL / 2) % (TOTAL / 2);
function yomitFor(day) {
  const i = yomitIndex(day);
  return [locate(i * 2), locate(i * 2 + 1)];
}

/* ---------- saved state ---------- */
const KEY = 'mishnayot.v1';
const EPOCH = Math.floor(Date.UTC(2020, 0, 1) / DAY);
const todayCode = () => dayNum() - EPOCH + 1;   // stored per learned mishnah; 0 = not learned
const codeToDay = code => code + EPOCH - 1;
const PACES = [1, 2, 3, 5, 'perek'];
let S = null;

function readSaved() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* storage unavailable: run in memory */ } }

/** Build a valid state from anything (saved data, an imported backup, nothing). Needs the catalogue. */
function normalize(raw) {
  raw = raw && typeof raw === 'object' ? raw : {};
  const s = {
    learned: {}, last: null,
    plan: { type: 'yomit', pace: 2, scope: 'shas', start: todayCode() },
    prefs: { size: 1, bart: false, explain: true, rest: true, theme: 'auto' },
  };
  const learned = raw.learned && typeof raw.learned === 'object' ? raw.learned : {};
  for (const mas of MAS) {
    const book = learned[mas.id];
    if (!Array.isArray(book)) continue;
    s.learned[mas.id] = mas.c.map((count, i) => Array.from({ length: count }, (_, j) => {
      const v = Array.isArray(book[i]) ? book[i][j] : 0;
      return Number.isInteger(v) && v > 0 ? v : 0;
    }));
  }
  const last = raw.last;
  if (last && byId.has(last.mas) && last.p >= 1 && last.p <= byId.get(last.mas).c.length) s.last = { mas: last.mas, p: last.p };
  const plan = raw.plan || {};
  if (plan.type === 'personal') s.plan.type = 'personal';
  if (PACES.includes(plan.pace)) s.plan.pace = plan.pace;
  if (typeof plan.scope === 'string' && scopeMas(plan.scope) !== MAS) s.plan.scope = plan.scope;
  if (Number.isInteger(plan.start) && plan.start > 0) s.plan.start = plan.start;
  const prefs = raw.prefs || {};
  if (typeof prefs.size === 'number') s.prefs.size = Math.min(1.6, Math.max(0.85, prefs.size));
  for (const k of ['bart', 'explain', 'rest']) if (typeof prefs[k] === 'boolean') s.prefs[k] = prefs[k];
  if (['auto', 'light', 'dark', 'eink'].includes(prefs.theme)) s.prefs.theme = prefs.theme;
  return s;
}

const perekMarks = (mas, p) => (S.learned[mas.id] && S.learned[mas.id][p - 1]) || [];
const isLearned = (mas, p, m) => !!perekMarks(mas, p)[m - 1];
const perekLearned = (mas, p) => perekMarks(mas, p).filter(Boolean).length;
const masLearned = mas => mas.c.reduce((sum, _, i) => sum + perekLearned(mas, i + 1), 0);
const totalLearned = () => MAS.reduce((sum, mas) => sum + masLearned(mas), 0);

let askedPersist = false;
function setLearned(mas, p, m, on) {
  const before = masLearned(mas);
  const book = S.learned[mas.id] || (S.learned[mas.id] = mas.c.map(count => new Array(count).fill(0)));
  if (on && !book[p - 1][m - 1]) book[p - 1][m - 1] = todayCode();
  if (!on) book[p - 1][m - 1] = 0;
  save();
  if (!askedPersist && navigator.storage && navigator.storage.persist) { askedPersist = true; navigator.storage.persist().catch(() => {}); }
  if (on && before < mas.total && masLearned(mas) === mas.total) celebrate(mas);
}

/** day code -> number of mishnayot marked that day */
function dayCounts() {
  const counts = new Map();
  for (const book of Object.values(S.learned)) for (const marks of book) for (const c of marks) if (c) counts.set(c, (counts.get(c) || 0) + 1);
  return counts;
}
/** A gap keeps a streak alive only if every day in it is a rest day (and the setting is on). */
const gapIsRest = (fromCode, toCode) => {
  if (!S.prefs.rest) return false;
  for (let c = fromCode; c <= toCode; c++) if (!isRest(codeToDay(c))) return false;
  return true;
};
function streaks() {
  const days = [...dayCounts().keys()].sort((a, b) => a - b);
  let best = 0, run = 0, prev = null;
  for (const d of days) {
    run = prev !== null && (d === prev + 1 || gapIsRest(prev + 1, d - 1)) ? run + 1 : 1;
    best = Math.max(best, run); prev = d;
  }
  // the current streak is still alive if nothing but today (still open) and rest days separate it from now
  const today = todayCode();
  const alive = prev !== null && (prev >= today - 1 || gapIsRest(prev + 1, today - 1));
  return { current: alive ? run : 0, best };
}

/* ---------- plans ---------- */
function scopeMas(scope = S.plan.scope) {
  const [kind, id] = String(scope).split(':');
  if (kind === 's') { const seder = SEDARIM.find(x => x.id === id); if (seder) return seder.m; }
  if (kind === 'm' && byId.has(id)) return [byId.get(id)];
  return MAS;
}
function scopeLabel(scope = S.plan.scope) {
  const [kind, id] = String(scope).split(':'), list = scopeMas(scope);
  if (list === MAS) return 'כל המשנה';
  return kind === 's' ? `סדר ${list[0].seder.he}` : `מסכת ${byId.get(id).he}`;
}

/** The next thing to learn on a personal plan: the first unlearned mishnayot (or perek) in the chosen scope. */
function personalPortion() {
  const today = todayCode(), byPerek = S.plan.pace === 'perek';
  const items = [];
  let remaining = 0, openPerakim = 0, learnedToday = 0, perekToday = false, firstOpen = null;
  for (const mas of scopeMas()) for (let p = 1; p <= mas.c.length; p++) {
    const marks = perekMarks(mas, p);
    let open = 0, latest = 0;
    for (let m = 1; m <= mas.c[p - 1]; m++) {
      const c = marks[m - 1] || 0;
      if (c) { latest = Math.max(latest, c); if (c === today) learnedToday++; continue; }
      open++; remaining++;
      if (!byPerek && items.length < S.plan.pace) items.push({ mas, p, m });
    }
    if (open) { openPerakim++; firstOpen = firstOpen || { mas, p }; }
    else if (latest === today) perekToday = true;
  }
  if (byPerek && firstOpen) for (let m = 1; m <= firstOpen.mas.c[firstOpen.p - 1]; m++) items.push({ ...firstOpen, m });
  const studyDays = byPerek ? openPerakim : Math.ceil(remaining / S.plan.pace);
  return {
    items, remaining, finished: remaining === 0,
    done: byPerek ? perekToday : learnedToday >= S.plan.pace,
    daysLeft: S.prefs.rest ? Math.ceil(studyDays * 7 / 6) : studyDays,
  };
}

/** Mishna Yomit portions since the plan started that are still unlearned (yesterday and back, one year at most). */
function missed() {
  const out = [], to = dayNum() - 1;
  for (let d = Math.max(codeToDay(S.plan.start), to - 365); d <= to; d++) {
    for (const x of yomitFor(d)) if (!isLearned(x.mas, x.p, x.m)) out.push(x);
  }
  return out;
}

/* ---------- labels ---------- */
function portionLabel(items, wholePerek = false) {
  const [a, b] = [items[0], items[items.length - 1]];
  if (a.mas !== b.mas) return { title: `${a.mas.he}, ${b.mas.he}`, sub: `סוף מסכת ${a.mas.he} ותחילת מסכת ${b.mas.he}` };
  if (a.p !== b.p) return { title: a.mas.he, sub: `פרק ${gem(a.p)} משנה ${gem(a.m)}, פרק ${gem(b.p)} משנה ${gem(b.m)}` };
  if (wholePerek) return { title: a.mas.he, sub: `פרק ${gem(a.p)}` };
  if (a.m === b.m) return { title: a.mas.he, sub: `פרק ${gem(a.p)}, משנה ${gem(a.m)}` };
  return { title: a.mas.he, sub: `פרק ${gem(a.p)}, משניות ${gem(a.m)}–${gem(b.m)}` };
}
const PACE_LABEL = { 1: 'משנה אחת ביום', 2: 'שתי משניות ביום', 3: 'שלוש משניות ביום', 5: 'חמש משניות ביום', perek: 'פרק ביום' };

/* ---------- today ---------- */
let dayOffset = 0;   // which day the Mishna Yomit cover shows, relative to today

function renderToday() {
  const personal = S.plan.type === 'personal';
  const day = dayNum() + (personal ? 0 : dayOffset), date = dayToDate(day);
  let kicker, title, sub, cta, href = '#day', note = '', planLine;

  if (personal) {
    const P = personalPortion();
    kicker = `התוכנית שלי: ${scopeLabel()}`;
    if (P.finished) {
      title = 'סיימת'; sub = `${scopeLabel()} נלמד עד הסוף`; cta = 'לבחור תוכנית חדשה'; href = '#prefs';
      planLine = `כל ${num(scopeMas().reduce((n, mas) => n + mas.total, 0))} המשניות שבתוכנית נלמדו`;
    } else {
      ({ title, sub } = portionLabel(P.items, S.plan.pace === 'perek'));
      cta = P.done ? 'להמשיך ללמוד' : 'ללמוד את של היום';
      if (P.done) note = 'סיימת את הלימוד של היום';
      const end = dayToDate(dayNum() + P.daysLeft);
      planLine = `נשארו ${num(P.remaining)} משניות. בקצב של ${PACE_LABEL[S.plan.pace]} הסיום בסביבות ${hebDate(end, true)}`;
    }
  } else {
    const items = yomitFor(day), done = items.every(x => isLearned(x.mas, x.p, x.m));
    kicker = 'משנה יומית';
    ({ title, sub } = portionLabel(items));
    cta = done ? 'נלמד, לקריאה חוזרת' : dayOffset === 0 ? 'ללמוד את של היום' : 'ללמוד את היום הזה';
    // when the worldwide cycle finishes the masechet it is in now
    const last = items[items.length - 1].mas;
    const endsIn = Math.floor((last.start + last.total - 1) / 2) - yomitIndex(day);
    const siyumDate = dayToDate(day + endsIn);
    planLine = endsIn === 0
      ? `היום מסיימים את מסכת ${last.he} במחזור`
      : `סיום מסכת ${last.he} במחזור בעוד ${daysLabel(endsIn)}, ${weekday(siyumDate)} ${hebDate(siyumDate)}`;
  }

  const run = streaks().current, learned = totalLearned();
  const behind = personal ? 0 : missed().length;
  view.innerHTML = `
    <section class="cover" aria-label="הלימוד היומי">
      <p class="cover-date"><span>${weekday(date)}, ${hebDate(date, true)}</span><span class="cover-civil">${civilDate(date)}</span></p>
      <p class="cover-kicker">${esc(kicker)}</p>
      <h1 class="cover-title">${esc(title)}</h1>
      <p class="cover-sub">${esc(sub)}</p>
      <div class="cover-actions">
        ${personal ? '' : `<button class="icon-btn" data-step="-1" aria-label="היום הקודם">${CHEV('right')}</button>`}
        <a class="btn btn-gilt" href="${href}">${cta}</a>
        ${personal ? '' : `<button class="icon-btn" data-step="1" aria-label="היום הבא">${CHEV('left')}</button>`}
      </div>
      ${note ? `<p class="cover-note">${note}</p>` : ''}
      ${!personal && dayOffset ? '<p class="cover-note"><a href="#today" data-step="0">חזרה להיום</a></p>' : ''}
    </section>
    <div class="facts">
      ${behind ? `<a href="#catchup">להשלים ימים קודמים <span>${num(behind)} משניות</span></a>` : ''}
      ${S.last ? `<a href="#m-${S.last.mas}-${S.last.p}">המשך מהמקום שעצרת <span>${byId.get(S.last.mas).he}, פרק ${gem(S.last.p)}</span></a>` : ''}
      <p>${learned ? `למדת ${num(learned)} מתוך ${num(TOTAL)} משניות` : 'עוד לא סימנת משניות שלמדת'}
        <small>${run ? `רצף של ${daysLabel(run)}` : 'סמנו "למדתי" בסוף כל משנה כדי לעקוב אחרי ההתקדמות'}</small></p>
      <p>${planLine}</p>
      ${EXPLAINED.size ? `<a href="#lib">הסבר בעברית פשוטה <span>${EXPLAINED.size === 1 ? `מסכת ${byId.get([...EXPLAINED][0]).he}` : `${EXPLAINED.size} מסכתות`}</span><small>מסומנות בספרייה במילים "עם הסבר"</small></a>` : ''}
    </div>`;
  view.onclick = e => {
    const step = e.target.closest('[data-step]');
    if (!step) return;
    e.preventDefault();
    dayOffset = +step.dataset.step ? dayOffset + +step.dataset.step : 0;
    renderToday();
  };
}

/* ---------- library ---------- */
function renderLibrary() {
  view.innerHTML = `<div class="head"><h1>ששה סדרי משנה</h1></div>` + SEDARIM.map(seder => {
    const total = seder.m.reduce((s, x) => s + x.total, 0), done = seder.m.reduce((s, x) => s + masLearned(x), 0);
    return `<section class="seder">
      <h2>סדר ${seder.he} <small>${num(done)} מתוך ${num(total)}</small></h2>
      <ul class="rows">${seder.m.map(mas => `<li><a href="#t-${mas.id}">
        <span class="name">${mas.he}</span><span class="count">${mas.c.length} פרקים${EXPLAINED.has(mas.id) ? ', עם הסבר' : ''}</span>
        <span class="bar"><i style="width:${(100 * masLearned(mas) / mas.total).toFixed(1)}%"></i></span></a></li>`).join('')}</ul>
    </section>`;
  }).join('');
}

function renderMasechet(mas) {
  const done = masLearned(mas);
  view.innerHTML = `
    <div class="head">
      <a class="icon-btn" href="#lib" aria-label="חזרה לספרייה">${CHEV('right')}</a>
      <h1>מסכת ${mas.he}<small>סדר ${mas.seder.he}, ${done} מתוך ${mas.total} משניות</small></h1>
    </div>
    <p class="intro" id="intro" hidden></p>
    <ul class="perakim">${mas.c.map((count, i) => {
      const n = perekLearned(mas, i + 1), state = n === count ? 'done' : n ? 'part' : 'none';
      return `<li><a href="#m-${mas.id}-${i + 1}" data-state="${state}" aria-label="פרק ${gem(i + 1)}, ${n} מתוך ${count} משניות נלמדו">
        <span>${gem(i + 1)}<br><small>${n}/${count}</small></span></a></li>`;
    }).join('')}</ul>
    ${done ? `<p class="quiet-action"><button class="link" id="reset-mas">לאפס את הסימונים במסכת ${mas.he}</button></p>` : ''}`;
  if (EXPLAINED.has(mas.id)) loadText(mas).then(data => {
    const el = $('#intro');
    if (el && data.intro && location.hash === `#t-${mas.id}`) { el.textContent = data.intro; el.hidden = false; }
  }).catch(() => {});
  view.onclick = e => {
    if (!e.target.closest('#reset-mas')) return;
    confirmAction(`לאפס את מסכת ${mas.he}?`, `כל ${done} הסימונים במסכת יימחקו. אי אפשר לבטל את הפעולה.`, 'לאפס', () => {
      delete S.learned[mas.id]; save(); renderMasechet(mas);
    });
  };
}

/* ---------- reader: shared by a perek, the daily portion and catch-up. items: [{mas, p, m}] ---------- */
async function renderReader(items, opts) {
  view.innerHTML = `<p class="state">טוען…</p>`;
  let texts;
  try { texts = await Promise.all([...new Set(items.map(x => x.mas))].map(async mas => [mas, await loadText(mas)])); }
  catch {
    view.innerHTML = `<div class="state"><p>הטקסט לא נטען. בדקו את החיבור לרשת ונסו שוב.</p><button class="btn" id="retry">לנסות שוב</button></div>`;
    $('#retry').onclick = route;
    return;
  }
  const text = new Map(texts);
  const hasExplain = items.some(x => text.get(x.mas).e);
  let html = `<div class="head">
      <a class="icon-btn" href="${opts.back}" aria-label="חזרה">${CHEV('right')}</a>
      <h1>${opts.title}<small>${opts.sub}</small></h1>
      <div class="tools">
        <button class="icon-btn" data-size="-1" aria-label="להקטין את הטקסט">א−</button>
        <button class="icon-btn" data-size="1" aria-label="להגדיל את הטקסט">א+</button>
      </div>
    </div>
    <div class="layers" role="group" aria-label="מה להציג מתחת לכל משנה">
      ${hasExplain ? `<button class="chip" data-layer="explain" aria-pressed="${S.prefs.explain}">הסבר</button>` : ''}
      <button class="chip" data-layer="bart" aria-pressed="${S.prefs.bart}">ברטנורא</button>
    </div>
    ${hasExplain ? `<p class="ai-note">ההסברים נכתבו בעזרת בינה מלאכותית, על בסיס פירוש ברטנורא וביאורו של ד״ר יהושע קולפ. ייתכנו בהם טעויות. הם נועדו להבנת המשנה, לא לפסיקת הלכה.</p>` : ''}`;
  let prev = null;
  items.forEach((x, i) => {
    if (opts.sections && (!prev || prev.mas !== x.mas || prev.p !== x.p)) html += `<h2 class="reader-section">${x.mas.he}, פרק ${gem(x.p)}</h2>`;
    prev = x;
    const data = text.get(x.mas), on = isLearned(x.mas, x.p, x.m);
    const comments = data.b[x.p - 1][x.m - 1];
    html += `<article class="mishnah" id="mishnah-${x.m}" data-i="${i}">
      <span class="num">${gem(x.m)}</span>
      <p class="text">${esc(data.m[x.p - 1][x.m - 1])}</p>
      ${data.e ? `<div class="explain"${S.prefs.explain ? '' : ' hidden'}><h3>הסבר</h3><p>${esc(data.e[x.p - 1][x.m - 1])}</p></div>` : ''}
      <div class="mishnah-foot">
        <button class="mark" aria-pressed="${on}">${on ? 'נלמד ✓' : 'למדתי'}</button>
        ${comments.length ? `<details class="bart"${S.prefs.bart ? ' open' : ''}><summary>ברטנורא</summary>
          <div class="bart-body">${comments.map(c => `<p>${c}</p>`).join('')}</div></details>` : ''}
      </div>
    </article>`;
  });
  html += `<div class="reader-end">
      <button class="btn btn-primary btn-block" id="finish"></button>
      <div class="pager">
        ${opts.prev ? `<a class="btn" href="${opts.prev.href}">${opts.prev.label}</a>` : '<span></span>'}
        ${opts.next ? `<a class="btn" href="${opts.next.href}">${opts.next.label}</a>` : '<span></span>'}
      </div>
    </div>`;
  view.innerHTML = html;

  const finish = $('#finish');
  const refreshFinish = () => {
    const all = items.every(x => isLearned(x.mas, x.p, x.m));
    finish.textContent = all ? opts.doneLabel : opts.finishLabel;
    finish.disabled = all;
  };
  const paint = (article, on) => {
    const btn = $('.mark', article);
    btn.setAttribute('aria-pressed', on);
    btn.textContent = on ? 'נלמד ✓' : 'למדתי';
  };
  refreshFinish();

  view.onclick = e => {
    const mark = e.target.closest('.mark');
    if (mark) {
      const article = mark.closest('.mishnah'), x = items[+article.dataset.i];
      const on = !isLearned(x.mas, x.p, x.m);
      setLearned(x.mas, x.p, x.m, on); paint(article, on); refreshFinish();
      return;
    }
    const size = e.target.closest('[data-size]');
    if (size) {
      S.prefs.size = Math.min(1.6, Math.max(0.85, +(S.prefs.size + 0.1 * +size.dataset.size).toFixed(2)));
      save(); applyPrefs();
      return;
    }
    const chip = e.target.closest('[data-layer]');
    if (chip) {
      const layer = chip.dataset.layer;
      S.prefs[layer] = !S.prefs[layer]; save();
      chip.setAttribute('aria-pressed', S.prefs[layer]);
      if (layer === 'bart') view.querySelectorAll('details.bart').forEach(d => { d.open = S.prefs.bart; });
      else view.querySelectorAll('.explain').forEach(d => { d.hidden = !S.prefs.explain; });
      return;
    }
    if (e.target.closest('#finish')) {
      items.forEach((x, i) => { setLearned(x.mas, x.p, x.m, true); paint(view.querySelector(`[data-i="${i}"]`), true); });
      refreshFinish();
    }
  };
  if (opts.focus) { const el = $(`#mishnah-${opts.focus}`); if (el) el.scrollIntoView(); }
}

function renderPerek(mas, p, focus) {
  S.last = { mas: mas.id, p }; save();
  const items = Array.from({ length: mas.c[p - 1] }, (_, i) => ({ mas, p, m: i + 1 }));
  const link = (m, q, label) => ({ href: `#m-${m.id}-${q}`, label });
  const prevMas = MAS[mas.i - 1], nextMas = MAS[mas.i + 1];
  renderReader(items, {
    back: `#t-${mas.id}`, title: `${mas.he}, פרק ${gem(p)}`, sub: `${mas.c[p - 1]} משניות`, focus,
    finishLabel: 'סיימתי את הפרק', doneLabel: 'הפרק נלמד ✓',
    prev: p > 1 ? link(mas, p - 1, 'הפרק הקודם') : prevMas ? link(prevMas, prevMas.c.length, `מסכת ${prevMas.he}`) : null,
    next: p < mas.c.length ? link(mas, p + 1, 'הפרק הבא') : nextMas ? link(nextMas, 1, `מסכת ${nextMas.he}`) : null,
  });
}

function renderDay() {
  const personal = S.plan.type === 'personal';
  const day = dayNum() + (personal ? 0 : dayOffset), date = dayToDate(day);
  const items = personal ? personalPortion().items : yomitFor(day);
  if (!items.length) { location.hash = '#today'; return; }
  const label = portionLabel(items, personal && S.plan.pace === 'perek');
  renderReader(items, {
    back: '#today', title: personal ? 'הלימוד של היום' : 'משנה יומית',
    sub: `${weekday(date)}, ${hebDate(date)}. ${label.title}, ${label.sub}`,
    sections: true, finishLabel: 'סיימתי את הלימוד היומי', doneLabel: 'הלימוד היומי נלמד ✓',
    next: { href: `#m-${items[0].mas.id}-${items[0].p}`, label: 'לפרק המלא' },
  });
}

function renderCatchup() {
  const all = missed(), items = all.slice(0, 20);
  if (!items.length) {
    view.innerHTML = `<div class="state"><p>אין מה להשלים. כל הימים הקודמים נלמדו.</p><a class="btn" href="#today">חזרה להיום</a></div>`;
    return;
  }
  renderReader(items, {
    back: '#today', title: 'השלמות', sub: all.length > items.length ? `${items.length} הראשונות מתוך ${all.length} משניות שנשארו` : `${all.length} משניות מהימים הקודמים`,
    sections: true, finishLabel: 'סיימתי את המשניות האלה', doneLabel: 'המשניות האלה נלמדו ✓',
    next: all.length > items.length ? { href: '#catchup', label: 'להמשך ההשלמות' } : null,
  });
}

/* ---------- progress ---------- */
function renderProgress() {
  const learned = totalLearned(), counts = dayCounts(), { current, best } = streaks();
  let perakim = 0;
  const finished = [];
  for (const mas of MAS) {
    mas.c.forEach((count, i) => { if (perekLearned(mas, i + 1) === count) perakim++; });
    if (masLearned(mas) === mas.total) finished.push({ mas, when: Math.max(...S.learned[mas.id].flat()) });
  }
  finished.sort((a, b) => b.when - a.when);

  // the last 15 weeks, one column per week (Sunday on top), newest week at the end
  const WEEKS = 15, today = dayNum(), first = today - dayToDate(today).getDay() - (WEEKS - 1) * 7;
  let cells = '', active = 0;
  for (let d = first; d < first + WEEKS * 7; d++) {
    const n = counts.get(d - EPOCH + 1) || 0, level = d > today ? 'x' : n === 0 ? 0 : n <= 2 ? 1 : n <= 5 ? 2 : 3;
    if (n) active++;
    cells += `<i data-l="${level}" title="${hebDate(dayToDate(d))}: ${n} משניות"></i>`;
  }

  view.innerHTML = `
    <div class="head"><h1>התקדמות</h1></div>
    <section class="card">
      <p class="lead">${learned ? `למדת ${num(learned)} מתוך ${num(TOTAL)} משניות` : 'עוד לא סימנת משניות שלמדת'}</p>
      <span class="bar big"><i style="width:${(100 * learned / TOTAL).toFixed(2)}%"></i></span>
      <p class="sub">${num(perakim)} פרקים שלמים, ${finished.length === 1 ? 'מסכת אחת שלמה' : `${finished.length} מסכתות שלמות`}</p>
    </section>
    <section class="card">
      <h2>רצף</h2>
      <p>${current ? `${daysLabel(current)} ברצף` : 'אין רצף פעיל כרגע'}${best > current ? `. הרצף הארוך ביותר: ${daysLabel(best)}` : ''}</p>
      <div class="heat" role="img" aria-label="ב־15 השבועות האחרונים למדת ב־${active} ימים">${cells}</div>
      <p class="sub">15 השבועות האחרונים. כל משבצת היא יום, וכהה יותר פירושו יותר משניות.${S.prefs.rest ? ' שבת ויום טוב לא שוברים רצף.' : ''}</p>
    </section>
    <section class="card">
      <h2>לפי סדרים</h2>
      ${SEDARIM.map(seder => {
        const total = seder.m.reduce((s, x) => s + x.total, 0), done = seder.m.reduce((s, x) => s + masLearned(x), 0);
        return `<div class="seder-row"><span>${seder.he}</span><span class="count">${num(done)} מתוך ${num(total)}</span>
          <span class="bar"><i style="width:${(100 * done / total).toFixed(1)}%"></i></span></div>`;
      }).join('')}
    </section>
    <section class="card">
      <h2>סיומים</h2>
      ${finished.length ? `<ul class="plain">${finished.map(f => `<li><a href="#t-${f.mas.id}">מסכת ${f.mas.he}</a><span class="count">${hebDate(dayToDate(codeToDay(f.when)), true)}</span></li>`).join('')}</ul>`
        : '<p class="sub">מסכת שסיימתם תופיע כאן עם תאריך הסיום.</p>'}
    </section>`;
}

/* ---------- settings ---------- */
let installEvent = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; if (location.hash === '#prefs') renderPrefs(); });

function renderPrefs() {
  const personal = S.plan.type === 'personal';
  const scopeOptions = `<option value="shas">כל המשנה</option>` + SEDARIM.map(seder =>
    `<optgroup label="סדר ${seder.he}"><option value="s:${seder.id}">כל סדר ${seder.he}</option>${seder.m.map(mas => `<option value="m:${mas.id}">מסכת ${mas.he}</option>`).join('')}</optgroup>`).join('');
  view.innerHTML = `
    <div class="head"><h1>הגדרות</h1></div>
    <section class="card">
      <h2>תוכנית לימוד</h2>
      <label class="choice"><input type="radio" name="plan" value="yomit"${personal ? '' : ' checked'}>
        <span>משנה יומית<small>שתי משניות ביום, לפי המחזור העולמי שכולם לומדים באותו יום</small></span></label>
      <label class="choice"><input type="radio" name="plan" value="personal"${personal ? ' checked' : ''}>
        <span>קצב אישי<small>בוחרים מה ללמוד ובאיזה קצב, וממשיכים מהמקום שעצרתם</small></span></label>
      <div class="fields"${personal ? '' : ' hidden'}>
        <label>מה ללמוד <select id="scope">${scopeOptions}</select></label>
        <label>קצב <select id="pace">${PACES.map(p => `<option value="${p}">${PACE_LABEL[p]}</option>`).join('')}</select></label>
      </div>
      <label class="choice"><input type="checkbox" id="rest"${S.prefs.rest ? ' checked' : ''}>
        <span>שבת ויום טוב לא שוברים רצף<small>יום כזה בלי סימון לא מאפס את רצף הלימוד</small></span></label>
    </section>
    <section class="card">
      <h2>תצוגה</h2>
      <div class="fields"><label>מראה <select id="theme">
        <option value="auto">לפי המכשיר</option><option value="light">בהיר</option><option value="dark">כהה</option><option value="eink">דיו אלקטרוני (קינדל)</option></select></label></div>
    </section>
    <section class="card">
      <h2>שימוש בלי רשת</h2>
      <p id="offline-status" class="sub"></p>
      <p class="row-actions">
        <button class="btn" id="offline-save" hidden>לשמור את כל המשניות במכשיר</button>
        ${installEvent ? '<button class="btn btn-primary" id="install">להתקין את האפליקציה</button>' : ''}
      </p>
      <p class="sub">להתקנה באייפון: כפתור השיתוף בספארי ואז "הוסף למסך הבית". באנדרואיד: תפריט הדפדפן ואז "התקנת האפליקציה".</p>
    </section>
    <section class="card">
      <h2>גיבוי</h2>
      <p class="sub">ההתקדמות נשמרת רק במכשיר הזה, בלי חשבון ובלי שרת. גיבוי מאפשר להעביר אותה למכשיר אחר או לשחזר אותה אם נתוני הדפדפן נמחקו.</p>
      <p class="row-actions">
        <button class="btn" id="export">לגבות את ההתקדמות</button>
        <button class="btn" id="import">לשחזר מגיבוי</button>
      </p>
      <p class="quiet-action"><button class="link danger" id="reset-all">למחוק את כל ההתקדמות</button></p>
    </section>
    <section class="card">
      <h2>מקורות</h2>
      <p class="sub">נוסח המשנה המנוקד: מהדורת "תורת אמת". פירוש רבי עובדיה מברטנורא: מהדורת "On Your Way". שניהם ברשות הציבור, מתוך מאגר ספריא. ההסברים בעברית פשוטה נכתבו בעזרת בינה מלאכותית ונעזרו גם בביאורו של ד״ר יהושע קולפ למשנה (רישיון CC-BY). הגופנים: פרנק רוהל ליברה וחיבו (רישיון OFL).</p>
      <p class="sub">גרסה ${BUILD}</p>
    </section>`;
  $('#scope').value = S.plan.scope; $('#pace').value = String(S.plan.pace); $('#theme').value = S.prefs.theme;
  paintOffline();

  view.onchange = e => {
    const t = e.target;
    if (t.name === 'plan') { S.plan.type = t.value; S.plan.start = todayCode(); dayOffset = 0; save(); renderPrefs(); }
    else if (t.id === 'scope') { S.plan.scope = t.value; save(); }
    else if (t.id === 'pace') { S.plan.pace = t.value === 'perek' ? 'perek' : +t.value; save(); }
    else if (t.id === 'rest') { S.prefs.rest = t.checked; save(); }
    else if (t.id === 'theme') { S.prefs.theme = t.value; save(); applyPrefs(); }
  };
  view.onclick = e => {
    if (e.target.closest('#export')) openBackup('export');
    else if (e.target.closest('#import')) openBackup('import');
    else if (e.target.closest('#offline-save')) saveForOffline();
    else if (e.target.closest('#install') && installEvent) { installEvent.prompt(); installEvent = null; e.target.closest('#install').hidden = true; }
    else if (e.target.closest('#reset-all')) {
      confirmAction('למחוק את כל ההתקדמות?', `כל ${num(totalLearned())} הסימונים יימחקו מהמכשיר הזה. אי אפשר לבטל את הפעולה, אלא אם יש לכם גיבוי.`, 'למחוק הכול', () => {
        S.learned = {}; S.last = null; save(); toast('כל ההתקדמות נמחקה'); renderPrefs();
      });
    }
  };
}

/* ---------- dialogs ---------- */
document.addEventListener('click', e => { const b = e.target.closest('[data-close]'); if (b) b.closest('dialog').close(); });
const openDialog = d => { try { d.showModal(); } catch { d.setAttribute('open', ''); } };

function celebrate(mas) {
  $('#siyum-title').textContent = `הדרן עלך מסכת ${mas.he}`;
  $('#siyum-sub').textContent = `${mas.c.length} פרקים, ${mas.total} משניות. ${hebDate(new Date(), true)}`;
  openDialog($('#siyum'));
}

function confirmAction(title, text, okLabel, onOk) {
  const d = $('#confirm');
  $('#confirm-title').textContent = title; $('#confirm-text').textContent = text;
  const ok = $('#confirm-ok');
  ok.textContent = okLabel;
  ok.onclick = () => { d.close(); onOk(); };
  openDialog(d);
}

function openBackup(mode) {
  const d = $('#backup'), area = $('#backup-data'), ok = $('#backup-ok'), msg = $('#backup-msg'), file = $('#backup-file');
  msg.textContent = ''; file.value = '';
  if (mode === 'export') {
    const stamp = new Date().toISOString().slice(0, 10);
    const data = JSON.stringify({ app: 'mishnayot', v: 1, exported: stamp, state: S });
    $('#backup-title').textContent = 'גיבוי ההתקדמות';
    $('#backup-text').textContent = 'שמרו את הטקסט הזה במקום בטוח, למשל בהודעה לעצמכם. כדי לשחזר, מדביקים אותו ב"לשחזר מגיבוי".';
    area.value = data; area.readOnly = true;
    $('#backup-file-row').hidden = true;
    ok.textContent = 'להעתיק';
    ok.onclick = async () => {
      try { await navigator.clipboard.writeText(data); msg.textContent = 'הגיבוי הועתק'; }
      catch { area.select(); msg.textContent = 'ההעתקה נחסמה. סמנו את הטקסט והעתיקו אותו ידנית.'; }
      if (!FRAMED) try {   // also offer a file where the browser allows downloads
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
        a.download = `mishnayot-backup-${stamp}.json`; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } catch { /* copy is enough */ }
    };
  } else {
    $('#backup-title').textContent = 'שחזור מגיבוי';
    $('#backup-text').textContent = 'הדביקו כאן את טקסט הגיבוי. השחזור מחליף את ההתקדמות שבמכשיר הזה.';
    area.value = ''; area.readOnly = false;
    $('#backup-file-row').hidden = false;
    file.onchange = async () => { if (file.files[0]) area.value = await file.files[0].text(); };
    ok.textContent = 'לשחזר';
    ok.onclick = () => {
      let parsed;
      try { parsed = JSON.parse(area.value); } catch { parsed = null; }
      if (!parsed || parsed.app !== 'mishnayot' || !parsed.state || typeof parsed.state.learned !== 'object') {
        msg.textContent = 'זה לא גיבוי תקין של האפליקציה. בדקו שהעתקתם את כל הטקסט.';
        return;
      }
      S = normalize(parsed.state); save(); applyPrefs(); d.close();
      toast(`שוחזרו ${num(totalLearned())} משניות`); route();
    };
  }
  openDialog(d);
}

let toastTimer = 0;
function toast(text) {
  const el = $('#toast');
  el.textContent = text; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 5000);
}

/* ---------- offline: the service worker caches what the page fetches; here we fetch everything once ---------- */
const OFFLINE_FLAG = 'mishnayot.offline';
let offline = { state: 'idle', done: 0, total: 0 };
const offlineUrls = () => [...MAS.map(textUrl), ...[...EXPLAINED].map(explainUrl)];

function paintOffline() {
  const el = $('#offline-status'), btn = $('#offline-save');
  if (!el) return;
  const text = {
    unsupported: FRAMED ? 'בתצוגה המקדימה אין שמירה לשימוש בלי רשת. היא פועלת באתר עצמו.' : 'הדפדפן הזה לא תומך בשמירה לשימוש בלי רשת.',
    idle: 'בודק מה כבר שמור במכשיר…',
    running: `שומר את המשניות במכשיר: ${offline.done} מתוך ${offline.total} קבצים`,
    done: 'כל המשניות שמורות במכשיר. אפשר ללמוד גם בלי רשת.',
    failed: `השמירה נעצרה באמצע (${offline.done} מתוך ${offline.total} קבצים). בדקו את החיבור לרשת ונסו שוב.`,
  }[offline.state];
  el.textContent = text;
  btn.hidden = offline.state !== 'failed';
}

async function saveForOffline() {
  if (offline.state === 'running') return;
  const urls = offlineUrls();
  offline = { state: 'running', done: 0, total: urls.length };
  paintOffline();
  try {
    for (const url of urls) {
      if (!(await caches.match(url))) { const res = await fetch(url); if (!res.ok) throw new Error(res.status); }
      offline.done++; paintOffline();
    }
    offline.state = 'done';
    let first = true;
    try { first = !localStorage.getItem(OFFLINE_FLAG); localStorage.setItem(OFFLINE_FLAG, String(urls.length)); } catch { /* ignore */ }
    if (first) toast('כל המשניות שמורות במכשיר. אפשר ללמוד גם בלי רשת.');
  } catch { offline.state = 'failed'; }
  paintOffline();
}

async function startOffline() {
  if (FRAMED || !('serviceWorker' in navigator) || !('caches' in window)) { offline.state = 'unsupported'; paintOffline(); return; }
  try {
    await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    // on the very first visit the worker takes control a moment after it activates
    if (!navigator.serviceWorker.controller) await new Promise(resolve => {
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
      setTimeout(resolve, 4000);
    });
    if (!navigator.serviceWorker.controller) { offline.state = 'failed'; offline.total = offlineUrls().length; paintOffline(); return; }
    setTimeout(saveForOffline, 1200);
  } catch { offline.state = 'unsupported'; paintOffline(); }
}

/* ---------- routing: plain #names only (today, lib, day, catchup, progress, prefs, t-<masechet>, m-<masechet>-<perek>[-<mishnah>]) ---------- */
function applyPrefs(prefs = S.prefs) {
  const root = document.documentElement;
  root.style.setProperty('--rs', prefs.size || 1);
  const theme = ['light', 'dark', 'eink'].includes(prefs.theme) ? prefs.theme : EINK ? 'eink' : '';
  if (theme) root.dataset.theme = theme; else delete root.dataset.theme;
}

function route() {
  const [name, id, p, m] = location.hash.slice(1).split('-');
  const mas = byId.get(id);
  view.onclick = null; view.onchange = null;
  let tab = 'lib';
  if (name === 'lib') renderLibrary();
  else if (name === 't' && mas) renderMasechet(mas);
  else if (name === 'm' && mas && +p >= 1 && +p <= mas.c.length) renderPerek(mas, +p, +m || 0);
  else if (name === 'progress') { tab = 'progress'; renderProgress(); }
  else if (name === 'prefs') { tab = 'prefs'; renderPrefs(); }
  else if (name === 'day') { tab = 'today'; renderDay(); }
  else if (name === 'catchup') { tab = 'today'; renderCatchup(); }
  else { tab = 'today'; if (name !== 'today') dayOffset = 0; renderToday(); }
  document.querySelectorAll('#tabs a').forEach(a => a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (!(name === 'm' && +m)) window.scrollTo(0, 0);
}

async function boot() {
  const saved = readSaved();
  applyPrefs((saved && saved.prefs) || {});   // theme and text size before first paint
  try {
    const res = await fetch('data/index.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    setCatalogue(await res.json());
  } catch {
    view.innerHTML = `<div class="state"><p>רשימת המסכתות לא נטענה. בדקו את החיבור לרשת ונסו שוב.</p><button class="btn" id="retry">לנסות שוב</button></div>`;
    $('#retry').onclick = boot;
    return;
  }
  S = normalize(saved);
  applyPrefs();
  window.addEventListener('hashchange', route);
  route();
  startOffline();
}
boot();
