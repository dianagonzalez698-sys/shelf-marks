// The archive: every bookmark, grouped by the challenge that awards it, with
// a photo of the real object if you've taken one.

import {
  state, allChallenges, bookmarkStats, saveBookmarkImage, deleteBookmarkImage, grandAchievements, annualProgress, allQuarterProgress, nonfictionProgress, booksInPeriod,
} from './state.js';
import {
  esc, attr, toast, markVisual, checkBadge, openSheet, confirmSheet, progressBar, coverImg,
} from './ui.js';
import { evaluate, bookmarkLabels, earningBooks } from './rules.js?v=152';
import { renderSections } from './sections.js';
import * as layout from './layout.js';
import * as assets from './assets.js';

export const ARCHIVE_PAGE_ID = 'bookmarks';
import { formatDateTime, formatDate, yearPeriod } from './periods.js';
import { t } from './theme.js';

function tile(id, meta, unlocked) {
  const img = state.images.get(id);
  return `<button class="bm${unlocked ? '' : ' locked'}" type="button" data-bm="${attr(id)}">
    ${markVisual(id, { unlocked, bonus: !!(meta && meta.bonus), dataUrl: img ? img.dataUrl : null })}
    ${unlocked ? checkBadge() : ''}
    <span class="bm-label">${esc(meta ? meta.title : id)}</span>
    <span class="bm-sub reading-status ${unlocked?'status-earned':'status-want'}">${unlocked ? 'collected' : 'not yet'}</span>
  </button>`;
}

export function bookmarksView(params = {}) {
  const { collected, total, have } = bookmarkStats();
  const challenges = allChallenges();
  const focus = (params.query && params.query.focus) || null;
  const pct = total ? Math.round((collected / total) * 100) : 0;

  // Every block on this page is a section in its layout, so what the Layouts
  // editor lists is exactly what renders.
  const ctx = { have, challenges, tile, collected, total, pct };
  const grand = grandAchievements();

  return {
    title: '',
    tab: 'bookmarks',
    banner: false,
    editorial: true,
    editPage: ARCHIVE_PAGE_ID,
    html: `<div class="bookmark-curator-intro">
      <span class="lit-overline">THE KEEPSAKE CABINET</span>
    </div>${renderSections(layout.get(ARCHIVE_PAGE_ID), ctx)}<section class="grand-achievement-section"><div class="ed-head-split"><h2 class="ed-subtitle">Grand Achievements</h2><span class="ed-meta">${grand.filter(a=>have.has(a.id)).length} of ${grand.length}</span></div><div class="bm-grid">${grand.map(a=>tile(a.id,a,have.has(a.id))).join('')}</div></section>
    <footer class="bookmark-curator-footer"><button type="button" id="bm-artwork-manage">Manage bookmark artwork <span aria-hidden="true">↗</span></button></footer>`,
    onMount(root) {
      const manage = root.querySelector('#bm-artwork-manage');
      if (manage) manage.onclick = openBookmarkArtworkStudio;
      root.querySelectorAll('[data-bm]').forEach((btn) => {
        btn.onclick = () => openBookmark(btn.dataset.bm, btn);
      });
      if (focus) setTimeout(() => {
        const anchor = [...root.querySelectorAll('[data-bm]')].find((el) => el.dataset.bm === focus);
        if (anchor) anchor.scrollIntoView({block:'center',inline:'nearest'});
        openBookmark(focus, anchor);
      }, 140);
    },
  };
}

