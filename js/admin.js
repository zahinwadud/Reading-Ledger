// Dashboard: login, counts, book list, add/edit form with cover upload.
import {
  configured, fetchBooks, coverOf, ytId, ytThumb, saveBook, deleteBook, uploadCover, removeCover,
  updateBooks, signIn, signOut, getSession, onAuth, esc, norm, initTheme, STATUS, OWN,
  readsOf, readWhen, lastReadDate, toMinutes, ordinal, readingNow,
  youtubeConfigured, fetchVideoSeconds, fmtDuration,
  parseContains, containsText, containsHit, applyLook, fetchSettings,
} from './api.js';
import { initImport } from './import.js';
import { initTools, openTool } from './tools.js';
import { initGoodreadsPage, gpReset, gpExtra, gpAfterSave } from './goodreads-page.js';   // Fill from a saved Goodreads page (19 November 2026)
import { initFileBox, showFileBox, fileAfterSave } from './reader-admin.js';   // Reader file box (21 November 2026)

const $ = (id) => document.getElementById(id);

// Same ownership badge as the public site.
const svg = (inner) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const ICON = {
  check: svg('<path d="M3 8.5l3.2 3L13 4.5"/>'),
  book: svg('<path d="M8 4.2C6.6 3.1 4.6 2.8 2.5 3.3V12c2.1-.5 4.1-.2 5.5 1"/><path d="M8 4.2c1.4-1.1 3.4-1.4 5.5-.9V12c-2.1-.5-4.1-.2-5.5 1"/><path d="M8 4.2V13"/>'),
  done: svg('<circle cx="8" cy="8" r="6"/><path d="M5.3 8.3l1.9 1.9 3.5-4"/>'),
  bookmark: svg('<path d="M4.5 2.5h7v11L8 10.7 4.5 13.5z"/>'),
  phones: svg('<path d="M2.5 10V8a5.5 5.5 0 0 1 11 0v2"/><rect x="2" y="9.5" width="3" height="4.5" rx="1.2"/><rect x="11" y="9.5" width="3" height="4.5" rx="1.2"/>'),
  edit: svg('<path d="M3 13l.7-3L11 2.7a1.4 1.4 0 0 1 2 0l.3.3a1.4 1.4 0 0 1 0 2L6 12.3z"/><path d="M9.8 3.9l2.3 2.3"/>'),
  eye: svg('<path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>'),
  trash: svg('<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8h5.8l.6-8M7 7v3.5M9 7v3.5"/>'),
  hardcopy: svg('<path d="M4 2.5h7.5a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4z"/><path d="M4 2.5A1.5 1.5 0 0 0 2.5 4v8A1.5 1.5 0 0 0 4 13.5"/><path d="M6.5 5.5h4"/>'),
  ebook: svg('<rect x="3.5" y="1.8" width="9" height="12.4" rx="1.6"/><path d="M7 12h2"/>'),
  bag: svg('<path d="M3 5.5h10l-.8 8H3.8z"/><path d="M5.5 5.5v-1a2.5 2.5 0 0 1 5 0v1"/>'),
};
// const statusBadge = (b) => `<span class="badge st-${esc(b.status)}">${{ reading: ICON.book, read: ICON.done, want: ICON.bookmark }[b.status] || ''}${esc(STATUS[b.status])}</span>`;
// A reread shows as "Rereading" in the Currently Reading colour, like the public site (18 November 2026).
const statusBadge = (b) => {
  const re = b.status === 'read' && b.rereading, st = re ? 'reading' : b.status;
  return `<span class="badge st-${esc(st)}">${{ reading: ICON.book, read: ICON.done, want: ICON.bookmark }[st] || ''}${esc(re ? (b.format === 'Audiobook' ? 'Relistening' : 'Rereading') : STATUS[b.status])}</span>`;
};
const badge = (b) => `<span class="badge ${b.ownership === 'owned' ? 'owned' : 'buy'}">${b.ownership === 'owned' ? ICON.check : ICON.bag}${esc(OWN[b.ownership])}</span>`;
initTheme($('theme'));
// The site theme may have been changed on another device: keep this browser's copy of the settings fresh (16 December 2026).
fetchSettings().then((s) => {
  if (!s) return;
  try { localStorage.setItem('rl-settings', JSON.stringify(s)); } catch (e) { /* storage blocked */ }
  applyLook(s.theme);
}).catch(() => { /* offline: the saved copy stays */ });

let books = [];
let editing = null;      // the book being edited, or null when adding
let newBlob = null;      // processed cover waiting to be uploaded
let removeFlag = false;  // true when the owner removed the existing cover
let previewUrl = '';
let shown = false;       // is the dashboard visible?

// ---------- small helpers ----------
function toast(message, bad) {
  const t = $('toast');
  t.textContent = message;
  t.className = 'toast' + (bad ? ' bad' : '');
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 3500);
}

function setErr(id, message) {
  const el = $('e-' + id);
  if (el) el.textContent = message || '';
  const input = $('f-' + id);
  if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
}

// Called for any failed request. Expired sessions go back to the login screen.
function handleErr(err) {
  const m = String((err && err.message) || err);
  if (/jwt|expired|not authenticated/i.test(m) || (err && err.status === 401)) {
    signOut().finally(() => showLogin('Your session expired. Please sign in again.'));
    return;
  }
  if (/row-level security|permission denied/i.test(m)) {
    toast('This account is not allowed to change books. Check the user ID inside schema.sql.', true);
    return;
  }
  toast('Something went wrong: ' + m, true);
}

// ---------- login / logout ----------
function showLogin(message) {
  shown = false;
  $('dash').hidden = true;
  $('login').hidden = false;
  $('login-msg').textContent = message || '';
}

async function showDash() {
  if (shown) return;
  shown = true;
  $('login').hidden = true;
  $('dash').hidden = false;
  setNavHeight();
  await refresh();
  openFromLink();
}

// The public site's "Edit" button opens admin.html#edit=<book id>: go straight to that book's form,
// and return to the book's page when the form is saved or closed.
let returnTo = '';
function openFromLink() {
  if (location.hash === '#goal') { history.replaceState(null, '', location.pathname + location.search); openTool('goal'); return; }
  const miss = location.hash.match(/^#missing=([a-z]+)$/);
  if (miss) {          // e.g. the Stats page links to the finished titles that have no finish date
    history.replaceState(null, '', location.pathname + location.search);
    if (MISSING[miss[1]]) { $('fm').value = miss[1]; filtersChanged(); }
    return;
  }
  const m = location.hash.match(/^#edit=(.+)$/);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);   // use the link once
  const book = books.find((b) => String(b.id) === decodeURIComponent(m[1]));
  if (!book) { toast('That book was not found. It may have been deleted.', true); return; }
  openPanel(book);
  returnTo = String(book.id);
}
function goBackToBook() {
  if (!returnTo) return false;
  const id = returnTo; returnTo = '';     // once only: a second history.back() would go one page too far
  // Step back to the book page itself: its history step remembers its "Back to" page (a series, say).
  // A new address would show "Back to Books", or its Back would loop between book and series (14 December 2026).
  // The book page's "Edit details" leaves a note in this tab, so the step before this one is that book page.
  // The page reloads its data on return.
  let fromBook = false;
  try { fromBook = sessionStorage.getItem('rl-edit-from') === `#/book/${id}`; sessionStorage.removeItem('rl-edit-from'); } catch (e) { /* storage blocked */ }
  if (fromBook && history.length > 1) history.back();
  else location.href = `./#/book/${encodeURIComponent(id)}`;   // the form was opened from a typed or saved link
  return true;
}

$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!configured) { $('login-msg').textContent = 'Open js/config.js and add your Supabase URL and key first.'; return; }
  const btn = $('login-btn');
  btn.disabled = true;
  $('login-msg').textContent = '';
  try {
    await signIn($('email').value.trim(), $('password').value);
    $('password').value = '';
    await showDash();
  } catch (err) {
    $('login-msg').textContent = /invalid login/i.test(err.message)
      ? 'Wrong email or password.' : 'Could not sign in: ' + err.message;
  } finally { btn.disabled = false; }
});

