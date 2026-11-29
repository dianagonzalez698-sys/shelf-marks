// The published site.
//
// Everything in this journal is kept in the browser that created it, which is
// exactly right for a private notebook and exactly wrong for a public page:
// a visitor arriving at dianaslitpicks.com has an empty database, so without
// this module they would be shown the stock template rather than the journal.
//
// So the site ships a copy of the journal as `data/published.json`, and every
// browser is in one of two modes:
//
//   reading mode (the default, and what every visitor gets)
//       The published file is the whole truth. It is read into memory, no
//       database is opened, and storage is switched to read-only so nothing
//       can write. This is also what Diana's phone and iPad show, so they
//       match the desktop rather than whatever stale copy they happen to hold.
//
//   studio mode (the password-protected loopback server on the owner's Mac)
//       The device's own IndexedDB is the truth. Import the private backup
//       once to migrate; the published file never seeds or changes it.
//
// The published pictures are plain files under assets/published/, and the
// paths sit in the very fields the data URLs used to occupy -- so every
// renderer keeps working untouched.

import * as store from './store.js';
import { adoptPublishedData } from './state.js';
import * as theme from './theme.js';
import * as assets from './assets.js';
import * as layout from './layout.js';
import * as canvas from './canvas.js';


const DATA_URL = './data/published.json';

// The public host never enters Studio mode. A separate loopback-only server
// authenticates the owner before serving any private Studio resources.
export async function isOwnerStudio() {
  if (location.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return false;
  try {
    const response = await fetch('/__owner_studio', { cache: 'no-store', credentials: 'same-origin' });
    return response.ok && (await response.json()).studio === true;
  } catch (_) { return false; }
}

let payload = null;
export function published() { return payload; }

/** Fetch the published journal. Returns null when the site has none yet. */
export async function fetchPublished() {
  try {
    // Never the HTTP cache: a stale copy here would show yesterday's journal
    // on a page whose shell had already updated.
    const res = await fetch(DATA_URL, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || data.app !== 'shelf-marks' || data.publicPrivacyVersion !== 1 || !Array.isArray(data.books)) return null;
    payload = data;
    return data;
  } catch (_) {
    return null;    // no published copy, or offline before one was cached
  }
}

/**
 * Show the published journal, in memory only.
 *
 * The design, pictures and arrangements go through the same adoption paths a
 * device backup uses, so a published page is assembled by the same code that
 * has always assembled a restored one.
 */
export async function enterReadingMode(data) {
  store.setReadOnly(true);
  document.body.classList.add('is-public');

  assets.adoptMany(data.assets);
  layout.adoptMany(data.layouts);
  canvas.adoptMany(data.canvas);


  // Published typography and design replace whatever this browser holds --
  // that is the point of a published page, and it is what makes a phone
  // agree with the desktop.
  // Settings-only typography belongs to the private Studio.
  if (data.theme) {
    try { await theme.adoptFromBackup({ ...data.theme, mode: 'light' }, (data.settings && data.settings.year) || data.year, { persist: false }); }
    catch (_) { /* the stylesheet's own defaults still render the page */ }
  }

  await adoptPublishedData(data);
}