// Choose bookmark illustrations from the journal's saved Picture Library.
function openBookmarkImagePicker(bookmarkId) {
  if (document.body.classList.contains('is-public')) return;
  const pictures = assets.list();
  openSheet(`
    <div class="bm-image-library">
      <h2>Choose bookmark artwork</h2>
      <p class="small muted">Use a picture from your library or upload a new one.</p>
      <div class="asset-picker" role="group" aria-label="Saved pictures">
        ${pictures.map((picture) => `<button type="button" class="asset-opt" data-bookmark-asset="${attr(picture.id)}" aria-label="Use ${attr(picture.name || 'picture')}">
          <span class="asset-opt-thumb"><img src="${attr(picture.dataUrl)}" alt=""></span>
          <span class="asset-opt-name" title="${attr(picture.name || 'Picture')}">${esc(picture.name || 'Picture')}</span>
        </button>`).join('')}
      </div>
      ${!pictures.length ? '<p class="hint">No pictures saved yet. Upload your first one below.</p>' : ''}
      <div class="btn-row" style="margin-top:1rem">
        <button type="button" class="btn grow" id="bm-library-upload">+ Upload image</button>
        <button type="button" class="btn grow" data-close>Cancel</button>
      </div>
      <input type="file" accept="image/*" class="visually-hidden" id="bm-library-file">
    </div>
  `, {
    onMount(sheet, close) {
      let saving = false;
      const choose = async (dataUrl) => {
        if (saving || !dataUrl) return;
        saving = true;
        try {
          await saveBookmarkImage(bookmarkId, dataUrl);
          close();
          toast('Artwork assigned to this bookmark.', 'good');
        } catch (error) {
          saving = false;
          toast(error.message || 'Could not save bookmark artwork.', 'bad');
        }
      };
      sheet.querySelectorAll('[data-bookmark-asset]').forEach((button) => {
        button.onclick = () => choose(assets.src(button.dataset.bookmarkAsset));
      });
      const upload = sheet.querySelector('#bm-library-upload');
      const fileInput = sheet.querySelector('#bm-library-file');
      upload.onclick = () => { fileInput.value = ''; fileInput.click(); };
      fileInput.onchange = async () => {
        const file = fileInput.files?.[0];
        if (!file || saving) return;
        saving = true;
        upload.disabled = true;
        upload.textContent = 'Saving…';
        try {
          const picture = await assets.add(file, { kind: 'photo' });
          await saveBookmarkImage(bookmarkId, picture.dataUrl);
          close();
          toast('Artwork saved to your library and bookmark.', 'good');
        } catch (error) {
          saving = false;
          upload.disabled = false;
          upload.textContent = '+ Upload image';
          toast(error.message || 'Could not upload artwork.', 'bad');
        }
      };
    },
  });
}

function openBookmarkArtworkStudio() {
  if (document.body.classList.contains('is-public')) return;
  const groups = allChallenges().map((challenge) => ({
    challenge, labels: [...bookmarkLabels(challenge)],
  })).filter((group) => group.labels.length);
  groups.unshift({ challenge:{name:'Grand Achievements'}, labels:grandAchievements().map(a=>[a.id,a]) });
  const titles = new Map(groups.flatMap(({ labels }) => labels));
  let activeBookmarkId = null;

  openSheet(`<div class="bm-curator-studio bm-curator-compact">
    <p class="lit-overline">THE BOOKMARK ATELIER</p><h2>Choose an illustration</h2>
    <label class="bm-curator-one-choice" for="bm-curator-bookmark">For this bookmark
      <select id="bm-curator-bookmark">${groups.map(({ challenge, labels }) => `<optgroup label="${attr(challenge.name)}">${labels.map(([id, meta]) => `<option value="${attr(id)}">${esc(meta.title || id)}</option>`).join('')}</optgroup>`).join('')}</select>
    </label>
    <div class="bm-curator-focus"><div class="bm-curator-preview" id="bm-curator-preview" aria-live="polite"></div>
      <div class="bm-curator-caption"><strong id="bm-curator-name"></strong><span id="bm-curator-status"></span>
        <button type="button" id="bm-curator-pick">Choose image ↗</button>
      </div>
    </div>
    <p class="bm-curator-footnote">The illustration appears when the bookmark is earned.</p>
  </div>`, {
    onMount(sheet) {
      const bookmarkPicker = sheet.querySelector('#bm-curator-bookmark');
      if (activeBookmarkId && titles.has(activeBookmarkId)) bookmarkPicker.value = activeBookmarkId;
      const button = sheet.querySelector('#bm-curator-pick');
      const selectedId = () => bookmarkPicker.value;
      const show = () => {
        const id = selectedId();
        const meta = titles.get(id);
        const image = state.images.get(id);
        sheet.querySelector('#bm-curator-preview').innerHTML = image
          ? `<img src="${attr(image.dataUrl)}" alt="Selected bookmark artwork">`
          : `<span aria-hidden="true">✦</span>`;
        sheet.querySelector('#bm-curator-name').textContent = meta?.title || id;
        sheet.querySelector('#bm-curator-status').textContent = state.unlocks.some((u) => u.id === id) ? 'Collected' : 'Not yet earned';
        button.textContent = image ? 'Replace image ↗' : 'Choose image ↗';
      };
      bookmarkPicker.onchange = () => { activeBookmarkId = selectedId(); show(); };
      button.onclick = () => { activeBookmarkId = selectedId(); openBookmarkImagePicker(activeBookmarkId); };
      show();
    },
  });
}