$('logout').addEventListener('click', async () => { await signOut(); showLogin(); });

// ---------- list + counts ----------
async function refresh() {
  $('list-msg').textContent = 'Loading books\u2026';
  try { books = await fetchBooks(); renderAll(); }
  catch (err) { $('list-msg').textContent = ''; handleErr(err); }
}

function renderAll() { renderStats(); renderAttention(); renderRows(); renderBulk(); }

// Has the database got the "series" columns yet? (They are added by a small SQL snippet: Tools > Series.)
const hasSeries = () => books.length > 0 && 'series' in books[0];
const hasArc = () => books.length > 0 && 'arc' in books[0];
const hasContains = () => books.length > 0 && 'contains' in books[0];   // a collection's list (14 December 2026)
// Under the Contains box: the lines that match nothing on the shelf (a misspelt series, usually).
function containsNote() {
  const list = parseContains($('f-contains').value);
  const none = list.filter((r) => !books.some((b) => b.id !== editing?.id && containsHit(r, b)));
  const shown = list.length ? `${list.length === 1 ? '1 entry' : `${list.length} entries`}.` : '';
  $('contains-note').textContent = none.length
    ? `${shown} Nothing on your shelf matches: ${none.map((r) => containsText([r])).join(' · ')}. Fine if you don't have them; check the spelling if you do.`.trim()
    : shown;
}
$('f-contains').addEventListener('input', containsNote);

// The count cards. Reading / Read / To read count books, and audiobooks have their own card, exactly
// like the public site. Clicking a card filters the list to it.
// [full label, short label for small phones, test, status filter, format filter]
const STATS = [
  ['Total Books', 'Total', () => true, '', ''],
  // ['Currently Reading', 'Reading', (b) => b.format === 'Book' && b.status === 'reading', 'reading', 'Book'],
  // Rereads count as Currently Reading too, exactly like the public site (18 November 2026).
  ['Currently Reading', 'Reading', (b) => b.format === 'Book' && readingNow(b), 'reading', 'Book'],
  ['Read', 'Read', (b) => b.format === 'Book' && b.status === 'read', 'read', 'Book'],
  ['Want to Read', 'To read', (b) => b.format === 'Book' && b.status === 'want', 'want', 'Book'],
  ['Audiobooks', 'Audio', (b) => b.format === 'Audiobook', '', 'Audiobook'],
];
function renderStats() {
  const plain = !$('s').value && !$('fl').value && !$('fm').value;
  $('stats').innerHTML = STATS.map(([full, short, test, st, fmt], i) => {
    const on = plain && $('sf').value === st && $('ff').value === fmt;
    return `<button type="button" class="stat" data-stat="${i}" aria-pressed="${on}"><b>${books.filter(test).length.toLocaleString('en')}</b><span class="l-full">${full}</span><span class="l-short" aria-hidden="true">${short}</span></button>`;
  }).join('');
}
// "Needs attention": how many books lack something. Tapping a counter shows just those books; tapping it again clears it.
const ATTENTION = [['cover', 'no cover'], ['genre', 'no genre'], ['finished', 'read, no finish date'], ['author', 'unknown author']];
function renderAttention() {
  const now = $('fm').value;
  const chips = ATTENTION.map(([key, label]) => [key, label, books.filter(MISSING[key]).length]).filter(([, , n]) => n > 0);
  $('attn').innerHTML = chips.length ? `<span class="attn-l">Needs attention</span>${chips.map(([key, label, n]) =>
    `<button type="button" class="chip attn-chip" data-attn="${key}" aria-pressed="${now === key}"><b>${n.toLocaleString()}</b> ${label}</button>`).join('')}` : '';
}
$('attn').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-attn]');
  if (!chip) return;
  $('fm').value = $('fm').value === chip.dataset.attn ? '' : chip.dataset.attn;
  filtersChanged();
});

$('stats').addEventListener('click', (e) => {
  const card = e.target.closest('[data-stat]');
  if (!card) return;
  const [, , , st, fmt] = STATS[Number(card.dataset.stat)];
  $('s').value = ''; $('fl').value = ''; $('fm').value = '';
  $('sf').value = st; $('ff').value = fmt;
  filtersChanged();
});

// A big library is shown 100 at a time (drawing thousands of rows would make phones slow).
const PAGE_SIZE = 100;
let listLimit = PAGE_SIZE;

// ----- which books the list shows, and in what order -----
const collator = new Intl.Collator(['bn', 'en'], { numeric: true, sensitivity: 'base' });
const isComic = (b) => (b.genres || []).some((g) => /comic|manga|graphic novel/i.test(g));
const kindOf = (b) => (b.format === 'Audiobook' ? 'Audiobook' : isComic(b) ? 'Comic' : 'Book');
const noCover = (b) => !coverOf(b) && !(b.format === 'Audiobook' && b.youtube_url);
const MISSING = {
  cover: noCover,
  author: (b) => /^unknown$/i.test(String(b.author || '').trim()),
  genre: (b) => !(b.genres || []).length,
  // finished: (b) => b.status === 'read' && !b.finished_at,
  finished: (b) => b.status === 'read' && !b.finished_at && !readsOf(b).some((r) => readWhen(r)),   // a known year counts as a date
  year: (b) => !b.pub_year,
  pages: (b) => b.format === 'Book' && !b.pages,
  series: (b) => !b.series,
};
const ORDER = {
  title: (a, b) => collator.compare(a.title, b.title),
  author: (a, b) => collator.compare(a.author, b.author) || collator.compare(a.title, b.title),
  finished: (a, b) => (b.finished_at ? 1 : 0) - (a.finished_at ? 1 : 0) || String(b.finished_at || '').localeCompare(String(a.finished_at || '')),
};
function matching() {
  const q = norm($('s').value);
  const st = $('sf').value, fmt = $('ff').value, lang = $('fl').value, miss = MISSING[$('fm').value];
  const list = books.filter((b) =>
    // (!st || (st === 'nocover' ? noCover(b) : b.status === st)) &&
    (!st || (st === 'nocover' ? noCover(b) : st === 'reading' ? readingNow(b) : b.status === st)) &&   // "Reading" includes rereads
    (!fmt || (fmt === 'Book' ? b.format === 'Book' : fmt === 'Plain' ? kindOf(b) === 'Book' : kindOf(b) === fmt)) && (!lang || b.language === lang) && (!miss || miss(b)) &&
    (!q || norm(b.title).includes(q) || norm(b.author).includes(q) || norm(b.series).includes(q) || norm(b.arc).includes(q)));
  const order = ORDER[$('fo').value];
  return order ? list.sort(order) : list;                 // books arrive newest first already
}

// ----- ticked books (for changing many at once) -----
const picked_ids = new Set();

