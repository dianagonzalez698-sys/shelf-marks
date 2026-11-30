// Words of the year.
//
// A word you kept meeting — "pantomime" for 2026 — gets a page of its own:
// the word set large, then every book it turned up in with the tally for each.
// The page is built from its layout like every other, so the arrangement is
// yours to change; this file supplies the word it is about.

import { state, allWords, getWord, newWord, saveWord, deleteWord, wordStats, sortedBooks } from './state.js';
import { esc, attr, toast, openSheet, confirmSheet, coverImg, navigate, render } from './ui.js';
import { renderSections } from './sections.js';
import { media, figure } from './media.js';
import * as assets from './assets.js';
import * as layout from './layout.js';

export const WORD_PAGE_ID = 'word';

export function wordPageId(id) { return `word:${id}`; }

/* ----------------------------------------------------------------- index -- */

export function wordsView() {
  const words = allWords();
  return {
    title: 'Words',
    tab: '',
    back: true,
    editorial: true,
    html: `
      <section class="word-cabinet">
        <header class="word-cabinet-head">
          <p class="lit-overline">THE LANGUAGE I KEPT FINDING</p>
          <h1>A collection of <em>words</em></h1>
          <p>Some words follow us from book to book. These are the ones I chose to keep.</p>
          <button class="word-cabinet-add" type="button" id="new-word">✧ &nbsp; Keep another word</button>
        </header>
        ${words.length ? `<div class="word-cabinet-intro"><span>THE LITTLE LEXICON</span><span>${String(words.length).padStart(2,'0')} ENTRIES</span></div><div class="word-cabinet-grid${words.length===1 ? ' is-single' : ''}">${words.map((w,i) => {
          const st = wordStats(w);
          const pic=layout.get(wordPageId(w.id)).find(sec=>sec.type==='word' && sec.picture?.assetId)?.picture;
          const hasPic=pic && assets.src(pic.assetId);
          return `<article class="word-cabinet-entry">
            <a class="word-cabinet-card${hasPic ? ' has-art' : ''}" href="#/word/${encodeURIComponent(w.id)}" aria-label="Open ${attr(w.word || 'Untitled word')}">
              ${hasPic ? `<div class="word-cabinet-art">${figure({...pic, width:100,rotate:0}, {seed:w.id})}</div>` : '<div class="word-cabinet-monogram" aria-hidden="true">❦</div>'}
              <div class="word-cabinet-copy"><span class="word-cabinet-number">${String(i+1).padStart(2,'0')} <span aria-hidden="true">❦</span></span>
              <span class="word-cabinet-word">${esc(w.word || 'Untitled')}</span>
              <span class="word-cabinet-label">${esc(w.label || 'A word worth keeping')}${w.period ? ` · ${esc(w.period)}` : ''}</span>
              ${w.note ? `<span class="word-cabinet-note">${esc(w.note)}</span>` : ''}
              <span class="word-cabinet-foot"><span class="word-feature-count">${st.books}</span> ${st.books === 1 ? 'book containing this word' : 'books containing this word'}</span><span class="word-cabinet-arrow word-feature-link">Explore the books <span aria-hidden="true">↗︎</span></span></div>
            </a>
          </article>`;
        }).join('')}</div>`
        : `<div class="word-cabinet-empty"><span aria-hidden="true">❦</span><h2>A blank page for curious words.</h2>
             <p>Keep the first word that catches your eye, then note every book in which it appears.</p></div>`}
      </section>`,
    onMount(root) {
      const btn = root.querySelector('#new-word');
      if (btn) btn.onclick = () => openWordEditor(null);
    },
  };
}

/* ---------------------------------------------------------------- detail -- */

export function wordDetailView(params) {
  const word = getWord(params.id);
  if (!word) {
    return {
      title: 'Not found',
      back: true,
      html: `<div class="empty"><h3>No such word</h3>
        <a class="btn" href="#/words">All words</a></div>`,
    };
  }

  // Every editorial block on this page is a section in its layout, so what the
  // Layouts editor lists is exactly what renders here.
  const stats = wordStats(word);
  const ctx = { word, stats };

  return {
    title: word.word || 'Word',
    tab: '',
    banner: false,
    editorial: true,
    editPage: wordPageId(word.id),
    back: true,
    actions: '<button class="btn btn-quiet" type="button" id="edit-word">Edit</button>',
    html: renderSections(layout.get(wordPageId(word.id)), ctx),
    onMount(root) {
      const top = document.getElementById('edit-word');
      if (top) top.onclick = () => openWordEditor(word);
      const inline = root.querySelector('#edit-word-inline');
      if (inline) inline.onclick = () => openWordEditor(word);
    },
  };
}

/* ---------------------------------------------------------------- editor -- */

