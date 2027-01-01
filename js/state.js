// App state: loads everything out of IndexedDB once, keeps it in memory, and
// writes through on every change. Views read from `state` and re-render on the
// 'change' event.

import * as store from './store.js';
import { PRESET_CHALLENGES, DEFAULT_SETTINGS } from './config.js';
import { earnedBookmarks, bookmarkCatalog, evaluate, allBookmarkIds } from './rules.js?v=152';
import { quarters, inPeriod, yearPeriod } from './periods.js';

export const state = {
  ready: false,
  books: [],
  settings: { ...DEFAULT_SETTINGS },
  challengeRecords: [], // overrides for presets + custom challenges
  unlocks: [],
  images: new Map(),    // bookmarkId -> { id, dataUrl, updatedAt }
  words: [],            // words of the year, with where you met them
  storageError: null,
};

const bus = new EventTarget();

export function onChange(fn) {
  const handler = () => fn();
  bus.addEventListener('change', handler);
  return () => bus.removeEventListener('change', handler);
}

export function emitChange() {
  bus.dispatchEvent(new Event('change'));
}

export function uid(prefix) {
  const rand = (crypto && crypto.randomUUID)
    ? crypto.randomUUID().split('-')[0] + crypto.randomUUID().split('-')[1]
    : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function nowISO() {
  return new Date().toISOString();
}

export async function load() {
  store.onStorageError((err) => {
    state.storageError = err;
    emitChange();
  });

  const [books, settingsRow, challengeRecords, unlocks, images, words] = await Promise.all([
    store.getAll('books'),
    store.get('settings', 'settings'),
    store.getAll('challenges'),
    store.getAll('unlocks'),
    store.getAll('images'),
    store.getAll('words'),
  ]);

  state.books = books.filter((b) => b && b.id && !b.deleted);
  state.settings = { ...DEFAULT_SETTINGS, ...(settingsRow || {}), id: 'settings' };
  state.settings.quarterGoals = {
    ...DEFAULT_SETTINGS.quarterGoals,
    ...((settingsRow && settingsRow.quarterGoals) || {}),
  };
  state.challengeRecords = challengeRecords.filter((c) => c && c.id);
  state.unlocks = unlocks.filter((u) => u && u.id);
  state.images = new Map(images.filter((i) => i && i.id).map((i) => [i.id, i]));
  state.words = words.filter((w) => w && w.id && !w.deleted);
  state.ready = true;
  // Repair the owner's explicitly reported test completion once, without
  // promoting unrelated to-read or reread records with historical dates.
  const testBook=state.books.find(b=>b.id==='bk_mwfjqjhg_02740ebb9d7a' && b.status==='want' && !b.dateFinished && b.previousFinishDate==='2027-01-01' && !b.completionStatusRepaired);
  if(testBook){
    const repaired={...testBook,status:'read',dateFinished:testBook.previousFinishDate,completionStatusRepaired:true,updatedAt:nowISO()};
    await store.put('books',repaired);
    state.books=state.books.map(b=>b.id===repaired.id?repaired:b);
  }
  // Owner reported this specific completed reading was a re-read.
  // Repair only that dated record, once; preserve later explicit edits.
  const ackroyd = state.books.find(b => b.id === 'bk_mx2nqbx1_1ca70fc845bc' && b.status === 'read' && b.dateFinished === '2027-04-01' && !b.isReread && !b.rereadClassificationRepaired);
  if (ackroyd) {
    const repaired = {...ackroyd,isReread:true,rereadClassificationRepaired:true,updatedAt:nowISO()};
    await store.put('books',repaired);
    state.books = state.books.map(b=>b.id===repaired.id?repaired:b);
  }
  await syncUnlocks();
  emitChange();
}

/**
 * Fill state from the published site content instead of from this device.
 *
 * The public site has no database to read: the journal arrives as one JSON
 * file and lives only in memory for as long as the tab is open. Going through
 * the same shapes `load()` produces means every view, every tally and every
 * derived figure behaves identically -- the only difference is where the rows
 * came from.
 */
export async function adoptPublishedData(payload) {
  const data = payload || {};
  state.books = (data.books || []).filter((b) => b && b.id && !b.deleted);
  state.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}), id: 'settings' };
  state.settings.quarterGoals = {
    ...DEFAULT_SETTINGS.quarterGoals,
    ...((data.settings && data.settings.quarterGoals) || {}),
  };
  state.challengeRecords = (data.challenges || []).filter((c) => c && c.id);
  state.unlocks = (data.unlocks || []).filter((u) => u && u.id);
  state.images = new Map((data.images || []).filter((i) => i && i.id).map((i) => [i.id, i]));
  state.words = (data.words || []).filter((w) => w && w.id && !w.deleted);
  // A visitor has no storage to fail, so any banner left over from a probe
  // would only be noise on a page they cannot change anyway.
  state.storageError = null;
  state.ready = true;

  // Bookmarks are earned, not stored: a backup can legitimately carry an
  // empty unlocks list because the records are recomputed from the books on
  // every boot. Running the same derivation here is what keeps the published
  // archive identical to the one on the device that published it -- skip it
  // and a visitor sees an empty collection. The writes it attempts are
  // refused by the read-only store, so this stays in memory.
  await syncUnlocks();
  emitChange();
}