let closeBookmarkPopout = null;

export function openBookmark(id, anchor = null) {
  if (closeBookmarkPopout) closeBookmarkPopout();
  const challenges = allChallenges();
  let meta = null;
  let challenge = null;
  let period = null;
  let result = null;

  for (const c of challenges) {
    const labels = bookmarkLabels(c);
    if (labels.has(id)) {
      meta = labels.get(id);
      challenge = c;
      const r = evaluate(c, state.books);
      result = r;
      period = r.periods.find((p) => p.bookmarkId === id) || null;
      break;
    }
  }

  const grand = grandAchievements().find(a=>a.id===id);
  if (grand) meta = grand;
  const unlock = state.unlocks.find((u) => u.id === id);
  const unlocked = !!unlock;
  const img = state.images.get(id);

  const requirement = (() => {
    if (grand) return grand.requirement;
    if (!challenge) return '';
    if (meta && meta.bonus) return 'Complete every period of this challenge.';
    if (meta?.assignedTitle) return `Finish “${meta.assignedTitle}” to earn this bookmark.`;
    if (period) return `Finish ${period.target} qualifying book${period.target === 1 ? '' : 's'} in ${period.label}. ${period.count} so far.`;
    return `Keep going on ${challenge.name}.`;
  })();

  // Resolve the book from the same rules that award the bookmark. Older
  // unlock records are historical and do not themselves identify a book.
  let qualifying = [];
  if(unlocked && challenge){
    const ids=unlock.bookIds?.length?unlock.bookIds:unlock.bookId?[unlock.bookId]:[];
    qualifying=ids.map(id=>state.books.find(b=>b.id===id)).filter(Boolean);
    if(!ids.length){
      qualifying=earningBooks(result,id);
      if(!qualifying.length){
        const historical=evaluate(challenge,state.books.map(b=>!b.dateFinished&&b.previousFinishDate?{...b,dateFinished:b.previousFinishDate}:b));
        qualifying=earningBooks(historical,id);
      }
    }
  }
  qualifying = [...new Map(qualifying.map(b=>[b.id,b])).values()];
  const eligibleHref = challenge ? '#/challenge/'+encodeURIComponent(challenge.id)+'?focus=eligible' : '';
  const bookLinks = qualifying.length ? `<div class="bookmark-qualifying-books"><p class="bookmark-detail-collection">${qualifying.length===1?'Book that earned this bookmark':'Books that earned this bookmark'}</p>${qualifying.map(b=>`<a href="#/book/${encodeURIComponent(b.id)}">${esc(b.title)} ↗︎</a>`).join('')}</div>` : unlocked && challenge ? '<p class="bookmark-detail-requirement">The original book was not saved with this older unlock. Select Qualifying books to review the reading record.</p>' : '';
  const popout = document.createElement('div');
  popout.className = 'bookmark-popout';
  popout.setAttribute('role', 'dialog');
  popout.setAttribute('aria-label', `Bookmark: ${meta ? meta.title : id}`);
  popout.tabIndex = -1;
  popout.innerHTML = `
    <button class="bookmark-popout-close" type="button" aria-label="Close bookmark details">×</button>
    <div class="bookmark-detail">
      <div class="bookmark-detail-visual${unlocked ? '' : img?.dataUrl ? ' is-waiting has-preview' : ' is-waiting'}">
        ${markVisual(id, { unlocked: unlocked || !!img?.dataUrl, bonus: !!meta?.bonus, dataUrl: img?.dataUrl || null })}
      </div>
      <div class="bookmark-detail-copy">
        <p class="bookmark-detail-collection">${esc(grand ? 'Grand Achievements' : challenge ? challenge.name : 'Reading collection')}</p>
        <h2>${esc(meta ? meta.title : id)}</h2>
        <p class="bookmark-detail-status reading-status ${unlocked?'status-earned':'status-want'}">${unlocked ? '✦ Collected' : 'Not yet collected'}</p>
        <p class="bookmark-detail-requirement">${unlocked ? `Earned ${esc(formatDateTime(unlock.unlockedAt))}` : esc(requirement)}</p>
        ${!unlocked && img ? '<p class="bookmark-detail-ready">Artwork preview</p>' : ''}
      </div>
    </div>
    ${bookLinks}
    <div class="bookmark-detail-actions">
      <div class="bookmark-detail-manage">
        <button type="button" id="bm-pick">${img ? 'Change image' : 'Add image'}</button>
        ${img ? '<button type="button" id="bm-remove">Remove</button>' : ''}
        ${challenge ? `<a data-eligible-link href="${attr(eligibleHref)}">Qualifying books ↗︎</a>` : ''}
      </div>
    </div>
  `;
  document.body.appendChild(popout);
  const close = () => {
    popout.remove();
    document.removeEventListener('pointerdown', dismissOutside);
    document.removeEventListener('keydown', dismissEscape);
    window.removeEventListener('resize', close);
    if (closeBookmarkPopout === close) closeBookmarkPopout = null;
  };
  const dismissOutside = (event) => {
    if (!popout.contains(event.target) && !anchor?.contains(event.target)) close();
  };
  const dismissEscape = (event) => { if (event.key === 'Escape') close(); };
  closeBookmarkPopout = close;
  const rect = anchor?.getBoundingClientRect();
  const width = Math.min(345, window.innerWidth - 24);
  const left = rect ? Math.min(window.innerWidth - width - 12, Math.max(12, rect.left + rect.width / 2 - width / 2))
    : (window.innerWidth - width) / 2;
  popout.style.width = `${width}px`;
  popout.style.left = `${left}px`;
  const top = rect ? (rect.bottom + popout.offsetHeight + 12 <= window.innerHeight
    ? rect.bottom + 10 : rect.top - popout.offsetHeight - 10)
    : (window.innerHeight - popout.offsetHeight) / 2;
  popout.style.top = `${Math.max(12, top)}px`;
  popout.querySelector('.bookmark-popout-close').onclick = close;
  popout.querySelectorAll('a').forEach(link => {
    link.onclick = event => {
      const eligible = link.hasAttribute('data-eligible-link');
      close();
      if (!eligible) return;
      event.preventDefault();
      const same = location.hash.split('?')[0] === eligibleHref.split('?')[0];
      const target = same && document.querySelector('#app .ed-challengeEligible');
      if (target) {
        target.scrollIntoView({block:'start',behavior:'smooth'});
      } else if (location.hash !== eligibleHref) {
        location.hash = eligibleHref;
      } else {
        window.dispatchEvent(new Event('hashchange'));
        requestAnimationFrame(() => document.querySelector('#app .ed-challengeEligible')?.scrollIntoView({block:'start',behavior:'auto'}));
      }
    };
  });
  window.addEventListener('resize', close);
  setTimeout(() => {
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissEscape);
  }, 0);
  popout.focus({ preventScroll: true });
  if (document.body.classList.contains('is-public')) return;
  {
      const pick = popout.querySelector('#bm-pick');
      if (pick) pick.onclick = () => {
        close();
        openBookmarkImagePicker(id);
      };

      const remove = popout.querySelector('#bm-remove');
      if (remove) {
        remove.onclick = async () => {
          close();
          const yes = await confirmSheet({
            title: 'Remove this photo?',
            body: 'The bookmark and its unlock status stay the same. Only its artwork is removed.',
            confirm: 'Remove',
            danger: true,
          });
          if (!yes) return;
          try {
            await deleteBookmarkImage(id);
            toast('Photo removed.');
          } catch (_) {
            toast('Could not remove that photo.', 'bad');
          }
        };
      }
  }
}

