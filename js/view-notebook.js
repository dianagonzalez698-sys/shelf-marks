import * as notebook from './notebook.js';
import { state } from './state.js';
import { esc, attr, navigate, toast } from './ui.js';
import { bookDecorMarkup, mountBookDecor } from './book-decor.js';
import * as assets from './assets.js';
import * as layout from './layout.js';
import { renderSections } from './sections.js';

const excerpt = (value, limit = 190) => String(value || '').replace(/\s+/g, ' ').slice(0, limit);
const kindLabel = (kind) => notebook.KINDS.find(x => x[0] === kind)?.[1] || 'Journal entry';
const dateLabel = (s) => s ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(s)) ? `${s}T12:00:00` : s).toLocaleDateString(undefined, {month:'long', day:'numeric', year:'numeric'}) : '';\nconst localDateInputValue = (date = new Date()) => { const year = date.getFullYear(); const month = String(date.getMonth() + 1).padStart(2, '0'); const day = String(date.getDate()).padStart(2, '0'); return `${year}-${month}-${day}`; };
const bookName = (id) => state.books.find(b => b.id === id)?.title || '';
const CARD_PAPERS = [['default','Original paper'],['ivory','Soft ivory'],['rose','Blush parchment'],['sage','Muted sage'],['blue','Pale blue'],['plain','No texture']];
const cardPaperStyle = (entry) => {
  const image = assets.src(entry.cardBackgroundAssetId);
  return image ? `background-image:url('${image}');background-size:cover;background-position:center` : '';
};