// The reading status is a small menu right in the list: change it without opening the form.
// (Phones get shorter words, so the menu fits beside the title.)
const SHORT_STATUS = { want: 'To read', reading: 'Reading', read: 'Read' };
// const quickStatus = (b, short = false) => `<select class="qs st-${esc(b.status)}" data-qs="${esc(b.id)}" aria-label="Reading status of ${esc(b.title)}">${
//   Object.entries(STATUS).map(([k, label]) => `<option value="${k}"${k === b.status ? ' selected' : ''}>${short ? SHORT_STATUS[k] : label}</option>`).join('')}</select>`;
// A Read title also offers "Rereading" (Relistening for an audiobook); a reread shows it, in the Currently
// Reading colour, like the badge on the book page (18 November 2026).
const qsValue = (b) => (b.status === 'read' && b.rereading ? 'reread' : b.status);
const quickStatus = (b, short = false) => {
  const cur = qsValue(b);
  const opts = Object.entries(STATUS).map(([k, label]) => [k, short ? SHORT_STATUS[k] : label]);
  if (b.status === 'read') opts.push(['reread', b.format === 'Audiobook' ? 'Relistening' : 'Rereading']);
  return `<select class="qs st-${esc(cur === 'reread' ? 'reading' : cur)}" data-qs="${esc(b.id)}" aria-label="Reading status of ${esc(b.title)}">${
    opts.map(([k, label]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${label}</option>`).join('')}</select>`;
};

// The small line under a title: the series and its number, and the story arc.
// Only a title that already says both ("Batman #608") skips the series; "তিব্বতে টিনটিন" still shows "টিনটিন #20" (15 December 2026).
function subLine(b) {
  const parts = [];
  const no = b.series_no != null ? String(b.series_no) : '';
  if (b.series && !(norm(b.title).includes(norm(b.series)) && (!no || b.title.includes(no)))) parts.push(`${b.series}${no ? ` #${no}` : ''}`);
  if (b.arc) parts.push(`${b.arc}${b.arc_no != null ? ` · part ${b.arc_no}` : ''}`);
  return parts.join(' · ');
}

function renderRows() {
  const list = matching();
  const matches = list.length;
  list.length = Math.min(list.length, listLimit);     // draw only the first batch
  const pick = (b) => `<input type="checkbox" class="pickbox" data-pick="${esc(b.id)}" aria-label="Select ${esc(b.title)}"${picked_ids.has(String(b.id)) ? ' checked' : ''}>`;
  const info = (b) => {
    const audio = b.format === 'Audiobook';
    return {
      audio,
      bn: b.language === 'Bengali' ? 'bn' : '',
      url: (audio && ytThumb(b.youtube_url, 'mqdefault')) || coverOf(b),
      sub: subLine(b),
    };
  };
  // Wide screens: a table. Clicking anywhere on a row opens the book's form.
  $('rows').innerHTML = list.map((b) => {
    const { audio, bn, url, sub } = info(b);
    return `<tr data-row="${esc(b.id)}" tabindex="0" aria-label="Edit ${esc(b.title)}">
      <td class="pick">${pick(b)}</td>
      <td><div class="thumb${audio ? ' wide' : ''}">${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : ''}</div></td>
      <td class="t-title ${bn}"><span class="t-main">${esc(b.title)}</span>${sub ? `<span class="in-series">${esc(sub)}</span>` : ''}</td>
      <td class="t-author ${bn}"><span class="t-main">${esc(b.author)}</span></td>
      <td>${kindOf(b)}</td>
      <td>${quickStatus(b)}</td>
      <td>${badge(b)}</td>
      <td class="acts"><button class="btn" type="button" data-act="edit" data-id="${esc(b.id)}" aria-label="Edit ${esc(b.title)}" title="Edit">${ICON.edit}</button><a class="btn" href="./#/book/${esc(b.id)}" aria-label="View ${esc(b.title)} on the site" title="View on the site">${ICON.eye}</a></td></tr>`;
  }).join('');
  // Phones: one compact row per book. Tapping the row opens the form; the status menu and the tick box work on their own.
  $('cards').innerHTML = list.map((b) => {
    const { audio, bn, url, sub } = info(b);
    return `<article class="brow" data-row="${esc(b.id)}">
      ${pick(b)}
      <div class="thumb${audio ? ' wide' : ''}">${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : ''}</div>
      <button type="button" class="br-info" data-act="edit" data-id="${esc(b.id)}" aria-label="Edit ${esc(b.title)}">
        <span class="br-title ${bn}">${esc(b.title)}</span>
        <span class="br-author ${bn}">${esc(b.author)}</span>
        <span class="br-meta">${[kindOf(b), OWN[b.ownership], sub].filter(Boolean).map(esc).join(' · ')}</span>
      </button>
      ${quickStatus(b, true)}
    </article>`;
  }).join('');
  // the column headings show which one the list is sorted by
  document.querySelectorAll('.th-sort').forEach((el) => {
    const on = $('fo').value === el.dataset.sort;
    el.setAttribute('aria-pressed', String(on));
    el.closest('th').setAttribute('aria-sort', on ? 'ascending' : 'none');
  });
  // "Showing 100 of 2,443" + a button for the next 100
  const more = matches - list.length;
  $('more-wrap').hidden = more <= 0;
  if (more > 0) {
    $('more-text').textContent = `Showing ${list.length.toLocaleString()} of ${matches.toLocaleString()}`;
    $('more-btn').textContent = `Show ${Math.min(PAGE_SIZE, more)} more`;
  }
  $('list-msg').textContent = list.length ? (matches < books.length ? `${matches.toLocaleString()} of ${books.length.toLocaleString()} books match.` : '') :
    (books.length ? 'No books match your search.' : 'No books yet. Use “Add book” (the + button) to add your first one.');
  $('clear-filters').hidden = !($('s').value || $('sf').value || $('ff').value || $('fl').value || $('fm').value);
  $('pick-all').checked = matches > 0 && matching().every((b) => picked_ids.has(String(b.id)));
}

function filtersChanged() { listLimit = PAGE_SIZE; renderStats(); renderAttention(); renderRows(); renderBulk(); }
['sf', 'ff', 'fl', 'fm', 'fo'].forEach((id) => $(id).addEventListener('change', filtersChanged));
$('clear-filters').addEventListener('click', () => { ['s', 'sf', 'ff', 'fl', 'fm'].forEach((id) => { $(id).value = ''; }); filtersChanged(); });

$('s').addEventListener('input', filtersChanged);

// A shorter hint on phones, so it is not cut off in the narrow search box.
const phoneQuery = matchMedia('(max-width: 760px)');
const setHint = () => { $('s').placeholder = phoneQuery.matches ? 'Search books' : 'Search title or author \u00b7 \u09ac\u0987 \u09ac\u09be \u09b2\u09c7\u0996\u0995'; };
setHint();
phoneQuery.addEventListener('change', setHint);

// Phones: the search bar sticks to the top, but slides away while you scroll down (more room for the
// list) and returns as soon as you scroll up. It stays put while you are typing in it.
let lastY = window.scrollY;
window.addEventListener('scroll', () => {
  const bar = $('tools');
  const y = window.scrollY;
  if (!matchMedia('(max-width: 760px)').matches || document.activeElement === $('s')) { bar.classList.remove('away'); lastY = y; return; }
  if (y > lastY + 6 && y > 160) bar.classList.add('away');
  else if (y < lastY - 6) bar.classList.remove('away');
  lastY = y;
}, { passive: true });
$('more-btn').addEventListener('click', () => { listLimit += PAGE_SIZE; renderRows(); });

// Open the form from a row. The Edit button always works; a click elsewhere on a table row works too,
// unless it landed on something with its own job (the tick box, the status menu, the View link).
function onRowAction(e) {
  const btn = e.target.closest('button[data-act]');
  const row = e.target.closest('tr[data-row]') || (e.target.closest('.brow .thumb') && e.target.closest('.brow'));
  if (!btn && (!row || e.target.closest('a, button, select, input, label'))) return;
  if (!btn && String(window.getSelection()) !== '') return;        // the click ended a text selection: leave it be
  const id = btn ? btn.dataset.id : row.dataset.row;
  const book = books.find((b) => String(b.id) === id);
  if (book) openPanel(book);
}
$('rows').addEventListener('keydown', (e) => {                   // Enter on a focused row opens it
  if (e.key !== 'Enter' || e.target.tagName !== 'TR') return;
  const book = books.find((b) => String(b.id) === e.target.dataset.row);
  if (book) openPanel(book);
});
// Clicking a column heading sorts by it; clicking it again goes back to newest first.
document.querySelector('table.list thead').addEventListener('click', (e) => {
  const th = e.target.closest('.th-sort');
  if (!th) return;
  $('fo').value = $('fo').value === th.dataset.sort ? 'added' : th.dataset.sort;
  filtersChanged();
});
// The floating bar on phones presses the matching button in the top bar.
$('adm-bar').addEventListener('click', (e) => {
  const item = e.target.closest('[data-bar]');
  if (!item) return;
  if (item.dataset.bar === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
  else $(item.dataset.bar).click();
});
// The table's headings stick below the top bar, so they need its height.
const topBar = document.querySelector('.adm-top');
const setNavHeight = () => document.documentElement.style.setProperty('--nav-h', `${topBar.offsetHeight}px`);
window.addEventListener('resize', setNavHeight);
$('rows').addEventListener('click', onRowAction);
$('cards').addEventListener('click', onRowAction);

// ----- quick status change, straight from the list -----
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
async function onQuickStatus(e) {
  const sel = e.target.closest('[data-qs]');
  if (!sel) return;
  const book = books.find((b) => String(b.id) === sel.dataset.qs);
  // if (!book || sel.value === book.status) return;
  // const patch = { status: sel.value };
  if (!book) return;
  const cur = qsValue(book), v = sel.value;
  if (v === cur) return;
  if (v === 'reread' && !('reads' in book)) { sel.value = cur; toast('Run the database update (supabase/reads-progress.sql) first.', true); return; }
  const patch = { status: v === 'reread' ? 'read' : v };
  if (v === 'read' && !book.finished_at) patch.finished_at = today();     // finished today, unless a date is already there
  // Reads and rereads (added 18 November 2026).
  if ('reads' in book) {
    if (v === 'reread') {
      // start a reread: the earlier reads stay; write them out if only the old finish date was holding them
      if (!(Array.isArray(book.reads) && book.reads.length)) patch.reads = readsOf(book);
      Object.assign(patch, { rereading: true, started_at: today(), progress: null, progress_mark: null, progress_on: null });
    } else {
      // A title with recorded reads gets one more, today. Finishing a reread always counts as one more read.
      const prior = cur === 'reread' ? readsOf(book) : (Array.isArray(book.reads) ? book.reads : []);
      if (v === 'read' && prior.length) { patch.reads = [...prior, { d: today() }]; patch.finished_at = today(); }
      if (book.rereading) Object.assign(patch, { rereading: false, started_at: null });
      if (book.progress != null || book.progress_mark) Object.assign(patch, { progress: null, progress_mark: null, progress_on: null });
    }
  }
  // Starting to read (or reread) counts as activity for "Recently updated" (21 November 2026).
  if ('progress_at' in book && (patch.status === 'reading' || patch.rereading)) patch.progress_at = new Date().toISOString();
  sel.disabled = true;
  try {
    const row = await saveBook(patch, book.id);
    Object.assign(book, row || patch);
    // toast(`“${book.title}” is now ${STATUS[book.status]}${patch.finished_at ? ' (finished today)' : ''}`);
    const word = v === 'reread' ? (book.format === 'Audiobook' ? 'Relistening' : 'Rereading') : STATUS[book.status];
    const times = patch.reads && v === 'read' ? `, read ${patch.reads.length} times` : '';
    toast(`“${book.title}” is now ${word}${patch.finished_at ? ` (finished today${times})` : ''}`);
    renderAll();
  } catch (err) { sel.value = cur; sel.disabled = false; handleErr(err); }
}
$('rows').addEventListener('change', onQuickStatus);
$('cards').addEventListener('change', onQuickStatus);

// ----- tick books, then change them all at once -----
function onPick(e) {
  const box = e.target.closest('[data-pick]');
  if (!box) return;
  if (box.checked) picked_ids.add(box.dataset.pick); else picked_ids.delete(box.dataset.pick);
  document.querySelectorAll(`[data-pick="${CSS.escape(box.dataset.pick)}"]`).forEach((el) => { el.checked = box.checked; });   // table + card copy
  renderBulk();
}
$('rows').addEventListener('change', onPick);
$('cards').addEventListener('change', onPick);
function pickAll(on) {
  matching().forEach((b) => { if (on) picked_ids.add(String(b.id)); else picked_ids.delete(String(b.id)); });
  renderRows(); renderBulk();
}
$('pick-all').addEventListener('change', (e) => pickAll(e.target.checked));
$('bulk-all').addEventListener('click', () => pickAll(true));
$('bulk-clear').addEventListener('click', () => { picked_ids.clear(); renderRows(); renderBulk(); });

const allGenres = () => {
  const all = [];
  [...GENRES, ...books.flatMap((b) => b.genres || [])].forEach((g) => { if (!all.some((x) => sameGenre(x, g))) all.push(g); });
  return all;
};
const options = (pairs) => pairs.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
// The control for the new value depends on what is being changed.
const BULK_INPUT = {
  'genre-add': () => `<input id="bulk-v" type="text" list="bulk-genres" placeholder="Genre" aria-label="Genre to add"><datalist id="bulk-genres">${allGenres().map((g) => `<option value="${esc(g)}">`).join('')}</datalist>`,
  'genre-remove': () => {
    const used = [...new Set(books.filter((b) => picked_ids.has(String(b.id))).flatMap((b) => b.genres || []))];
    return used.length ? `<select id="bulk-v" aria-label="Genre to remove">${options(used.map((g) => [g, g]))}</select>` : '<span class="hint">The ticked books have no genres.</span>';
  },
  status: () => `<select id="bulk-v" aria-label="New reading status">${options(Object.entries(STATUS))}</select>`,
  ownership: () => `<select id="bulk-v" aria-label="New ownership">${options(Object.entries(OWN))}</select>`,
  language: () => `<select id="bulk-v" aria-label="New language">${options([['English', 'English'], ['Bengali', 'Bengali']])}</select>`,
  copies: () => `<select id="bulk-v" aria-label="Copies I have">${options([['hardcopy', 'Hardcopy'], ['ebook', 'Ebook'], ['hardcopy,ebook', 'Hardcopy and Ebook'], ['', 'None']])}</select>`,
  series: () => (hasSeries()
    ? `<input id="bulk-v" type="text" list="series-list" placeholder="Series name (empty removes it)" aria-label="Series name">`
    : '<span class="hint">Set up series first: Tools \u2192 Series.</span>'),
  arc: () => (hasArc()
    ? `<input id="bulk-v" type="text" list="arc-list" placeholder="Story arc (empty removes it)" aria-label="Story arc">`
    : '<span class="hint">Set up story arcs first: Tools \u2192 Series.</span>'),
};
function renderBulk() {
  [...picked_ids].forEach((id) => { if (!books.some((b) => String(b.id) === id)) picked_ids.delete(id); });   // deleted meanwhile
  const n = picked_ids.size;
  $('bulkbar').hidden = n === 0;
  document.body.classList.toggle('bulk-on', n > 0);
  if (!n) { $('bulk-action').value = ''; $('bulk-value').innerHTML = ''; return; }
  $('bulk-count').textContent = `${n.toLocaleString()} selected`;
  const total = matching().length;
  $('bulk-all').textContent = `Select all ${total.toLocaleString()}`;
  $('bulk-all').hidden = matching().every((b) => picked_ids.has(String(b.id)));
  $('bulk-apply').disabled = !$('bulk-v');
}
$('bulk-action').addEventListener('change', () => {
  const make = BULK_INPUT[$('bulk-action').value];
  $('bulk-value').innerHTML = make ? make() : '';
  $('bulk-apply').disabled = !$('bulk-v');
  if ($('bulk-v')) $('bulk-v').focus();
});

// Work out the change for each ticked book, then save books that end up with the same values together.
$('bulk-apply').addEventListener('click', async () => {
  const action = $('bulk-action').value;
  const input = $('bulk-v');
  if (!action || !input) return;
  const value = input.value.replace(/\s+/g, ' ').trim();
  let chosen = books.filter((b) => picked_ids.has(String(b.id)));
  let patchOf;
  if (action === 'genre-add') {
    if (!value) { toast('Type the genre to add.', true); return; }
    const genre = allGenres().find((g) => sameGenre(g, value)) || value.slice(0, 40);
    chosen = chosen.filter((b) => !(b.genres || []).some((g) => sameGenre(g, genre)));
    patchOf = (b) => ({ genres: [...(b.genres || []), genre] });
  } else if (action === 'genre-remove') {
    chosen = chosen.filter((b) => (b.genres || []).some((g) => sameGenre(g, value)));
    patchOf = (b) => ({ genres: b.genres.filter((g) => !sameGenre(g, value)) });
  } else if (action === 'copies') {
    chosen = chosen.filter((b) => b.format === 'Book');       // audiobooks have no hardcopy / ebook
    patchOf = () => ({ copies: value ? value.split(',') : [] });
  } else if (action === 'series') {
    patchOf = () => (value ? { series: value } : { series: null, series_no: null });
  } else if (action === 'arc') {
    patchOf = () => (value ? { arc: value } : { arc: null, arc_no: null });
  } else {
    chosen = chosen.filter((b) => b[action] !== value);
    patchOf = () => ({ [action]: value });
  }
  if (!chosen.length) { toast('Nothing to change: the ticked books already have that.'); return; }
  const label = $('bulk-action').selectedOptions[0].textContent;
  if (!confirm(`${label}: change ${chosen.length} ${chosen.length === 1 ? 'book' : 'books'}?`)) return;
  const groups = new Map();
  chosen.forEach((b) => { const patch = patchOf(b); const key = JSON.stringify(patch); if (!groups.has(key)) groups.set(key, { patch, ids: [] }); groups.get(key).ids.push(b.id); });
  const btn = $('bulk-apply');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    for (const g of groups.values()) await updateBooks(g.ids, g.patch);
    toast(`${chosen.length} ${chosen.length === 1 ? 'book' : 'books'} changed`);
    picked_ids.clear();
  } catch (err) { handleErr(err); }
  finally { btn.textContent = 'Apply'; await refresh(); }
});

// ---------- copies I have: Hardcopy, Ebook or both (books only; shown on the book page only) ----------
const COPIES = [['hardcopy', 'Hardcopy'], ['ebook', 'Ebook']];
let haveCopies = [];
function renderCopies() {
  $('copy-picks').innerHTML = COPIES.map(([key, label]) =>
    `<button type="button" class="chip" data-copy="${key}" aria-pressed="${haveCopies.includes(key)}">${ICON[key]}${label}</button>`).join('');
}
$('copy-picks').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-copy]');
  if (!chip) return;
  const k = chip.dataset.copy;
  haveCopies = haveCopies.includes(k) ? haveCopies.filter((x) => x !== k) : [...haveCopies, k];
  renderCopies();
});

// ---------- genres (many per book; set in the form, shown only on the book page) ----------
const GENRES = ['Fiction', 'Non-fiction', 'Novel', 'Short stories', 'Poetry', 'Drama', 'Classic', 'Mystery & thriller',
  'Fantasy', 'Science fiction', 'Romance', 'Historical fiction', 'Biography & memoir', 'History', 'Science', 'Philosophy',
  'Psychology', 'Self-help', 'Business', 'Religion', 'Travel', 'Children', 'Humor', 'Essays', 'Horror', 'Comics', 'Graphic novels', 'Manga'];
let picked = [];                                   // genres chosen for the book in the form
const sameGenre = (a, b) => a.toLowerCase() === b.toLowerCase();

// Choices = the common list + every genre already used on other books + anything typed in this form.
// Most used first; past the first 12 only the chosen ones show, the rest wait behind "More" (14 December 2026).
let genresAll = false;
const GENRES_SHOWN = 12;
function renderGenres() {
  const all = [];
  [...GENRES, ...books.flatMap((b) => b.genres || []), ...picked].forEach((g) => { if (!all.some((x) => sameGenre(x, g))) all.push(g); });
  const count = new Map();
  books.forEach((b) => (b.genres || []).forEach((g) => count.set(g.toLowerCase(), (count.get(g.toLowerCase()) || 0) + 1)));
  const used = (g) => count.get(g.toLowerCase()) || 0;
  all.sort((a, b) => used(b) - used(a));            // a stable sort: unused ones keep the list's order
  const isPicked = (g) => picked.some((p) => sameGenre(p, g));
  const shown = genresAll ? all : all.filter((g, i) => i < GENRES_SHOWN || isPicked(g));
  const more = all.length - shown.length;
  $('genre-picks').innerHTML = shown.map((g) =>
    `<button type="button" class="chip${/[\u0980-\u09FF]/.test(g) ? ' bn' : ''}" data-genre="${esc(g)}" aria-pressed="${isPicked(g)}">${esc(g)}</button>`).join('')
    + (more ? `<button type="button" class="chip chip-more" data-genre-more>More (${more})\u2026</button>`
      : genresAll && all.length > GENRES_SHOWN ? '<button type="button" class="chip chip-more" data-genre-more>Fewer</button>' : '');
}
function addGenre(text) {
  const g = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!g) return;
  if (!picked.some((p) => sameGenre(p, g))) picked.push(g);
  $('f-genre-new').value = '';
  renderGenres();
}
$('genre-picks').addEventListener('click', (e) => {
  if (e.target.closest('[data-genre-more]')) { genresAll = !genresAll; renderGenres(); return; }
  const chip = e.target.closest('[data-genre]');
  if (!chip) return;
  const g = chip.dataset.genre;
  picked = picked.some((p) => sameGenre(p, g)) ? picked.filter((p) => !sameGenre(p, g)) : [...picked, g];
  renderGenres();
});
$('genre-add-btn').addEventListener('click', () => addGenre($('f-genre-new').value));
$('f-genre-new').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addGenre($('f-genre-new').value); } });

// ---------- add / edit panel ----------
const dlg = $('panel');
const FIELDS = ['title', 'author', 'year', 'language', 'format', 'pages', 'duration', 'status', 'ownership', 'youtube', 'description'];

// function syncStatus() { $('g-finished').hidden = $('f-status').value !== 'read'; }
// ----- reads, rereads and progress (added 18 November 2026) -----
let formReads = [];          // [{ d: '2024-03-14' } | { y: 2019 } | {}], as shown in the form
let formRereading = false;
const newColumns = () => books.length > 0 && 'reads' in books[0];   // false until the SQL update has been run
function renderReads() {
  $('read-rows').innerHTML = formReads.map((r, i) => `<li>
      <span class="rn">${ordinal(i + 1)}</span>
      <input type="date" data-rd="${i}" value="${esc(r.d || '')}" aria-label="Date of read ${i + 1}">
      <span class="or">or year</span>
      <input type="text" data-ry="${i}" value="${esc(r.y || '')}" inputmode="numeric" maxlength="4" placeholder="Year" aria-label="Year of read ${i + 1}">
      <button type="button" class="btn icon-x" data-rx="${i}" aria-label="Remove read ${i + 1}">\u00d7</button>
    </li>`).join('') || '<li class="none">No reads recorded.</li>';
  $('reads-sum').textContent = formReads.length ? `(${formReads.length})` : '';
}
// a field filled from a web page (or typed) inside a folded section opens it
document.querySelectorAll('#book-form details.fold').forEach((d) => d.addEventListener('input', () => { d.open = true; }));
// The status menu has a fourth choice, "Rereading", for a title read before (20 November 2026).
// It is saved as status Read with rereading on, exactly like the pill in the list.
const statusOf = () => ($('f-status').value === 'reread' ? 'read' : $('f-status').value);
function syncStatus() {
  const audioNow = $('f-format').value === 'Audiobook';
  const opt = $('f-status-reread');
  const readBefore = formReads.length > 0;
  opt.hidden = opt.disabled = !readBefore && $('f-status').value !== 'reread';
  opt.textContent = audioNow ? 'Relistening' : 'Rereading';
  formRereading = $('f-status').value === 'reread';
  const st = statusOf();
  if (st !== 'want') $('d-reads').open = true;      // its buttons (Finished this read, Start a reread) belong to the status
  if (st !== 'read') formRereading = false;
  const active = st === 'reading' || formRereading;
  const audio = $('f-format').value === 'Audiobook';
  $('g-progress').hidden = !active;
  $('g-page').hidden = audio;
  $('g-time').hidden = !audio;
  $('prog-hint').textContent = !newColumns() && books.length
    ? 'Progress and reads are saved once the database update (supabase/reads-progress.sql) has been run.'
    : audio ? 'Type a percent, or the time heard so far (like 52m): the percent is worked out from the duration.'
      : 'Type the percent your ebook reader shows, or a page number: the percent is worked out from the page count.';
  $('reread-start').hidden = !(st === 'read' && !formRereading);
  $('reread-start').textContent = audio ? 'Start a relisten' : 'Start a reread';
  $('read-finish').hidden = !active;
  $('read-finish').textContent = audio ? 'Finished this listen' : 'Finished this read';
  $('reread-stop').hidden = !formRereading;
  $('reread-stop').textContent = audio ? 'Stop relistening' : 'Stop rereading';
}
const clearProgress = () => { $('f-pct').value = ''; $('f-page').value = ''; $('f-time').value = ''; $('f-started').value = ''; };
$('read-rows').addEventListener('input', (e) => {
  const d = e.target.closest('[data-rd]'), y = e.target.closest('[data-ry]');
  if (d) { const i = Number(d.dataset.rd); formReads[i] = d.value ? { d: d.value } : {}; const yi = $('read-rows').querySelector(`[data-ry="${i}"]`); if (yi && d.value) yi.value = ''; }
  if (y) { const i = Number(y.dataset.ry); const v = y.value.trim(); formReads[i] = /^\d{4}$/.test(v) ? { y: Number(v) } : {}; const di = $('read-rows').querySelector(`[data-rd="${i}"]`); if (di && v) di.value = ''; }
});
$('read-rows').addEventListener('click', (e) => {
  const x = e.target.closest('[data-rx]');
  if (x) { formReads.splice(Number(x.dataset.rx), 1); renderReads(); }
});
$('read-add').addEventListener('click', () => {
  formReads.unshift({});                 // a past read is usually older than the ones already listed
  renderReads();
  const first = $('read-rows').querySelector('[data-rd="0"]');
  if (first) first.focus();
});
$('reread-start').addEventListener('click', () => {
  formRereading = true;
  $('f-status').value = 'reread'; lastStatus = 'reread';
  clearProgress();
  $('f-started').value = today();
  syncStatus();
  $('f-pct').focus();
});
$('read-finish').addEventListener('click', () => {
  // a second read on the same day is almost always a double click: ask first (20 November 2026)
  if (formReads.some((r) => r.d === today()) && !confirm('A read finished today is already listed. Add another one for today?')) return;
  formReads.push({ d: today() });
  formRereading = false;
  $('f-status').value = 'read'; lastStatus = 'read'; $('status-note').hidden = true;
  clearProgress();
  renderReads(); syncStatus();
  toast('Added a read for today. Press Save to keep it.');
});
// $('reread-stop').addEventListener('click', () => { formRereading = false; clearProgress(); syncStatus(); });
$('reread-stop').addEventListener('click', () => { formRereading = false; $('f-status').value = 'read'; lastStatus = 'read'; $('status-note').hidden = true; clearProgress(); syncStatus(); });
// a page number or the time heard fills in the percent
$('f-page').addEventListener('input', () => {
  const page = Number($('f-page').value), pages = Number($('f-pages').value);
  if (page > 0 && pages > 0) $('f-pct').value = String(Math.min(100, Math.round((page / pages) * 100)));
});
$('f-time').addEventListener('input', () => {
  const heard = toMinutes($('f-time').value), total = toMinutes($('f-duration').value);
  if (heard > 0 && total > 0) $('f-pct').value = String(Math.min(100, Math.round((heard / total) * 100)));
});
$('f-pct').addEventListener('input', () => { $('f-page').value = ''; $('f-time').value = ''; });   // a typed percent stands alone
// Marking a title Read by hand adds a read for today, unless reads are already listed.
let lastStatus = '';
$('f-status').addEventListener('change', () => {
  const sel = $('f-status');
  $('status-note').hidden = true;
  // Read before and started again: that is a reread. "Currently Reading" becomes "Rereading", and the form says so.
  if (sel.value === 'reading' && formReads.length) {
    sel.value = 'reread';
    $('status-note').textContent = `Read before, so this is saved as a ${$('f-format').value === 'Audiobook' ? 'relisten' : 'reread'}: it stays on Read and shows as ${$('f-format').value === 'Audiobook' ? 'Relistening' : 'Rereading'}. Choose Read when you finish it.`;
    $('status-note').hidden = false;
  }
  if (sel.value === 'reread' && lastStatus !== 'reread') { clearProgress(); $('f-started').value = today(); }
  if (sel.value === 'read' && lastStatus !== 'read' && lastStatus !== 'reread' && !formReads.length) { formReads.push({ d: today() }); renderReads(); }
  lastStatus = sel.value;
});
// "4", "4.5" or Bengali digits ("৪") -> a number, or null when empty / not a number.
const BN_DIGITS = '\u09e6\u09e7\u09e8\u09e9\u09ea\u09eb\u09ec\u09ed\u09ee\u09ef';
function seriesNumber(text) {
  const t = String(text ?? '').trim().replace(/[\u09e6-\u09ef]/g, (d) => BN_DIGITS.indexOf(d));
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}
$('f-status').addEventListener('change', syncStatus);

function syncFormat() {
  const audio = $('f-format').value === 'Audiobook';
  $('g-pages').hidden = audio;
  $('g-copies').hidden = audio;                    // audiobooks have no hardcopy / ebook
  $('g-duration').hidden = !audio;
  $('g-youtube').hidden = !audio;
  $('cover-hint').hidden = !audio;
  updateYtPreview();
}

// Live thumbnail preview as soon as a valid YouTube link is typed or pasted.
function updateYtPreview() {
  const src = $('f-format').value === 'Audiobook' ? ytThumb($('f-youtube').value, 'mqdefault') : '';
  $('yt-prev').hidden = !src;
  if (src) $('yt-prev-img').src = src; else $('yt-prev-img').removeAttribute('src');
}
$('f-youtube').addEventListener('input', updateYtPreview);

// Fill Duration from the video's length (added 11 December 2026). A duration you typed yourself is
// kept; one filled here earlier is replaced when the link changes.
let ytAutoDuration = '';
async function fillYtDuration() {
  const id = $('f-format').value === 'Audiobook' && youtubeConfigured ? ytId($('f-youtube').value) : '';
  const box = $('f-duration');
  if (!id || (box.value.trim() && box.value !== ytAutoDuration)) return;
  box.placeholder = 'Reading the length from YouTube…';
  try {
    const secs = await fetchVideoSeconds(id);
    if (ytId($('f-youtube').value) !== id) return;      // the link changed while YouTube answered
    if (secs && (!box.value.trim() || box.value === ytAutoDuration)) box.value = ytAutoDuration = fmtDuration(secs);
    $('e-youtube').textContent = '';
  } catch (e) { $('e-youtube').textContent = `Duration not filled: ${e.message}`; }
  finally { box.placeholder = 'e.g. 5h 20m'; }
}
$('f-youtube').addEventListener('input', fillYtDuration);
$('f-format').addEventListener('change', fillYtDuration);
$('f-format').addEventListener('change', syncFormat);
$('f-format').addEventListener('change', () => syncStatus());   // page or time heard (added 18 November 2026)

function setPreview(src) {
  if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
  previewUrl = src || '';
  $('preview').hidden = !src;
  $('remove-cover').hidden = !src;
  if (src) $('preview-img').src = src; else $('preview-img').removeAttribute('src');
  const touch = matchMedia('(pointer: coarse)').matches;
  $('drop-text').textContent = src
    ? (touch ? 'Tap to replace' : 'Click or drop to replace')
    : (touch ? 'Tap to add a cover (max 5 MB)' : 'Drop a cover, or click (max 5 MB)');
}

function openPanel(book) {
  editing = book || null;
  newBlob = null; removeFlag = false;
  gpReset();
  showFileBox(book || null, toast);   // Reader file (21 November 2026)
  FIELDS.forEach((f) => setErr(f, ''));
  setErr('cover', '');
  $('panel-title').textContent = book ? 'Edit Book' : 'Add Book';
  const b = book || { language: 'English', format: 'Book', status: 'want', ownership: 'buy' };
  $('f-title').value = b.title || '';
  $('f-author').value = b.author || '';
  $('f-year').value = b.pub_year || '';
  $('f-language').value = b.language;
  $('f-format').value = b.format;
  $('f-pages').value = b.pages || '';
  $('f-duration').value = b.duration || '';
  ytAutoDuration = '';
  // $('f-status').value = b.status;
  $('f-status').value = b.status === 'read' && b.rereading ? 'reread' : b.status;
  $('status-note').hidden = true;
  $('f-ownership').value = b.ownership;
  // $('f-finished').value = b.finished_at || '';
  formReads = readsOf(b).map((r) => (r.d ? { d: String(r.d).slice(0, 10) } : r.y ? { y: Number(r.y) } : {}));
  formRereading = b.status === 'read' && !!b.rereading;
  lastStatus = $('f-status').value;
  $('f-pct').value = b.progress ?? '';
  $('f-page').value = b.format !== 'Audiobook' && /^\d+$/.test(String(b.progress_mark || '')) ? b.progress_mark : '';
  $('f-time').value = b.format === 'Audiobook' ? (b.progress_mark || '') : '';
  $('f-started').value = b.started_at || '';
  setErr('progress', ''); setErr('reads', '');
  renderReads();
  // Currently Reading, but read before: point at the Rereading choice (20 November 2026)
  if (b.status === 'reading' && formReads.length) {
    $('status-note').textContent = `You have ${b.format === 'Audiobook' ? 'listened to' : 'read'} this before. Choose ${b.format === 'Audiobook' ? 'Relistening' : 'Rereading'} to count this as a ${b.format === 'Audiobook' ? 'relisten' : 'reread'}: it then also stays on Read.`;
    $('status-note').hidden = false;
  }
  $('g-series').hidden = $('g-series-no').hidden = !hasSeries();
  $('f-series').value = b.series || '';
  $('f-series-no').value = b.series_no ?? '';
  setErr('series-no', '');
  $('g-arc').hidden = $('g-arc-no').hidden = !hasArc();
  $('f-arc').value = b.arc || '';
  $('f-arc-no').value = b.arc_no ?? '';
  setErr('arc-no', '');
  $('g-contains').hidden = !hasContains();
  $('f-contains').value = containsText(b.contains);
  containsNote();
  // the folded sections open when the book has something there (14 December 2026); Reads also opens for a status other than Want (syncStatus)
  $('d-arc').hidden = !hasArc(); $('d-arc').open = !!b.arc;
  $('d-contains').hidden = !hasContains(); $('d-contains').open = !!$('f-contains').value.trim();
  $('d-reads').open = formReads.length > 0;
  $('d-file').open = false;           // reader-admin.js opens it when the book has a file
  genresAll = false;
  $('arc-list').innerHTML = [...new Set(books.map((x) => x.arc).filter(Boolean))].sort(collator.compare).map((x) => `<option value="${esc(x)}">`).join('');
  $('series-list').innerHTML = [...new Set(books.map((x) => x.series).filter(Boolean))].sort(collator.compare).map((x) => `<option value="${esc(x)}">`).join('');
  $('delete-book').hidden = !book;
  $('panel-view').hidden = !book;
  if (book) $('panel-view').href = `./#/book/${encodeURIComponent(book.id)}`;
  syncStatus();
  haveCopies = [...(b.copies || [])];
  renderCopies();
  picked = [...(b.genres || [])];
  $('f-genre-new').value = '';
  renderGenres();
  $('f-youtube').value = b.youtube_url || '';
  $('f-description').value = b.description || '';
  syncFormat();
  setPreview(book ? coverOf(book) : '');
  dlg.showModal();
  $('dlg-body').scrollTop = 0;
  $('f-title').focus();
}