/** True when this browser holds no journal of its own yet. */
export async function isDatabaseEmpty() {
  const [books, assets, layouts, words, notes] = await Promise.all([
    store.getAll('books'),
    store.getAll('assets'),
    store.getAll('layouts'),
    store.getAll('words'),
    store.getAll('notebook'),
  ]);
  return !books.length && !assets.length && !layouts.length && !words.length && !notes.length;
}

/* ---------------------------------------------------------------- books ---- */

export function sortedBooks() {
  return [...state.books].sort((a, b) => {
    const d = (b.dateFinished || '').localeCompare(a.dateFinished || '');
    return d !== 0 ? d : (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

export function getBook(id) {
  return state.books.find((b) => b.id === id) || null;
}

export function newBook(fields = {}) {
  return {
    id: uid('bk'),
    title: '',
    author: '',
    authors: [],
    pages: null,
    coverUrl: null,
    coverId: null,
    olKey: null,
    firstPublishYear: null,
    subjects: [],
    dateFinished: '',
    status: 'want', // want | reading | read | dnf; older entries infer read from finish date
    dateStarted: null,
    format: '',
    isClassic: false,
    isReread: false,
    isTbr: false,
    series: null,
    tags: [],
    shelves: [], // optional personal collections; independent of reading status
    notes: '',
    rating: null,
    review: '',
    favoriteQuote: '',
    createdAt: nowISO(),
    updatedAt: nowISO(),
    ...fields,
  };
}

export function bookStatus(book) { return book.status || (book.dateFinished ? 'read' : 'want'); }
export function bookEarned(bookId, challengeId=null) { const ids=challengeId ? new Set(bookmarkCatalog(allChallenges().filter(c=>c.id===challengeId)).keys()) : null; return state.unlocks.some(u=>(!ids||ids.has(u.id))&&(u.bookId===bookId||u.bookIds?.includes(bookId))); }
export async function saveBook(book) {
  const record = { ...book, status: book.status || (book.dateFinished ? 'read' : 'want'), updatedAt: nowISO() };
  if (!record.createdAt) record.createdAt = record.updatedAt;
  await store.put('books', record);
  const i = state.books.findIndex((b) => b.id === record.id);
  if (i >= 0) state.books[i] = record; else state.books.push(record);
  const unlocked = await syncUnlocks();
  emitChange();
  return { book: record, unlocked };
}

export async function deleteBook(id) {
  await store.remove('books', id);
  state.books = state.books.filter((b) => b.id !== id);
  emitChange();
}

/* ---------------------------------------------------------------- words ---- */
//
// A word you kept meeting — "pantomime" for 2026 — and the books you met it
// in. Occurrences are counted per book, because the interesting question is
// not only how many books carried the word but which one was steeped in it.

export function allWords() {
  return [...state.words].sort((a, b) => String(b.period || '').localeCompare(String(a.period || ''))
    || String(a.word || '').localeCompare(String(b.word || '')));
}

export function getWord(id) {
  return state.words.find((w) => w.id === id) || null;
}

export function newWord(fields = {}) {
  return {
    id: uid('word'),
    word: '',
    label: 'Word of the Year',
    period: String(state.settings.year),
    note: '',
    image: null,
    entries: [],          // [{ bookId, count }]
    createdAt: nowISO(),
    updatedAt: nowISO(),
    ...fields,
  };
}

export async function saveWord(word) {
  const record = { ...word, updatedAt: nowISO() };
  if (!record.createdAt) record.createdAt = record.updatedAt;
  record.entries = (record.entries || [])
    .filter((e) => e && (e.bookId || String(e.title || '').trim()))
    .map((e) => e.bookId ? ({ bookId: e.bookId, count: Math.max(0, Number(e.count) || 0) }) : ({ title: String(e.title || '').trim(), author: String(e.author || '').trim(), count: 1 }))
    .filter((e) => e.count > 0);
  await store.put('words', record);
  const i = state.words.findIndex((w) => w.id === record.id);
  if (i >= 0) state.words[i] = record; else state.words.push(record);
  emitChange();
  return record;
}

export async function deleteWord(id) {
  await store.remove('words', id);
  state.words = state.words.filter((w) => w.id !== id);
  emitChange();
}

/**
 * What the word did across the year.
 *
 * Entries point at books by id, and a book can be deleted after the fact, so
 * every reader of this resolves the book and drops what no longer exists
 * rather than rendering a blank row.
 */
export function wordStats(word) {
  const seen = new Set();
  const rows = ((word && word.entries) || [])
    .map((e) => ({ ...e, book: e.bookId ? getBook(e.bookId) : e.title ? {title:e.title,author:e.author||''} : null }))
    .filter((r) => { if(!r.book)return false; const key=String(r.book.title||'').trim().toLowerCase(); if(seen.has(key))return false;seen.add(key);return true; })
    .sort((a, b) => b.count - a.count
      || String(a.book.title || '').localeCompare(String(b.book.title || '')));

  const total = rows.reduce((n, r) => n + r.count, 0);
  const top = rows[0] || null;
  const thisYear = rows.filter((r) => inPeriod(r.book.dateFinished, yearPeriod(state.settings.year)));
  return {
    rows,
    books: rows.length,
    total,
    top,
    mostIn: top ? top.book : null,
    mostCount: top ? top.count : 0,
    average: rows.length ? Math.round((total / rows.length) * 10) / 10 : 0,
    booksThisYear: thisYear.length,
    share: state.books.length ? Math.round((rows.length / state.books.length) * 100) : 0,
  };
}

/* ------------------------------------------------------------- settings ---- */

export async function saveSettings(patch) {
  const next = { ...state.settings, ...patch, id: 'settings', updatedAt: nowISO() };
  next.quarterGoals = { ...state.settings.quarterGoals, ...(patch.quarterGoals || {}) };
  await store.put('settings', next);
  state.settings = next;
  await syncUnlocks();
  emitChange();
  return next;
}

/* ----------------------------------------------------------- challenges ---- */

function mergeChallenge(preset, override) {
  const merged = { ...preset, ...override };
  merged.filter = override.filter ? { ...override.filter } : { ...preset.filter };
  merged.window = override.window ? { ...override.window } : { ...preset.window };
  if (preset.bookmarks && !override.bookmarks) merged.bookmarks = preset.bookmarks;
  merged.preset = true;
  return merged;
}

export function allChallenges() {
  const overrides = new Map(state.challengeRecords.map((r) => [r.id, r]));
  const out = [];
  for (const preset of PRESET_CHALLENGES) {
    const o = overrides.get(preset.id);
    if (o && o.archived) continue;
    out.push(o ? mergeChallenge(preset, o) : { ...preset });
  }
  for (const rec of state.challengeRecords) {
    if (rec.custom && !rec.archived) out.push({ ...rec });
  }
  return out;
}

export function getChallenge(id) {
  return allChallenges().find((c) => c.id === id) || null;
}

// Persist an override for a preset, or a whole custom challenge.
export async function saveChallenge(partial) {
  const existing = state.challengeRecords.find((r) => r.id === partial.id);
  const record = { ...(existing || {}), ...partial, updatedAt: nowISO() };
  await store.put('challenges', record);
  const i = state.challengeRecords.findIndex((r) => r.id === record.id);
  if (i >= 0) state.challengeRecords[i] = record; else state.challengeRecords.push(record);
  const unlocked = await syncUnlocks();
  emitChange();
  return { challenge: getChallenge(record.id), unlocked };
}

export async function archiveChallenge(id) {
  return saveChallenge({ id, archived: true });
}

/* -------------------------------------------------------------- unlocks ---- */

export function unlockMap() {
  return new Map(state.unlocks.map((u) => [u.id, u]));
}

/**
 * Grant an unlock record for every bookmark the current books have earned.
 * Unlocks are append-only history, so deleting a book never silently takes a
 * bookmark away — Settings has a "Re-check unlocks" action for that.
 * Returns the bookmark ids newly unlocked by this call.
 */
export async function syncUnlocks() {
  const challenges = allChallenges();
  const earned = earnedWithGrand();
  const have = unlockMap();
  const fresh = [];
  const repaired = [];
  const historical = earnedBookmarks(challenges,state.books.map(b=>!b.dateFinished&&b.previousFinishDate?{...b,dateFinished:b.previousFinishDate}:b));
  for(const u of state.unlocks){
    if(u.bookIds?.length || u.bookId)continue;
    const info=earned.get(u.id)||historical.get(u.id);
    if(info?.bookIds?.length)repaired.push({...u,bookIds:info.bookIds,updatedAt:nowISO()});
  }
  earned.forEach((info, id) => {
    if (have.has(id)) return;
    fresh.push({
      id,
      challengeId: info.challengeId,
      periodKey: info.periodKey || null,
      bookIds: info.bookIds || [],
      unlockedAt: nowISO(),
      updatedAt: nowISO(),
    });
  });

  if (fresh.length || repaired.length) {
    await store.putMany('unlocks', [...fresh,...repaired]);
    const replacements=new Map(repaired.map(u=>[u.id,u]));
    state.unlocks=state.unlocks.map(u=>replacements.get(u.id)||u).concat(fresh);
  }
  return fresh.map((f) => f.id);
}

// Drop unlock records that the current books no longer justify.
export async function pruneUnlocks() {
  const earned = earnedWithGrand();
  const stale = state.unlocks.filter((u) => !earned.has(u.id));
  for (const u of stale) {
    await store.remove('unlocks', u.id);
  }
  state.unlocks = state.unlocks.filter((u) => earned.has(u.id));
  emitChange();
  return stale.length;
}

/* --------------------------------------------------------------- images ---- */

export async function saveBookmarkImage(bookmarkId, dataUrl) {
  const record = { id: bookmarkId, dataUrl, updatedAt: nowISO() };
  await store.put('images', record);
  state.images.set(bookmarkId, record);
  emitChange();
  return record;
}

export async function deleteBookmarkImage(bookmarkId) {
  await store.remove('images', bookmarkId);
  state.images.delete(bookmarkId);
  emitChange();
}

/* --------------------------------------------------------- derived data ---- */

export function booksInPeriod(p) {
  return state.books.filter((b) => inPeriod(b.dateFinished, p));
}

export function annualProgress() {
  const year = state.settings.year;
  const p = yearPeriod(year);
  const read = booksInPeriod(p).length;
  const goal = Math.max(0, Number(state.settings.annualGoal) || 0);
  return {
    period: p,
    read,
    goal,
    pct: goal ? Math.round((read / goal) * 100) : 0,
    remaining: Math.max(0, goal - read),
  };
}

export function quarterProgress(q) {
  const read = booksInPeriod(q).length;
  const goal = Math.max(0, Number(state.settings.quarterGoals[q.key]) || 0);
  return {
    period: q,
    read,
    goal,
    pct: goal ? Math.round((read / goal) * 100) : 0,
    remaining: Math.max(0, goal - read),
  };
}

export function allQuarterProgress() {
  return quarters(state.settings.year).map(quarterProgress);
}

export function nonfictionProgress() {
  const books = booksInPeriod(yearPeriod(state.settings.year));
  const total = books.length;
  const nonfiction = books.filter((b) => b.format === 'nonfiction').length;
  const targetPct = Math.min(100, Math.max(0, Number(state.settings.nonfictionTargetPct) || 0));
  const actualPct = total ? Math.round((nonfiction / total) * 100) : 0;
  const t = targetPct / 100;
  // How many more nonfiction books would bring the share up to target.
  let needed = 0;
  if (t > 0 && t < 1) needed = Math.max(0, Math.ceil((t * total - nonfiction) / (1 - t)));
  else if (t >= 1) needed = Math.max(0, total - nonfiction);
  return {
    total,
    nonfiction,
    fiction: total - nonfiction,
    targetPct,
    actualPct,
    pct: targetPct ? Math.round((actualPct / targetPct) * 100) : 0,
    needed,
    onTrack: actualPct >= targetPct,
  };
}

// Grand achievements are a separate collection, never a challenge that can count itself.
export function grandAchievements() {
  const year = Number(state.settings.year);
  const books = booksInPeriod(yearPeriod(year));
  const annual = annualProgress();
  const qs = allQuarterProgress();
  const nf = nonfictionProgress();
  const challenges = allChallenges().filter(c => Number(c.window?.year || year) === year);
  const results = challenges.map(c => evaluate(c, state.books));
  const complete = results.filter(r => r.complete).length;
  const quarterCount = qs.filter(q => q.goal > 0 && q.read >= q.goal).length;
  const group = 'grand-achievements-' + year;
  const make = (key,title,requirement,done) => ({id:group+'-'+key,challengeId:group,challengeName:'Grand Achievements',title,requirement,done,bonus:true,periodKey:key});
  return [
    make('finale','The Grand Finale',`Complete every reading challenge in ${year}. ${complete} of ${results.length} complete.`,results.length > 0 && complete === results.length),
    make('annual','The Great Eighty',`Reach your annual goal of ${annual.goal} books. ${annual.read} read.`,annual.goal > 0 && annual.read >= annual.goal),
    make('quarters','All Four Seasons',`Meet all four quarterly reading goals. ${quarterCount} of 4 complete.`,quarterCount === 4),
    make('nonfiction','A Curious Mind',`Finish the year at or above ${nf.targetPct}% nonfiction after reaching your annual goal. ${nf.actualPct}% so far.`,annual.goal > 0 && annual.read >= annual.goal && nf.targetPct > 0 && books.length > 0 && nf.nonfiction * 100 >= nf.targetPct * books.length),
  ];
}
function earnedWithGrand() {
  const challenges = allChallenges();
  const out = earnedBookmarks(challenges,state.books);

  // Recurring challenge unlocks are append-only history. If every period
  // bookmark has already been earned, the complete-set bonus must remain
  // earned even if a book's finish date is later edited into another period.
  const have = unlockMap();
  challenges.forEach((challenge) => {
    if (!challenge.bonusBookmark) return;
    const periodIds = allBookmarkIds(challenge).filter(id => id !== challenge.bonusBookmark);
    if (periodIds.length && periodIds.every(id => have.has(id))) {
      out.set(challenge.bonusBookmark, {
        challengeId: challenge.id,
        periodKey: 'all',
        bookIds: periodIds.flatMap(id => {
          const unlock = have.get(id);
          return unlock?.bookIds?.length ? unlock.bookIds : unlock?.bookId ? [unlock.bookId] : [];
        }),
      });
    }
  });

  for (const a of grandAchievements()) if(a.done) out.set(a.id,{challengeId:a.challengeId,periodKey:a.periodKey,bookIds:[]});
  return out;
}

export function bookmarkStats() {
  const catalog = bookmarkCatalog(allChallenges());
  for (const a of grandAchievements()) catalog.set(a.id,a);
  const have = unlockMap();
  let collected = 0;
  catalog.forEach((_, id) => { if (have.has(id)) collected += 1; });
  return { collected, total: catalog.size, catalog, have };
}

export function knownSeries() {
  const set = new Set();
  state.books.forEach((b) => { if (b.series) set.add(b.series); });
  return [...set].sort((a, b) => a.localeCompare(b));
}

export function knownTags() {
  const set = new Set();
  state.books.forEach((b) => (b.tags || []).forEach((t) => set.add(t)));
  return [...set].sort((a, b) => a.localeCompare(b));
}