export function notebookView() {
  const entries = notebook.list();
  return {
    title: 'The Notebook', tab: 'notebook', fab: false,
    editPage: 'notebook',
    html: `<div class="literary-notebook">
      <header class="lit-page-heading"><p class="lit-overline">THE WRITING DESK / ${state.settings.year}</p>
        <h1>The Notebook</h1>
      </header>
      <div class="lit-notebook-workspace">
        <aside class="lit-notebook-sidebar" aria-label="Notebook navigation">
          <div class="lit-notebook-sidebar-heading"><span class="lit-overline">THE WRITING DESK</span><h2>My Notebook</h2></div>
          <a class="lit-notebook-new-entry" href="#/notebook/new">＋ New entry</a>
          <nav class="lit-notebook-filters" aria-label="Filter entries">
            <button type="button" class="is-active" data-kind-filter="all"><span>All entries</span><span>${entries.length}</span></button>
            <button type="button" data-kind-filter="favorites"><span>Favorites</span><span>${entries.filter(e=>e.favorite).length}</span></button>
            ${notebook.KINDS.map(([key,label]) => `<button type="button" data-kind-filter="${attr(key)}"><span>${esc(label)}</span><span>${entries.filter(e=>e.kind===key).length}</span></button>`).join('')}
          </nav>
          <label class="lit-notebook-search"><span class="visually-hidden">Search notebook</span><input type="search" data-notebook-search placeholder="Search notebook…" autocomplete="off"></label>
        </aside>
        <section class="lit-notebook-archive" aria-label="Notebook entries">
          <div class="lit-notebook-index"><span>THE ARCHIVE</span><span data-notebook-result-count>${entries.length} ${entries.length === 1 ? 'ENTRY' : 'ENTRIES'}</span></div>
          ${entries.length ? `<details class="lit-card-design"><summary>Customize card backgrounds</summary><p>Choose a paper color, or use an image from your artwork library. Each entry can have its own background.</p><div class="lit-card-design-list">${entries.map(e => `<label>${esc(e.title || 'Untitled entry')}<select data-card-paper="${attr(e.id)}">${CARD_PAPERS.map(([value,name]) => `<option value="${value}" ${e.cardPaper === value ? 'selected' : ''}>${name}</option>`).join('')}</select><select data-card-asset="${attr(e.id)}"><option value="">No background image</option>${assets.list().map(a => `<option value="${attr(a.id)}" ${e.cardBackgroundAssetId === a.id ? 'selected' : ''}>${esc(a.name || 'Untitled image')}</option>`).join('')}</select><span class="lit-card-upload">Or upload <input type="file" accept="image/*" data-card-upload="${attr(e.id)}"></span></label>`).join('')}</div></details>` : ''}
          ${entries.length ? `<div class="lit-writing-grid">${entries.map((e,i) => `
            <div class="lit-writing-card-wrap" data-card-wrap data-kind="${attr(e.kind)}" data-favorite="${e.favorite ? 'true' : 'false'}" data-search-text="${attr([e.title,e.body,kindLabel(e.kind),bookName(e.bookId),e.entryDate].join(' ').toLowerCase())}">
              <a class="lit-writing-card" data-card-id="${attr(e.id)}" data-card-paper-tone="${attr(e.cardPaper || 'default')}" style="${attr(cardPaperStyle(e))}" href="#/notebook/${encodeURIComponent(e.id)}">
                <span class="lit-entry-number">${String(i+1).padStart(2,'0')} / ${esc(kindLabel(e.kind))}</span>
                <h2>${esc(e.title || 'Untitled entry')}</h2>
                <p>${esc(excerpt(e.body))}${e.body?.length > 190 ? '…' : ''}</p>
                <span class="lit-entry-foot">${esc(bookName(e.bookId) || dateLabel(e.entryDate || e.updatedAt))}<span>Read & edit ↗</span></span>
              </a>
              <button type="button" class="lit-entry-favorite${e.favorite ? ' is-favorite' : ''}" data-favorite-toggle="${attr(e.id)}" aria-label="${e.favorite ? 'Remove from favorites' : 'Add to favorites'}" aria-pressed="${e.favorite ? 'true' : 'false'}">${e.favorite ? '★' : '☆'}</button>
            </div>`).join('')}</div><p class="lit-notebook-no-results" hidden>No entries match your search.</p>` : `<div class="lit-empty-writing"><span class="lit-flourish">❧</span>
            <h2>Begin anywhere.</h2><p>A sentence from a novel, a thought you don't want to lose, or a page of your own.</p>
            <a href="#/notebook/new">Write your first entry ↗</a></div>`}
        </section>
      </div>
    </div>${renderSections(layout.get('notebook'))}`,
    onMount(root) {
      let activeKind = 'all';
      const searchInput = root.querySelector('[data-notebook-search]');
      const cards = [...root.querySelectorAll('[data-card-wrap]')];
      const filterEntries = () => {
        const query = String(searchInput?.value || '').trim().toLocaleLowerCase();
        let shown = 0;
        cards.forEach(card => {
          const matchesKind = activeKind === 'all' || (activeKind === 'favorites' ? card.dataset.favorite === 'true' : card.dataset.kind === activeKind);
          const matchesText = !query || (card.dataset.searchText || '').includes(query);
          const visible = matchesKind && matchesText;
          card.hidden = !visible;
          if (visible) shown++;
        });
        const count = root.querySelector('[data-notebook-result-count]');
        if (count) count.textContent = `${shown} ${shown === 1 ? 'ENTRY' : 'ENTRIES'}`;
        const empty = root.querySelector('.lit-notebook-no-results');
        if (empty) empty.hidden = shown > 0;
      };
      root.querySelectorAll('[data-kind-filter]').forEach(button => button.addEventListener('click', () => {
        activeKind = button.dataset.kindFilter;
        root.querySelectorAll('[data-kind-filter]').forEach(item => item.classList.toggle('is-active', item === button));
        filterEntries();
      }));
      searchInput?.addEventListener('input', filterEntries);
      root.querySelectorAll('[data-favorite-toggle]').forEach(button => button.addEventListener('click', async () => {
        const id = button.dataset.favoriteToggle;
        const wrap = button.closest('[data-card-wrap]');
        const favorite = wrap?.dataset.favorite !== 'true';
        try {
          await notebook.save({id, favorite});
          if (wrap) wrap.dataset.favorite = String(favorite);
          button.classList.toggle('is-favorite',favorite);
          button.setAttribute('aria-pressed',String(favorite));
          button.setAttribute('aria-label',favorite ? 'Remove from favorites' : 'Add to favorites');
          button.textContent = favorite ? '★' : '☆';
          const filter = root.querySelector('[data-kind-filter="favorites"] span:last-child');
          if (filter) filter.textContent = String(root.querySelectorAll('[data-card-wrap][data-favorite="true"]').length);
          filterEntries();
        } catch (_) { toast('Could not update favorite.', 'bad'); }
      }));
      const updateCard = async (id, patch) => {
        try {
          const entry = await notebook.save({id, ...patch});
          const card = [...root.querySelectorAll('[data-card-id]')].find(el => el.dataset.cardId === id);
          if (card) { card.dataset.cardPaperTone = entry.cardPaper || 'default'; card.style.backgroundImage = assets.src(entry.cardBackgroundAssetId) ? `url("${assets.src(entry.cardBackgroundAssetId)}")` : ''; card.style.backgroundSize = 'cover'; card.style.backgroundPosition = 'center'; }
          toast('Card background saved.', 'good');
        } catch (_) { toast('Could not save the card background.', 'bad'); }
      };
      root.querySelectorAll('[data-card-paper]').forEach(el => el.addEventListener('change', () => updateCard(el.dataset.cardPaper, {cardPaper:el.value})));
      root.querySelectorAll('[data-card-asset]').forEach(el => el.addEventListener('change', () => updateCard(el.dataset.cardAsset, {cardBackgroundAssetId:el.value})));
      root.querySelectorAll('[data-card-upload]').forEach(el => el.addEventListener('change', async () => {
        if (!el.files?.[0]) return;
        try { const a = await assets.add(el.files[0], {kind:'texture'}); await updateCard(el.dataset.cardUpload, {cardBackgroundAssetId:a.id});
          const picker = [...root.querySelectorAll('[data-card-asset]')].find(x => x.dataset.cardAsset === el.dataset.cardUpload);
          if (picker) { picker.add(new Option(a.name || el.files[0].name, a.id)); picker.value = a.id; }
        } catch (_) { toast('Could not add that image.', 'bad'); }
      }));
    },
  };
}