$('add').addEventListener('click', () => openPanel(null));
$('fab').addEventListener('click', () => openPanel(null));
$('close-x').addEventListener('click', () => dlg.close());
dlg.addEventListener('close', () => { goBackToBook(); });   // closed without saving after an Edit link: back to the book too
$('cancel').addEventListener('click', () => dlg.close());

// ----- cover: choose or drop, shrink to max 600px wide, compress -----
const drop = $('drop');
const fileInput = $('file');
drop.addEventListener('click', (e) => { if (!e.target.closest('#remove-cover')) fileInput.click(); });
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));

// -----
drop.addEventListener('drop', async (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  
  // 1. Check if a real file was dropped (from desktop)
  if (e.dataTransfer.files.length > 0) {
    handleFile(e.dataTransfer.files[0]);
    return;
  }
  
  // 2. Check if a link/URL was dropped (from another browser tab)
  const url = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
  if (url && /^https?:\/\//i.test(url)) {
    await handleImageUrl(url);
  }
});
// -----

fileInput.addEventListener('change', () => { handleFile(fileInput.files[0]); fileInput.value = ''; });
$('remove-cover').addEventListener('click', () => { newBlob = null; removeFlag = true; setPreview(''); });

async function handleFile(file) {
  if (!file) return;
  setErr('cover', '');
  if (!file.type.startsWith('image/')) { setErr('cover', 'Please choose an image file (JPG, PNG or WebP).'); return; }
  if (file.size > 5 * 1024 * 1024) { setErr('cover', 'That image is larger than 5 MB. Please choose a smaller one.'); return; }
  try {
    newBlob = await processImage(file);
    removeFlag = false;
    setPreview(URL.createObjectURL(newBlob));
  } catch (err) {
    console.error(err);
    setErr('cover', 'Could not read that image. Try a different file.');
  }
}

