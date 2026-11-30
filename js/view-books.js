// The Library is a collection first; reading goals are a separate lens.
import { state, sortedBooks, saveBook, saveSettings, uid, bookEarned, bookStatus } from './state.js';
import { esc, attr, toast, confirmSheet } from './ui.js';
import * as assets from './assets.js';

export const BOOKS_PAGE_ID = 'books';
export const STATUS = [
  ['all', 'All books'], ['want', 'Want to read'], ['reading', 'Currently reading'],
  ['read', 'Read'], ['dnf', 'Did not finish'],
];
const statusOf = bookStatus;

function filterLink(status, query) {
  const next = {...query};
  if (status === 'all') delete next.shelf; else next.shelf = status;
  const qs = new URLSearchParams(next).toString();
  return `#/books${qs ? `?${qs}` : ''}`;
}

export function booksView(params = {}) {
  const query = params.query || {};
  const customShelves = Array.isArray(state.settings.customShelves) ? state.settings.customShelves : [];
  const shelfChoices = [...STATUS, ...customShelves.map((s) => [`custom:${s.id}`, s.name])];
  const shelf = shelfChoices.some(([s]) => s === query.shelf) ? query.shelf : 'all';
  const activeCustom = shelf.startsWith('custom:') ? customShelves.find(s=>s.id===shelf.slice(7)) : null;
  const search = String(query.search || '').trim().toLowerCase();
  const sort = query.sort === 'title' ? 'title' : 'recent';
  const all = sortedBooks();
  const onShelf = (b, key) => key === 'all' || (key.startsWith('custom:')
    ? (b.shelves || []).includes(key.slice(7)) : statusOf(b) === key);
  const counts = Object.fromEntries(shelfChoices.map(([key]) => [key, all.filter(b => onShelf(b,key)).length]));
  let shown = all.filter((b) => onShelf(b, shelf));
  if (sort === 'title') shown.sort((a,b) => a.title.localeCompare(b.title));
  const initialVisible = shown.filter(b => !search || `${b.title} ${b.author} ${(b.tags || []).join(' ')}`.toLowerCase().includes(search)).length;

  return {
    title: 'My Library', tab: 'books', editorial: true, keepScroll: true,
    html: `<div class="literary-shelf">
      <header class="lit-shelf-header${activeCustom ? ' lit-custom-shelf-header' : ''}"><div><p class="lit-overline">${activeCustom ? 'A PERSONAL COLLECTION' : `THE PERSONAL LIBRARY / ${state.settings.year}`}</p>
        <h1>${activeCustom ? esc(activeCustom.name) : 'My Bookshelf'}</h1><p>${activeCustom ? esc(activeCustom.description || 'A gathering of books, kept together for a reason.') : 'Every book has a place here, whether read, reading, or still waiting.'}</p></div>
        ${activeCustom && assets.src(activeCustom.coverAssetId) ? `<div class="lit-custom-shelf-art"><img src="${attr(assets.src(activeCustom.coverAssetId))}" alt="" loading="lazy"></div>` : ''}
      </header>
      <nav class="lit-shelf-tabs" aria-label="Reading shelves">${shelfChoices.map(([key,label])=>`<a href="${filterLink(key,query)}" ${shelf === key ? 'class="active" aria-current="page"' : ''}>${esc(label)}<span>${counts[key]}</span></a>`).join('')}</nav>
      <div class="lit-shelf-tools">
        <div class="lit-shelf-search-area">
          <form id="shelf-search"><label class="visually-hidden" for="shelf-query">Search books</label><input id="shelf-query" placeholder="Search my books, authors, or tags…" value="${attr(query.search || '')}"><button type="submit" aria-label="Search my Library">⌕</button></form>
          ${search ? `<div class="lit-shelf-search-links"><a class="lit-shelf-clear" href="${filterLink(shelf, {...query, search: ''})}">Clear search ×</a><a class="lit-shelf-search-openlibrary" href="#/add?search=${encodeURIComponent(query.search || '')}">Search Open Library for “${esc(query.search)}”</a></div>` : ''}
        </div>
        <div class="lit-shelf-actions" role="group" aria-label="Library tools">
          <a class="lit-shelf-openlibrary" href="#/add">+ Add books</a>
          <details class="lit-shelf-manage-control" id="shelf-manager"><summary>Manage shelves <span aria-hidden="true">⌄</span></summary>
          <div class="lit-shelf-manage-panel">
            <form id="shelf-create"><label for="shelf-name">New shelf name</label><div><input id="shelf-name" maxlength="45" placeholder="e.g. Cozy mysteries" required><button type="submit">Create shelf</button></div></form>
            ${customShelves.length ? `<div class="lit-shelf-manage-list">${customShelves.map((s)=>`<div><span>${esc(s.name)}</span><button type="button" data-delete-shelf="${attr(s.id)}" aria-label="Remove shelf ${attr(s.name)}">Remove</button></div>`).join('')}</div>` : '<p class="hint">Your own shelves can hold books from any reading status.</p>'}
          </div>
          </details>
        </div>
        <label class="lit-shelf-sort">Sort by <select id="shelf-sort"><option value="recent" ${sort === 'recent' ? 'selected' : ''}>Recently added</option><option value="title" ${sort === 'title' ? 'selected' : ''}>Title A–Z</option></select></label></div>
      <div class="lit-shelf-count"><span>THE CATALOGUE</span><span id="shelf-visible-count" aria-live="polite">${String(initialVisible).padStart(2,'0')} ${initialVisible === 1 ? 'VOLUME' : 'VOLUMES'}</span></div>
      ${shown.length ? `<div class="lit-shelf-grid">${shown.map((b,i)=>`<article class="lit-shelf-book" data-searchable="${attr(`${b.title} ${b.author} ${(b.tags || []).join(' ')}`.toLowerCase())}" ${search && !`${b.title} ${b.author} ${(b.tags || []).join(' ')}`.toLowerCase().includes(search) ? 'hidden' : ''}>
        <div class="lit-shelf-folio"><span>№ ${String(i + 1).padStart(2,'0')}</span><span class="reading-status status-${attr(statusOf(b))}" data-book-folio-status="${attr(b.id)}">${esc(statusOf(b) === 'read' ? 'FINISHED' : statusOf(b) === 'reading' ? 'IN PROGRESS' : statusOf(b) === 'dnf' ? 'SET ASIDE' : 'TO BE READ')}</span></div>
        <a href="#/book/${encodeURIComponent(b.id)}" class="lit-shelf-cover">${assets.src(b.customCoverAssetId) || b.coverUrl ? `<img src="${attr(assets.src(b.customCoverAssetId) || b.coverUrl)}" alt="Cover of ${attr(b.title)}" loading="lazy">` : `<span>${esc(b.title.slice(0,1))}</span>`}</a>
        <div class="lit-shelf-info">
          <div class="lit-shelf-bibliography"><a href="#/book/${encodeURIComponent(b.id)}"><h2>${esc(b.title)}</h2></a><p>${esc(b.author || 'Author unknown')}</p></div>
          ${bookEarned(b.id)?'<span class="reading-status status-earned shelf-earned-label">✦ Bookmark earned</span>':''}<div class="lit-shelf-controls">
            <label class="visually-hidden" for="shelf-status-${attr(b.id)}">Reading status for ${esc(b.title)}</label>
            <select id="shelf-status-${attr(b.id)}" class="lit-shelf-status reading-status status-${attr(statusOf(b))}" data-book-status="${attr(b.id)}">${STATUS.filter(([s])=>s !== 'all').map(([s,label])=>`<option value="${s}" ${statusOf(b) === s ? 'selected' : ''}>${label}</option>`).join('')}</select>
            ${customShelves.length ? `<details class="lit-book-shelves"><summary>Personal shelves ${(b.shelves || []).filter(id=>customShelves.some(s=>s.id===id)).length ? `· ${(b.shelves || []).filter(id=>customShelves.some(s=>s.id===id)).length}` : ''}</summary>
              ${customShelves.map((s)=>`<label><input type="checkbox" data-book-shelf="${attr(b.id)}" value="${attr(s.id)}" ${(b.shelves || []).includes(s.id) ? 'checked' : ''}>${esc(s.name)}</label>`).join('')}
            </details>` : ''}
          </div>
        </div></article>`).join('')}</div><div class="lit-empty-shelf" id="shelf-live-empty" ${initialVisible ? 'hidden' : ''}><span>Ⅰ &nbsp; Ⅱ &nbsp; Ⅲ</span><p>No books matched that search.</p></div>` : `<div class="lit-empty-shelf"><span>Ⅰ &nbsp; Ⅱ &nbsp; Ⅲ</span><p>A lovely shelf waiting to be filled.</p></div>`}
    </div>`,
    onMount(root) {
      // Keep the reader's exact shelf, search, and sort context when opening a journal.
      root.querySelectorAll('a[href^="#/book/"]').forEach(link => {
        link.addEventListener('click', () => {
          try { sessionStorage.setItem('dlp:last-library-view', location.hash); } catch (_) { /* optional */ }
        });
      });
      const form = root.querySelector('#shelf-search');
      const searchInput = root.querySelector('#shelf-query');
      const bookCards = [...root.querySelectorAll('.lit-shelf-book')];
      const visibleCount = root.querySelector('#shelf-visible-count');
      const liveEmpty = root.querySelector('#shelf-live-empty');
      const filterAsYouType = () => {
        const phrase = searchInput.value.trim().toLowerCase();
        let visible = 0;
        bookCards.forEach(card => {
          card.hidden = !!phrase && !card.dataset.searchable.includes(phrase);
          if (!card.hidden) visible++;
        });
        if (liveEmpty) liveEmpty.hidden = visible !== 0;
        if (visibleCount && bookCards.length) visibleCount.textContent = `${String(visible).padStart(2, '0')} ${visible === 1 ? 'VOLUME' : 'VOLUMES'}`;
      };
      searchInput.addEventListener('input', filterAsYouType);
      searchInput.addEventListener('keydown', event => {
        if (event.key === 'Escape' && searchInput.value) {
          searchInput.value = '';
          filterAsYouType();
          event.preventDefault();
        }
      });
      const publicView = document.body.classList.contains('is-public');
      const shelfManager = root.querySelector('#shelf-manager');
      if (!publicView) {
      root.addEventListener('pointerdown', (event) => {
        if (shelfManager.open && !shelfManager.contains(event.target)) shelfManager.open = false;
      });
      shelfManager.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') { shelfManager.open = false; shelfManager.querySelector('summary').focus(); }
      });
      }
      const move = (patch) => {
        const next = {...query,...patch};
        Object.keys(next).forEach(k => { if (!next[k]) delete next[k]; });
        const qs = new URLSearchParams(next).toString();
        location.hash = `#/books${qs ? `?${qs}` : ''}`;
      };
      form.onsubmit = (e) => { e.preventDefault(); move({search:root.querySelector('#shelf-query').value.trim()}); };
      root.querySelector('#shelf-sort').onchange = (e) => move({sort:e.target.value === 'recent' ? '' : 'title'});
      if (publicView) return;
      root.querySelectorAll('[data-book-status]').forEach(select => {
        select.onchange = async () => {
          const book = state.books.find(b => b.id === select.dataset.bookStatus);
          if (!book) return;
          try {
            await saveBook({...book,status:select.value,
              previousFinishDate: select.value === 'read' ? (book.previousFinishDate || '') : (book.dateFinished || book.previousFinishDate || ''),
              dateFinished: select.value === 'read' ? (book.dateFinished || book.previousFinishDate || '') : ''});
            const folio = root.querySelectorAll('[data-book-folio-status]');
            const label=[...folio].find(node=>node.dataset.bookFolioStatus===book.id);
            for(const node of [label,select])if(node){node.classList.remove('status-read','status-want','status-reading','status-dnf');node.classList.add('status-'+select.value);}
            [...folio].find(node => node.dataset.bookFolioStatus === book.id)?.replaceChildren(document.createTextNode({read:'FINISHED',reading:'IN PROGRESS',dnf:'SET ASIDE',want:'TO BE READ'}[select.value] || 'TO BE READ'));
            toast('Shelf updated.', 'good');
          } catch (_) { toast('Could not update this book.', 'bad'); }
        };
      });
      root.querySelector('#shelf-create').onsubmit = async (e) => {
        e.preventDefault();
        const name = root.querySelector('#shelf-name').value.trim();
        if (!name) return;
        if (customShelves.some(s=>s.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
          toast('That shelf already exists.', 'bad'); return;
        }
        try {
          await saveSettings({ customShelves: [...customShelves, { id: uid('shelf'), name }] });
          toast(`“${name}” shelf created.`, 'good');
        } catch (_) { toast('Could not create the shelf.', 'bad'); }
      };
      root.querySelectorAll('[data-delete-shelf]').forEach(button => {
        button.onclick = async () => {
          const s = customShelves.find(x=>x.id===button.dataset.deleteShelf);
          if (!s) return;
          if (!await confirmSheet({title:`Remove “${s.name}”?`,body:'Books stay in your library and keep their reading statuses. Only this personal shelf is removed.',confirm:'Remove shelf',danger:true})) return;
          await saveSettings({customShelves:customShelves.filter(x=>x.id!==s.id)});
          if (shelf === `custom:${s.id}`) location.hash = '#/books';
        };
      });
      root.querySelectorAll('[data-book-shelf]').forEach(box => {
        box.onchange = async () => {
          const book = state.books.find(b=>b.id===box.dataset.bookShelf);
          if (!book) return;
          const shelves = new Set(book.shelves || []);
          if (box.checked) shelves.add(box.value); else shelves.delete(box.value);
          try { await saveBook({...book,shelves:[...shelves]}); }
          catch (_) { box.checked = !box.checked; toast('Could not update this shelf.', 'bad'); }
        };
      });
    },
  };
}