export function openWordEditor(existing) {
  const creating = !existing;
  const word = existing ? { ...existing, entries: [...(existing.entries || [])] } : newWord();
  const counts = new Map((word.entries || []).filter(e=>e.bookId).map((e) => [e.bookId, e.count]));
  const manual = (word.entries || []).filter(e=>!e.bookId && e.title).map(e=>({...e}));

  const bookRows = () => sortedBooks().map((b) => {
    const n = counts.get(b.id) || 0;
    return `<label class="wrow${n ? ' is-on' : ''}" data-book="${attr(b.id)}">
      <span class="wrow-title">${esc(b.title)}</span>
      <span class="wrow-meta">${esc(b.author || '')}</span>
      <input type="checkbox" ${n ? 'checked' : ''} data-count="${attr(b.id)}" aria-label="Include ${attr(b.title)}">
    </label>`;
  }).join('');

  openSheet(`
    <h2>${creating ? 'A word you kept meeting' : 'Edit word'}</h2>
    <div class="field"><label for="w-word">The word</label>
      <input type="text" id="w-word" value="${attr(word.word)}" placeholder="Pantomime"></div>
    <div class="grid-2">
      <div class="field"><label for="w-label">What to call it</label>
        <input type="text" id="w-label" value="${attr(word.label)}" placeholder="Word of the Year"></div>
      <div class="field"><label for="w-period">For</label>
        <input type="text" id="w-period" value="${attr(word.period)}" placeholder="2026"></div>
    </div>
    <div class="field"><label for="w-note">A line underneath</label>
      <textarea id="w-note" rows="2" placeholder="Why it stuck.">${esc(word.note || '')}</textarea></div>

    <p class="form-heading" style="margin-top:1.4rem">Books I found it in</p>
    <p class="small muted" style="margin-top:0">Select each book that contains the word. No need to count individual appearances.</p>
    ${state.books.length
      ? `<label class="visually-hidden" for="w-book-search">Find a book</label><input class="w-book-search" type="search" id="w-book-search" placeholder="Find a book in your library…"><div class="wlist">${bookRows()}</div><p class="small muted" id="w-no-results" hidden>No matching books.</p>`
      : '<p class="hint">No books in your library yet. Add titles directly below.</p>'}

    <p class="form-heading">Add a title without adding it to your library</p>
    <div class="field"><label for="w-manual-title">Book title</label><input id="w-manual-title" type="text"></div>
    <div class="field"><label for="w-manual-author">Author (optional)</label><input id="w-manual-author" type="text"></div>
    <button class="btn" type="button" id="w-manual-add">Add title</button><div id="w-manual-list"></div>
    <div class="btn-row" style="margin-top:1.2rem">
      <button class="btn btn-primary grow" type="button" data-save>Save</button>
      <button class="btn" type="button" data-close>Cancel</button>
    </div>
    ${creating ? '' : '<div class="btn-row" style="margin-top:.6rem"><button class="btn btn-danger btn-block" type="button" data-del>Remove this word</button></div>'}
  `, {
    onMount(sheet, close) {
      const manualList=sheet.querySelector('#w-manual-list');
      const paintManual=()=>{manualList.innerHTML=manual.map((e,i)=>`<div class="btn-row"><span class="grow">${esc(e.title)}${e.author?' — '+esc(e.author):''}</span><button type="button" class="btn btn-quiet" data-manual-remove="${i}">Remove</button></div>`).join('');manualList.querySelectorAll('[data-manual-remove]').forEach(b=>b.onclick=()=>{manual.splice(Number(b.dataset.manualRemove),1);paintManual();});};
      paintManual();
      sheet.querySelector('#w-manual-add').onclick=()=>{const t=sheet.querySelector('#w-manual-title'),a=sheet.querySelector('#w-manual-author');if(!t.value.trim())return;const title=t.value.trim(),author=a.value.trim();if(manual.some(e=>e.title.toLowerCase()===title.toLowerCase()))return;manual.push({title,author,count:1});t.value='';a.value='';paintManual();};
      const searchBooks = sheet.querySelector('#w-book-search');
      if (searchBooks) searchBooks.addEventListener('input', () => {
        const query = searchBooks.value.trim().toLocaleLowerCase();
        let visible = 0;
        sheet.querySelectorAll('.wrow').forEach(row => {
          row.hidden = !!query && !row.textContent.toLocaleLowerCase().includes(query);
          if (!row.hidden) visible++;
        });
        sheet.querySelector('#w-no-results').hidden = visible !== 0;
      });
      sheet.querySelectorAll('[data-count]').forEach((input) => {
        input.addEventListener('input', () => {
          const n = input.checked ? (counts.get(input.dataset.count) || 1) : 0;
          if (n > 0) counts.set(input.dataset.count, n); else counts.delete(input.dataset.count);
          input.closest('.wrow').classList.toggle('is-on', n > 0);
        });
      });

      sheet.querySelector('[data-save]').onclick = async () => {
        const next = {
          ...word,
          word: sheet.querySelector('#w-word').value.trim(),
          label: sheet.querySelector('#w-label').value.trim() || 'Word of the Year',
          period: sheet.querySelector('#w-period').value.trim(),
          note: sheet.querySelector('#w-note').value.trim(),
          entries: [...[...counts].map(([bookId, count]) => ({ bookId, count })), ...manual],
        };
        if (!next.word) { toast('Give it a word first.', 'bad'); return; }
        try {
          const saved = await saveWord(next);
          close();
          toast(creating ? 'Word saved.' : 'Word updated.');
          if (creating) navigate(`/word/${encodeURIComponent(saved.id)}`); else render();
        } catch (_) {
          toast('Could not save that — storage is unavailable.', 'bad');
        }
      };

      const del = sheet.querySelector('[data-del]');
      if (del) {
        del.onclick = async () => {
          const yes = await confirmSheet({
            title: `Remove “${word.word}”?`,
            body: 'The books themselves are untouched.',
            confirm: 'Remove',
            danger: true,
          });
          if (!yes) return;
          try {
            await deleteWord(word.id);
            close();
            toast('Word removed.');
            navigate('/words');
          } catch (_) {
            toast('Could not save that change.', 'bad');
          }
        };
      }
    },
  });
}