async function handleImageUrl(url) {
  setErr('cover', '');
  const dropText = $('drop-text');
  const originalText = dropText.textContent;
  dropText.textContent = 'Fetching image from web…';
  
  try {
    // Fetch the image from the external URL
    // const res = await fetch(url);
    // No referrer: some image hosts (Fandom) send a placeholder picture to requests from other websites (20 November 2026)
    const res = await fetch(url, { referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error('Failed to fetch');
    const blob = await res.blob();
    
    if (!blob.type.startsWith('image/')) {
      throw new Error('That link is not an image.');
    }
    
    // Create a File object so we can reuse the existing handleFile logic
    const file = new File([blob], 'cover.jpg', { type: blob.type });
    
    // Reuse your existing image processing (resizing, webp conversion, preview)
    newBlob = await processImage(file);
    removeFlag = false;
    setPreview(URL.createObjectURL(newBlob));
    
  } catch (err) {
    console.error(err);
    setErr('cover', 'Could not load the image from that link. (The site might block external access).');
  } finally {
    dropText.textContent = originalText;
  }
}

drop.addEventListener('paste', async (e) => {
  const text = e.clipboardData.getData('text');
  if (text && /^https?:\/\//i.test(text)) {
    e.preventDefault();
    await handleImageUrl(text);
  }
});

async function processImage(file) {
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) {
    img = await new Promise((resolve, reject) => {
      const el = new Image();
      const u = URL.createObjectURL(file);
      el.onload = () => { URL.revokeObjectURL(u); resolve(el); };
      el.onerror = () => { URL.revokeObjectURL(u); reject(new Error('bad image')); };
      el.src = u;
    });
  }
  const w0 = img.naturalWidth || img.width;
  const h0 = img.naturalHeight || img.height;
  const scale = Math.min(1, 600 / w0);               // never enlarge
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w0 * scale);
  canvas.height = Math.round(h0 * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  const toBlob = (type, q) => new Promise((r) => canvas.toBlob(r, type, q));
  let blob = await toBlob('image/webp', 0.85);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg', 0.88); // older browsers
  if (!blob) throw new Error('could not compress');
  return blob;
}

// ----- validate + save -----
function validate() {
  let ok = true;
  const bad = (id, msg) => { setErr(id, msg); ok = false; };
  FIELDS.forEach((f) => setErr(f, ''));
  const audio = $('f-format').value === 'Audiobook';
  if (!$('f-title').value.trim()) bad('title', 'Please enter the title.');
  if (!$('f-author').value.trim()) bad('author', 'Please enter the author\u2019s name.');
  const year = $('f-year').value.trim();
  if (year && !/^\d{4}$/.test(year)) bad('year', 'Enter a 4-digit year, like 2018.');
  const pages = $('f-pages').value.trim();
  if (!audio && pages && !/^[1-9]\d*$/.test(pages)) bad('pages', 'Pages must be a whole number above 0.');
  if ($('f-series-no').value.trim() && seriesNumber($('f-series-no').value) === null) bad('series-no', 'Enter a number, like 4.');
  if ($('f-arc-no').value.trim() && seriesNumber($('f-arc-no').value) === null) bad('arc-no', 'Enter a number, like 1.');
  // progress and reads (added 18 November 2026)
  const pctText = $('f-pct').value.trim();
  if (!$('g-progress').hidden && pctText && !(/^\d+(\.\d+)?$/.test(pctText) && Number(pctText) <= 100)) bad('progress', 'The percent must be a number from 0 to 100.');
  if (!$('g-progress').hidden && audio && $('f-time').value.trim() && !toMinutes($('f-time').value)) bad('progress', 'Write the time heard like 52m or 1h 5m.');
  if ($('read-rows').querySelectorAll('[data-ry]').length && [...$('read-rows').querySelectorAll('[data-ry]')].some((el) => el.value.trim() && !/^(19|20)\d{2}$/.test(el.value.trim()))) bad('reads', 'A year needs four digits, like 2019.');
  const yt = $('f-youtube').value.trim();
  if (audio && yt) {
    if (!ytId(yt)) bad('youtube', 'Paste a YouTube video link, like https://www.youtube.com/watch?v=\u2026 or https://youtu.be/\u2026');
  }
  return ok;
}

// The reads and progress part of a save. "finished_at" keeps the latest full date, so everything that
// already uses it (the carousel, sorting, the dashboard filters) keeps working.
function readFields(audio) {
  // const status = $('f-status').value;
  const status = statusOf();
  formRereading = $('f-status').value === 'reread';
  const reads = formReads.map((r) => (r.d ? { d: r.d } : r.y ? { y: r.y } : {}))
    .sort((a, c) => readWhen(a).localeCompare(readWhen(c)));
  if (status === 'read' && !reads.length) reads.push({});          // read once, date unknown
  const finished_at = status === 'read' ? lastReadDate(reads) : null;
  if (!newColumns() && books.length) return { finished_at };       // database not updated yet: keep the finish date only
  const active = status === 'reading' || (status === 'read' && formRereading);
  const pctText = $('f-pct').value.trim();
  const progress = active && pctText !== '' ? Math.round(Number(pctText) * 10) / 10 : null;
  const mark = active ? (audio ? $('f-time').value.trim() : $('f-page').value.trim()) || null : null;
  const before = editing || {};
  const changed = progress !== (before.progress ?? null) || mark !== (before.progress_mark ?? null);
  // The exact time of the latest activity, for "Recently updated" (21 November 2026; needs supabase/activity-time.sql).
  const wasActive = before.status === 'reading' || (before.status === 'read' && !!before.rereading);
  const activity = books.length && 'progress_at' in books[0]
    ? { progress_at: !active ? null : changed || !wasActive ? new Date().toISOString() : (before.progress_at || null) } : {};
  return {
    finished_at,
    reads,
    rereading: status === 'read' && formRereading,
    progress,
    progress_mark: mark,
    progress_on: progress == null && !mark ? null : changed ? today() : (before.progress_on || today()),
    started_at: active ? $('f-started').value || null : null,
    ...activity,
  };
}

function collect() {
  const audio = $('f-format').value === 'Audiobook';
  const val = (id) => $('f-' + id).value.trim();
  return {
    title: val('title'),
    author: val('author'),
    pub_year: val('year') ? Number(val('year')) : null,
    pages: !audio && val('pages') ? Number(val('pages')) : null,
    duration: audio && val('duration') ? val('duration') : null,
    language: $('f-language').value,
    format: $('f-format').value,
    // status: $('f-status').value,
    status: statusOf(),
    ownership: $('f-ownership').value,
    copies: audio ? [] : haveCopies.slice(),
    genres: picked.slice(),
    youtube_url: audio && val('youtube') ? val('youtube') : null,
    description: val('description') || null,
    // finished_at: $('f-status').value === 'read' && $('f-finished').value ? $('f-finished').value : null,
    ...readFields(audio),
    ...gpExtra(),                                   // e.g. the ISBN from a saved Goodreads page
    ...(hasSeries() ? { series: val('series') || null, series_no: val('series') ? seriesNumber(val('series-no')) : null } : {}),
    ...(hasArc() ? { arc: val('arc') || null, arc_no: val('arc') ? seriesNumber(val('arc-no')) : null } : {}),
    ...(hasContains() ? { contains: parseContains($('f-contains').value).length ? parseContains($('f-contains').value) : null } : {}),
  };
}

// Delete lives inside the form (not in the list), so it cannot be tapped by accident.
$('delete-book').addEventListener('click', async () => {
  const book = editing;
  if (!book || !confirm(`Delete \u201c${book.title}\u201d? This also removes its cover image.`)) return;
  const btn = $('delete-book');
  btn.disabled = true;
  try {
    await deleteBook(book);
    if (returnTo) { location.href = './'; return; }          // came from the public site: the book page is gone
    dlg.close();
    toast('Book deleted');
    await refresh();
  } catch (err) { handleErr(err); }
  finally { btn.disabled = false; }
});

$('book-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!validate()) return;
  addGenre($('f-genre-new').value);
  const saveBtn = $('save');
  saveBtn.disabled = true; saveBtn.textContent = 'Saving\u2026';
  let uploaded = null;
  try {
    const data = collect();
    const oldPath = editing ? editing.cover_path : null;
    if (newBlob) { uploaded = await uploadCover(newBlob); data.cover_path = uploaded; }
    else if (removeFlag) { data.cover_path = null; data.cover_url = null; }
    else data.cover_path = oldPath;
    // await saveBook(data, editing ? editing.id : null);
    // await saveBook(data, editing ? editing.id : null);   (21 November 2026: the saved row is kept for the reader file)
    const savedRow = await saveBook(data, editing ? editing.id : null);
    if (oldPath && (uploaded || removeFlag)) await removeCover(oldPath); // tidy the replaced file
    if (!editing) await fileAfterSave(savedRow);                          // a reader file picked while adding the book
    try { await gpAfterSave(); } catch (err2) { handleErr(err2); }       // books inside this one join its story arc
    if (goBackToBook()) return;            // came from the public site's Edit button: back to that book
    dlg.close();
    toast('Book saved');
    await refresh();
  } catch (err) {
    if (uploaded) removeCover(uploaded);  // do not leave an orphan file behind
    handleErr(err);
  } finally { saveBtn.disabled = false; saveBtn.textContent = 'Save book'; }
});