export function notebookEntryView({id}) {
  const existing = id !== 'new' ? notebook.get(id) : null;
  if (id !== 'new' && !existing) return { title: 'Not found', html: '<div class="empty"><h2>Entry not found</h2><a href="#/notebook">Back to notebook</a></div>' };
  const item = existing || {kind:'diary',title:'',body:'',bookId:'',entryDate:localDateInputValue()};
  const leftWriting = item.bodyLeft ?? item.body ?? '';
  const rightWriting = item.bodyRight ?? '';
  const initialTabs = Array.from({length:6}, (_,i) => ({label:String(i+1).padStart(2,'0'), left:i === 0 ? leftWriting : '', right:i === 0 ? rightWriting : '', ...(item.journalTabs?.[i] || {})}));
  // The writing page starts clean: optional frontispiece copy is never imposed.
  // Existing saved wording is preserved through the merge below.
  const defaultDesign = {introTitle:'',introEmphasis:'',introCaption:'',introSize:100,writingSize:100,metaSize:100,showDetails:true,bottomAssetId:'default',bottomHeight:290,bottomOpacity:38};
  const initialDesign = {...defaultDesign,...item.journalDesign};
  return {
    title: existing ? 'Edit writing' : 'New writing', tab:'notebook', fab:false, live:false,
    html:`<div class="lit-writing-form${existing ? ' is-decoratable' : ''}">
      <div class="lit-writing-topline">
        <a class="lit-back" href="#/notebook">← The Notebook</a>
        <div class="lit-writing-heading"><span class="lit-overline">THE WRITING DESK</span><h1>${existing ? 'Your page' : 'A blank page'}</h1></div>
        <details class="lit-journal-appearance">
          <summary>Page design</summary>
          <div class="lit-journal-appearance-grid">
            <label>Intro heading <span class="lit-title-optional">OPTIONAL</span><input data-journal-design="introTitle" type="text" placeholder="Add your own heading…" value="${attr(initialDesign.introTitle)}"></label>
            <label>Intro italic line <span class="lit-title-optional">OPTIONAL</span><input data-journal-design="introEmphasis" type="text" placeholder="An optional second line…" value="${attr(initialDesign.introEmphasis)}"></label>
            <label>Intro caption <span class="lit-title-optional">OPTIONAL</span><input data-journal-design="introCaption" type="text" placeholder="Add a short note, or leave blank…" value="${attr(initialDesign.introCaption)}"></label>
            <label>Intro size <output data-design-value="introSize">${initialDesign.introSize}%</output><input data-journal-design="introSize" type="range" min="65" max="120" step="5" value="${initialDesign.introSize}"></label>
            <label>Writing size <output data-design-value="writingSize">${initialDesign.writingSize}%</output><input data-journal-design="writingSize" type="range" min="75" max="140" step="5" value="${initialDesign.writingSize}"></label>
            <label>Details size <output data-design-value="metaSize">${initialDesign.metaSize}%</output><input data-journal-design="metaSize" type="range" min="70" max="120" step="5" value="${initialDesign.metaSize}"></label>
            <label class="lit-journal-check"><input data-journal-design="showDetails" type="checkbox" ${initialDesign.showDetails ? 'checked' : ''}> Show entry type and book details</label>
            <label>Bottom artwork<select data-journal-design="bottomAssetId"><option value="default" ${initialDesign.bottomAssetId === 'default' ? 'selected' : ''}>Watercolor garden</option><option value="none" ${initialDesign.bottomAssetId === 'none' ? 'selected' : ''}>None</option>${assets.list().map(a => `<option value="${attr(a.id)}" ${initialDesign.bottomAssetId === a.id ? 'selected' : ''}>${esc(a.name || 'Untitled image')}</option>`).join('')}</select></label>
            <label>Upload bottom artwork<input type="file" accept="image/*" data-journal-art-upload></label>
            <label>Artwork height <output data-design-value="bottomHeight">${initialDesign.bottomHeight}px</output><input data-journal-design="bottomHeight" type="range" min="100" max="520" step="10" value="${initialDesign.bottomHeight}"></label>
            <label>Artwork opacity <output data-design-value="bottomOpacity">${initialDesign.bottomOpacity}%</output><input data-journal-design="bottomOpacity" type="range" min="0" max="100" step="5" value="${initialDesign.bottomOpacity}"></label>
          </div>
          <p>Changes preview immediately. Save the entry to keep them.</p>
        </details>
      </div>
      ${existing ? bookDecorMarkup(existing) : ''}
      <div class="lit-journal-tab-bar">
        <div class="lit-journal-tabs" role="tablist" aria-label="Journal page spreads">${initialTabs.map((page,i) => `<button type="button" role="tab" class="${i === 0 ? 'is-active' : ''}" aria-selected="${i === 0}" data-journal-tab="${i}" title="Open ${attr(page.label)}">${esc(page.label)}</button>`).join('')}</div>
        <button type="button" class="lit-rename-tabs-toggle" aria-expanded="false" aria-controls="lit-tab-label-editor">Rename tabs</button>
      </div>
      <div id="lit-tab-label-editor" class="lit-tab-label-editor" hidden>${initialTabs.map((page,i) => `<label>Tab ${i+1}<input type="text" maxlength="16" data-tab-label="${i}" value="${attr(page.label)}" aria-label="Rename tab ${i+1}"></label>`).join('')}</div>
      <form id="lit-entry-form" class="lit-open-journal">
        <div class="lit-writing-header">
          <div class="lit-form-row">
            <label>ENTRY TYPE<select name="kind">${notebook.KINDS.map(([key,name]) => `<option value="${key}" ${item.kind === key ? 'selected' : ''}>${name}</option>`).join('')}</select></label>
            <label>BOOK (OPTIONAL)<select name="bookId"><option value="">Not tied to a book</option>${state.books.map(b => `<option value="${attr(b.id)}" ${item.bookId === b.id ? 'selected' : ''}>${esc(b.title)}</option>`).join('')}</select></label>
          </div>
          <label class="lit-entry-title">TITLE <span class="lit-title-optional">OPTIONAL</span><input name="title" maxlength="180" placeholder="Give this piece a title…" value="${attr(item.title)}"></label>
          <label class="lit-entry-date">DATE<input name="entryDate" type="date" value="${attr(item.entryDate || (item.createdAt ? localDateInputValue(new Date(item.createdAt)) : new Date().toISOString().slice(0,10)))}"></label>
          <p class="hint" id="linked-journal-hint" ${item.bookId ? '' : 'hidden'}>${item.bookId ? `Writing about this book? <a href="#/book/${encodeURIComponent(item.bookId)}">Open its reading journal ↗</a>` : ''}</p>
          <div class="lit-journal-frontispiece" data-journal-frontispiece hidden><h2><span data-intro-title>${esc(initialDesign.introTitle)}</span><br><em data-intro-emphasis>${esc(initialDesign.introEmphasis)}</em></h2><p data-intro-caption>${esc(initialDesign.introCaption)}</p></div>
        </div>
        <label class="lit-left-writing"><span class="visually-hidden">First page</span><textarea name="bodyLeft" rows="18" placeholder="Begin anywhere…">${esc(leftWriting)}</textarea></label>
        <label class="lit-right-writing"><span class="visually-hidden">Facing page</span><textarea name="bodyRight" rows="18" placeholder="Continue your thoughts…">${esc(rightWriting)}</textarea></label>
        <div class="lit-writing-bottom-bar">
          <span class="lit-bottom-word-count" id="lit-running-word-count" aria-live="polite">0 words</span>
          <span class="lit-bottom-save-status" id="lit-draft-status" role="status" aria-live="polite">Drafts save on this device.</span>
          <button type="button" class="lit-focus-toggle" data-focus-toggle aria-pressed="false">Focus writing</button>
          <button class="lit-primary-action" type="submit">Save entry ↗</button>
        </div>
      </form>
    </div>`,

    onMount(root) {
      if (existing) mountBookDecor(root, existing, {getRecord:notebook.get, saveRecord:notebook.save});
      const form = root.querySelector('#lit-entry-form');
      const status = root.querySelector('#lit-draft-status');
      const draftKey = `dlp:notebook-draft:${existing?.id || 'new'}`;
      const fields = ['kind', 'bookId', 'title', 'entryDate'];
      let journalTabs = initialTabs.map(page => ({...page}));
      let journalDesign = {...initialDesign};
      let activeTab = 0;
      const tabButtons = [...root.querySelectorAll('[data-journal-tab]')];
      const captureSpread = () => {
        journalTabs[activeTab].left = form.elements.bodyLeft.value;
        journalTabs[activeTab].right = form.elements.bodyRight.value;
      };
      const countWords = (value) => {
        const words = String(value || '').trim().match(/\S+/gu);
        return words ? words.length : 0;
      };
      const updateWordCount = () => {
        captureSpread();
        const total = journalTabs.reduce((sum, page) => sum + countWords(page.left) + countWords(page.right), 0);
        const output = root.querySelector('#lit-running-word-count');
        if (output) output.textContent = `${total.toLocaleString()} ${total === 1 ? 'word' : 'words'}`;
      };
      const showSpread = (index) => {
        activeTab = index;
        form.elements.bodyLeft.value = journalTabs[index].left || '';
        form.elements.bodyRight.value = journalTabs[index].right || '';
        tabButtons.forEach((button,i) => { button.classList.toggle('is-active',i === index); button.setAttribute('aria-selected',String(i === index)); });
        updateWordCount();
      };
      try {
        const draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
        const savedAt = existing?.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
        if (draft && draft.at > savedAt && Date.now() - draft.at < 30 * 86400000) {
          fields.forEach(key => { if (typeof draft[key] === 'string') form.elements[key].value = draft[key]; });
          if (Array.isArray(draft.journalTabs)) journalTabs = initialTabs.map((page,i) => ({...page,...(draft.journalTabs[i] || {})}));
          else { journalTabs[0].left = draft.bodyLeft ?? journalTabs[0].left; journalTabs[0].right = draft.bodyRight ?? journalTabs[0].right; }
          if (draft.journalDesign && typeof draft.journalDesign === 'object') journalDesign = {...journalDesign,...draft.journalDesign};
          activeTab = Math.max(0,Math.min(5,Number(draft.activeTab) || 0));
          status.textContent = 'Your unfinished draft has been restored.';
        }
      } catch (_) { status.textContent = 'Save your entry to keep it permanently.'; }
      showSpread(activeTab);
      const applyDesign = () => {
        const art = journalDesign.bottomAssetId === 'none' ? 'none' : journalDesign.bottomAssetId === 'default' ? "url('../assets/notebook-watercolor-garden.png')" : (assets.src(journalDesign.bottomAssetId) ? `url("${assets.src(journalDesign.bottomAssetId)}")` : 'none');
        form.style.setProperty('--journal-bottom-art',art);
        form.style.setProperty('--journal-bottom-height',`${journalDesign.bottomHeight}px`);
        form.style.setProperty('--journal-bottom-opacity',String(Number(journalDesign.bottomOpacity) / 100));
        form.style.setProperty('--journal-writing-scale',String(Number(journalDesign.writingSize) / 100));
        form.style.setProperty('--journal-meta-scale',String(Number(journalDesign.metaSize) / 100));
        form.style.setProperty('--journal-intro-scale',String(Number(journalDesign.introSize) / 100));
        form.classList.toggle('lit-hide-details',!journalDesign.showDetails);
        root.querySelector('[data-intro-title]').textContent = journalDesign.introTitle || '';
        root.querySelector('[data-intro-emphasis]').textContent = journalDesign.introEmphasis || '';
        root.querySelector('[data-intro-caption]').textContent = journalDesign.introCaption || '';
        const frontispiece = root.querySelector('[data-journal-frontispiece]');
        const hasIntro = [journalDesign.introTitle,journalDesign.introEmphasis,journalDesign.introCaption]
          .some(value => String(value || '').trim());
        if (frontispiece) {
          frontispiece.hidden = !hasIntro;
          frontispiece.classList.toggle('is-empty',!hasIntro);
        }
        root.querySelectorAll('[data-journal-design]').forEach(input => {
          const key = input.dataset.journalDesign;
          if (input.type === 'checkbox') input.checked = !!journalDesign[key];
          else if (input !== document.activeElement) input.value = journalDesign[key];
          const output = root.querySelector(`[data-design-value="${key}"]`);
          if (output) output.textContent = `${journalDesign[key]}${key === 'bottomHeight' ? 'px' : '%'}`;
        });
      };
      applyDesign();
      const keepDraft = () => {
        captureSpread();
        updateWordCount();
        try {
          localStorage.setItem(draftKey, JSON.stringify({at:Date.now(), ...Object.fromEntries(fields.map(key => [key,form.elements[key].value])),journalTabs,journalDesign,activeTab}));
          status.textContent = 'Draft saved on this device. Save entry when ready.';
        } catch (_) { status.textContent = 'Draft storage unavailable. Please save your entry.'; }
      };
      root.querySelectorAll('[data-journal-design]').forEach(input => input.addEventListener('input', () => {
        const key = input.dataset.journalDesign;
        journalDesign[key] = input.type === 'checkbox' ? input.checked : input.type === 'range' ? Number(input.value) : input.value;
        applyDesign();
        keepDraft();
      }));
      root.querySelector('[data-journal-art-upload]').addEventListener('change', async (e) => {
        const file = e.currentTarget.files?.[0];
        if (!file) return;
        try {
          const art = await assets.add(file,{kind:'texture'});
          journalDesign.bottomAssetId = art.id;
          const picker = root.querySelector('[data-journal-design="bottomAssetId"]');
          picker.add(new Option(art.name,art.id));
          applyDesign(); keepDraft();
        } catch (_) { toast('Could not add that artwork.', 'bad'); }
      });
      tabButtons.forEach(button => button.addEventListener('click', () => {
        const next = Number(button.dataset.journalTab);
        if (next === activeTab) return;
        captureSpread();
        showSpread(next);
        keepDraft();
      }));
      const renameToggle = root.querySelector('.lit-rename-tabs-toggle');
      const labelEditor = root.querySelector('#lit-tab-label-editor');
      renameToggle.addEventListener('click', () => {
        labelEditor.hidden = !labelEditor.hidden;
        renameToggle.setAttribute('aria-expanded',String(!labelEditor.hidden));
      });
      root.querySelectorAll('[data-tab-label]').forEach(input => input.addEventListener('input', () => {
        const index = Number(input.dataset.tabLabel);
        journalTabs[index].label = input.value.slice(0,16) || String(index+1).padStart(2,'0');
        tabButtons[index].textContent = journalTabs[index].label;
        tabButtons[index].title = `Open ${journalTabs[index].label}`;
        keepDraft();
      }));
      const focusButton = root.querySelector('[data-focus-toggle]');
      focusButton?.addEventListener('click', () => {
        const desk = root.querySelector('.lit-writing-form');
        const enabled = desk?.classList.toggle('lit-writing-focus') || false;
        focusButton.setAttribute('aria-pressed',String(enabled));
        focusButton.textContent = enabled ? 'Exit focus' : 'Focus writing';
      });
      form.addEventListener('input', keepDraft);
      form.addEventListener('change', keepDraft);
      const bookPicker = root.querySelector('[name="bookId"]');
      const linkedHint = root.querySelector('#linked-journal-hint');
      const updateBookHint = () => {
        linkedHint.replaceChildren();
        if (!bookPicker.value) { linkedHint.hidden = true; return; }
        linkedHint.hidden = false;
        linkedHint.append('Writing about this book? ');
        const link = document.createElement('a');
        link.href = `#/book/${encodeURIComponent(bookPicker.value)}`;
        link.textContent = 'Open its reading journal ↗';
        linkedHint.append(link);
      };
      bookPicker.addEventListener('change', updateBookHint);
      updateBookHint();
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const btn = form.querySelector('button[type=submit]');
        btn.disabled = true;
        try {
          captureSpread();
          const body = journalTabs.flatMap(page => [page.left.trimEnd(),page.right.trimStart()]).filter(Boolean).join('\n\n');
          const saved = await notebook.save({...(existing ? {id: existing.id} : {}),title:form.elements.title.value.trim(),body,bodyLeft:journalTabs[0].left,bodyRight:journalTabs[0].right,journalTabs,journalDesign,kind:form.elements.kind.value,bookId:form.elements.bookId.value,entryDate:form.elements.entryDate.value || new Date().toISOString().slice(0,10)});
          try { localStorage.removeItem(draftKey); } catch (_) { /* entry is already saved */ }
          toast('Your writing is saved.', 'good');
          navigate(`/notebook/${encodeURIComponent(saved.id)}`);
        } catch (_) { toast('Could not save your writing.', 'bad'); btn.disabled = false; }
      });
    },
  };
}