export function readingGoalView(params = {}) {
  const year = state.settings.year;
  const annual = annualProgress(), nf = nonfictionProgress(), qs = allQuarterProgress();
  const key = params.id;
  const award = grandAchievements().find(a => a.periodKey === (key === 'quarter' ? 'quarters' : key));
  const selected = qs.find(q => q.period.key === params.query?.quarter) || qs[0];
  const isQuarter = key === 'quarter', isNF = key === 'nonfiction';
  const title = isQuarter ? 'All Four Seasons' : isNF ? 'A Curious Mind' : 'The Great Eighty';
  const all = booksInPeriod(isQuarter ? selected.period : yearPeriod(year));
  const books = all.filter(b => !isNF || b.format === 'nonfiction').sort((a,b)=>String(b.dateFinished).localeCompare(String(a.dateFinished)));
  const row = (label, value, goal, pct) => `<div class="measure"><div class="measure-head"><p class="ed-kicker">${esc(label)}</p><span class="measure-pct">${pct}%</span></div><p class="measure-stat"><b>${esc(value)}</b> <span>${esc(goal)}</span></p>${progressBar(pct)}</div>`;
  return {title,tab:'challenges',banner:false,editorial:true,html:`<section class="reading-goal-detail"><a class="reading-goal-back" href="#/">← Back to the year so far</a><p class="ed-kicker">${year} · Reading goals</p><h1 class="ed-title">${title}</h1>
    <div class="measures">${isQuarter ? qs.map(q=>`<a class="reading-goal-quarter${q===selected?' is-selected':''}" href="#/goal/quarter?quarter=${q.period.key}">${row(q.period.label,q.read,'of '+q.goal+' books',q.pct)}</a>`).join('') : isNF ? row('Nonfiction',nf.actualPct+'%','of '+nf.total+' read · goal '+nf.targetPct+'%',nf.pct) : row('Annual reading challenge',annual.read,'of '+annual.goal+' books',annual.pct)}</div>
    ${award ? `<a class="reading-goal-reward" href="#/bookmarks?focus=${attr(award.id)}">✦ ${esc(award.title)} · View bookmark ↗</a>` : ''}
    <h2 class="ed-subtitle">${isQuarter?esc(selected.period.label)+' · Books read':isNF?'Nonfiction books read':'Books read this year'}</h2>
    <div class="list">${books.length?books.map(b=>`<article class="list-row"><a class="list-row-link" href="#/book/${encodeURIComponent(b.id)}">${coverImg(b)}<span class="grow"><span class="entry-title">${esc(b.title)}</span><span class="entry-meta">${esc(b.author||'')}</span><span class="entry-meta reading-status status-read">Finished ${esc(formatDate(b.dateFinished))}</span></span></a></article>`).join(''):'<p class="hint">No books logged yet.</p>'}</div></section>`};
}