initImport({ getBooks: () => books, refresh, toast, statusBadge, badge });
initFileBox();   // Reader file box (21 November 2026)
initTools({ getBooks: () => books, refresh, toast, handleErr, hasSeries, hasArc, hasContains, seriesNumber, processImage });
initGoodreadsPage({
  getBooks: () => books, getEditing: () => editing, handleFile, handleImageUrl, toast, openPanel, hasSeries, hasArc, hasContains,
  processImage, refresh, handleErr,                // for Get its issues (21 November 2026)
  coverShown: () => !$('preview').hidden,
  getGenres: () => picked.slice(),
  knownGenre: (g) => [...GENRES, ...books.flatMap((b) => b.genres || [])].find((k) => k.toLowerCase().replace(/s$/, '') === g.toLowerCase().replace(/s$/, '')) || g,
  addGenres: (list) => {             // a name the site already uses (any capitals, singular or plural) is reused
    const known = [...GENRES, ...books.flatMap((b) => b.genres || [])];
    const key = (g) => g.toLowerCase().replace(/s$/, '');
    list.forEach((g) => { const use = known.find((k) => key(k) === key(g)) || g; if (!picked.some((p) => key(p) === key(use))) picked.push(use); });
    renderGenres();
  },
});

// ---------- start ----------
(async function boot() {
  if (!configured) { showLogin('Open js/config.js and add your Supabase URL and key first.'); return; }
  const session = await getSession();
  if (session) await showDash(); else showLogin();
  onAuth((event, s) => { if (!s && shown) showLogin('You have been signed out.'); });
})();
