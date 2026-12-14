/* =====================================================
   Rayonnance Internal App Hub
   ===================================================== */

const STORAGE_KEY = 'rayonnance_links';
const PROFILE_KEY = 'rayonnance_profile';
const PROFILES_KEY = 'rayonnance_profiles';
const DEFAULT_PROFILE = 'rayonnance';

// ── State ──────────────────────────────────────────────
let links = [];
let profile = localStorage.getItem(PROFILE_KEY) || DEFAULT_PROFILE;
let activeTag = 'all';
let searchQuery = '';
let pendingDeleteId = null;
let dragId = null;
let pushChain = Promise.resolve();

// ── Persistence: localStorage cache ────────────────────
// The default profile keeps the original key so existing browsers keep their links.
function localKey(p) {
  return p === DEFAULT_PROFILE ? STORAGE_KEY : `${STORAGE_KEY}:${p}`;
}

function loadLocal() {
  try {
    const parsed = JSON.parse(localStorage.getItem(localKey(profile)));
    links = Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    links = [];
  }
}

function saveLinks() {
  localStorage.setItem(localKey(profile), JSON.stringify(links));
  pushToServer();
}

function knownProfiles() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem(PROFILES_KEY)) || []; } catch (_) { /* ignore */ }
  return Array.from(new Set([DEFAULT_PROFILE, profile, ...list])).sort();
}

function rememberProfiles(names) {
  localStorage.setItem(PROFILES_KEY, JSON.stringify(Array.from(new Set([...knownProfiles(), ...names]))));
}

// ── Persistence: server sync (only when served by server.py) ──
const apiUrl = p => `api/profiles/${encodeURIComponent(p)}`;

// Static hosts (GitHub Pages, file://) answer with HTML or fail: that means "local only".
async function apiFetch(url, opts) {
  const r = await fetch(url, { cache: 'no-store', ...opts });
  if (!(r.headers.get('content-type') || '').includes('application/json')) throw new Error('no api');
  return r;
}

function setSync(state, detail) {
  const el = document.getElementById('sync-status');
  const labels = { synced: '● synced', saving: '● saving…', local: '○ local only', error: '● sync failed' };
  el.textContent = labels[state];
  el.className = 'sync-status ' + state;
  el.title = detail || (state === 'local' ? 'No server: links are kept in this browser only.' : `Profile "${profile}" on the server.`);
}

// shortcut: last write wins between devices; add version checks if two people edit the same profile at once.
function pushToServer() {
  const p = profile, body = JSON.stringify(links);
  setSync('saving');
  pushChain = pushChain.then(async () => {
    try {
      const r = await apiFetch(apiUrl(p), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
      if (!r.ok) throw new Error((await r.json()).error || r.status);
      setSync('synced');
    } catch (err) {
      setSync(err.message === 'no api' ? 'local' : 'error', String(err.message));
    }
  });
}

async function pullFromServer() {
  await pushChain; // never let a pull overwrite a save still in flight
  const p = profile;
  try {
    const list = await apiFetch('api/profiles');
    rememberProfiles(await list.json());
    renderProfiles();
    const r = await apiFetch(apiUrl(p));
    if (p !== profile) return; // user switched profile meanwhile
    if (r.status === 404) {
      if (links.length) pushToServer(); else setSync('synced'); // first time: upload this browser's copy
      return;
    }
    if (!r.ok) throw new Error(r.status);
    links = await r.json();
    localStorage.setItem(localKey(profile), JSON.stringify(links));
    setSync('synced');
    render();
  } catch (err) {
    setSync(err.message === 'no api' ? 'local' : 'error', String(err.message));
  }
}

// ── Profiles ───────────────────────────────────────────
// Brand per profile; any other profile gets the Fardon HQ look with its own name.
const THEMES = {
  rayonnance: { name: 'Rayonnance', sub: 'Internal Applications', accent: '#0693e3', icon: 'favicon.ico' },
  'fardon-hq': { name: 'Fardon HQ', sub: 'Internal Services', accent: '#C9A84C', icon: 'icons/fardon-hq/favicon.ico' },
};

function applyTheme() {
  const t = THEMES[profile] || { ...THEMES['fardon-hq'], name: profile };
  document.querySelector('.brand-name').textContent = t.name;
  document.querySelector('.brand-sub').textContent = t.sub;
  document.documentElement.style.setProperty('--accent', t.accent);
  document.title = `${t.name} — ${t.sub}`;
  document.querySelector('link[rel="icon"]').href = t.icon;
}

function renderProfiles() {
  applyTheme();
  const sel = document.getElementById('profile-select');
  sel.innerHTML = '';
  knownProfiles().forEach(p => sel.add(new Option(p, p, false, p === profile)));
  sel.add(new Option('+ New profile…', '__new__'));
}

function switchProfile(p) {
  profile = p;
  localStorage.setItem(PROFILE_KEY, p);
  rememberProfiles([p]);
  activeTag = 'all';
  loadLocal();
  renderProfiles();
  render();
  pullFromServer();
}

function newProfile() {
  const raw = prompt('New profile name (e.g. fardon-hq):');
  const name = (raw || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  if (name) switchProfile(name); else renderProfiles();
}

// ── ID generation ──────────────────────────────────────
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ── Tag helpers ────────────────────────────────────────
function allTags() {
  const set = new Set();
  links.forEach(l => (l.tags || []).forEach(t => set.add(t)));
  return Array.from(set).sort();
}

// ── Filtering ──────────────────────────────────────────
function matches(l, tag) {
  if (tag !== 'all' && !(l.tags || []).includes(tag)) return false;
  if (!searchQuery) return true;
  const q = searchQuery.toLowerCase();
  return [l.name, l.description, l.login, l.url, ...(l.tags || [])]
    .some(s => (s || '').toLowerCase().includes(q));
}

// Pinned first, otherwise the saved (drag-and-drop) order.
function filteredLinks() {
  return links.filter(l => matches(l, activeTag)).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
}

// ── Render: Tabs ───────────────────────────────────────
function renderTabs() {
  const bar = document.getElementById('tab-bar');
  bar.innerHTML = '';
  ['all', ...allTags()].forEach(tag => {
    const count = links.filter(l => matches(l, tag)).length;
    bar.appendChild(makeTab(tag, tag === 'all' ? 'All' : tag, count));
  });
}

function makeTab(tag, label, count) {
  const btn = document.createElement('button');
  btn.className = 'tab' + (tag === activeTag ? ' active' : '');
  btn.dataset.tag = tag;
  btn.innerHTML = `${escHtml(label)}<span class="tab-badge">${count}</span>`;
  btn.addEventListener('click', () => {
    activeTag = tag;
    render();
  });
  return btn;
}

// ── Render: Cards ──────────────────────────────────────
function renderCards() {
  const grid = document.getElementById('card-grid');
  const empty = document.getElementById('empty-state');
  const visible = filteredLinks();

  grid.innerHTML = '';
  empty.style.display = visible.length ? 'none' : 'block';
  visible.forEach(link => grid.appendChild(makeCard(link)));
}

function cardButton(cls, title, text, onClick) {
  const btn = document.createElement('button');
  btn.className = 'card-btn ' + cls;
  btn.title = title;
  btn.setAttribute('aria-label', title);
  btn.textContent = text;
  btn.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
  return btn;
}

function makeCard(link) {
  const wrapper = document.createElement('div');
  wrapper.className = 'card-wrapper' + (link.pinned ? ' pinned' : '');
  wrapper.draggable = true;
  wrapper.dataset.id = link.id;

  const a = document.createElement('a');
  a.className = 'card' + (link.login ? ' has-login' : '');
  a.href = link.url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.draggable = false;
  // Opening a card copies its login, ready to paste on the sign-in page.
  if (link.login) a.addEventListener('click', () => copyText(link.login, `Login "${link.login}" copied`));

  const tagPills = (link.tags || [])
    .map(t => `<span class="tag-pill">${escHtml(t)}</span>`)
    .join('');

  a.innerHTML = `
    <div class="card-icon">${escHtml(link.icon || '🔗')}</div>
    <div class="card-name">${escHtml(link.name)}</div>
    ${link.description ? `<div class="card-desc">${escHtml(link.description)}</div>` : ''}
    ${tagPills ? `<div class="card-tags">${tagPills}</div>` : ''}
  `;
  wrapper.appendChild(a);

  if (link.login) {
    const login = document.createElement('button');
    login.className = 'card-login';
    login.title = 'Copy login';
    login.textContent = `👤 ${link.login}`;
    login.addEventListener('click', () => copyText(link.login, `Login "${link.login}" copied`));
    wrapper.appendChild(login);
  }

  const actions = document.createElement('div');
  actions.className = 'card-actions';
  actions.append(
    cardButton('pin' + (link.pinned ? ' on' : ''), link.pinned ? 'Unpin' : 'Pin to top', '★', () => togglePin(link.id)),
    cardButton('edit', 'Edit', '✎', () => openModal(link.id)),
    cardButton('delete', 'Delete', '✕', () => askDelete(link.id, link.name)),
  );
  wrapper.appendChild(actions);

  // Drag and drop: move the dragged link to the drop target's position.
  wrapper.addEventListener('dragstart', e => {
    dragId = link.id;
    e.dataTransfer.effectAllowed = 'move';
    wrapper.classList.add('dragging');
  });
  wrapper.addEventListener('dragend', () => { dragId = null; wrapper.classList.remove('dragging'); });
  wrapper.addEventListener('dragover', e => {
    if (dragId && dragId !== link.id) { e.preventDefault(); wrapper.classList.add('drop-target'); }
  });
  wrapper.addEventListener('dragleave', () => wrapper.classList.remove('drop-target'));
  wrapper.addEventListener('drop', e => {
    e.preventDefault();
    wrapper.classList.remove('drop-target');
    moveLink(dragId, link.id);
  });

  return wrapper;
}

function moveLink(fromId, toId) {
  const from = links.findIndex(l => l.id === fromId);
  if (from === -1 || fromId === toId) return;
  const [item] = links.splice(from, 1);
  links.splice(links.findIndex(l => l.id === toId), 0, item);
  saveLinks();
  render();
}

function togglePin(id) {
  const link = links.find(l => l.id === id);
  if (!link) return;
  link.pinned = !link.pinned;
  saveLinks();
  render();
}

// ── Full render ────────────────────────────────────────
function render() {
  renderTabs();
  renderCards();
}

// ── Modal ──────────────────────────────────────────────
function openModal(id) {
  const overlay = document.getElementById('modal-overlay');
  const title = document.getElementById('modal-title');
  const errEl = document.getElementById('form-error');

  errEl.style.display = 'none';
  errEl.textContent = '';

  if (id) {
    const link = links.find(l => l.id === id);
    if (!link) return;
    title.textContent = 'Edit Application';
    document.getElementById('field-id').value = link.id;
    document.getElementById('field-icon').value = link.icon || '';
    document.getElementById('field-name').value = link.name;
    document.getElementById('field-url').value = link.url;
    document.getElementById('field-login').value = link.login || '';
    document.getElementById('field-description').value = link.description || '';
    document.getElementById('field-tags').value = (link.tags || []).join(', ');
  } else {
    title.textContent = 'Add Application';
    document.getElementById('link-form').reset();
    document.getElementById('field-id').value = '';
  }

  overlay.style.display = 'flex';
  document.getElementById('field-name').focus();
}

function closeModal() {
  document.getElementById('modal-overlay').style.display = 'none';
}

// ── Save card (add / edit) ─────────────────────────────
function saveCard(e) {
  e.preventDefault();

  const errEl = document.getElementById('form-error');
  errEl.style.display = 'none';

  const id = document.getElementById('field-id').value;
  const name = document.getElementById('field-name').value.trim();
  const url = document.getElementById('field-url').value.trim();
  const login = document.getElementById('field-login').value.trim();
  const description = document.getElementById('field-description').value.trim();
  const icon = document.getElementById('field-icon').value.trim() || '🔗';
  const tagsRaw = document.getElementById('field-tags').value;
  const tags = tagsRaw.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);

  if (!name) { showFormError('Name is required.'); return; }
  if (!url) { showFormError('URL is required.'); return; }

  try { new URL(url); } catch (_) {
    showFormError('Please enter a valid URL (include https://).');
    return;
  }

  const fields = { name, url, login, description, icon, tags };
  if (id) {
    const idx = links.findIndex(l => l.id === id);
    if (idx !== -1) links[idx] = { ...links[idx], ...fields };
  } else {
    links.push({ id: uid(), ...fields });
  }

  saveLinks();
  closeModal();
  render();
}

function showFormError(msg) {
  const errEl = document.getElementById('form-error');
  errEl.textContent = msg;
  errEl.style.display = 'block';
}

// ── Delete ─────────────────────────────────────────────
function askDelete(id, name) {
  pendingDeleteId = id;
  document.getElementById('confirm-name').textContent = name;
  document.getElementById('confirm-bar').style.display = 'flex';
}

function confirmDelete() {
  if (!pendingDeleteId) return;
  links = links.filter(l => l.id !== pendingDeleteId);
  saveLinks();
  pendingDeleteId = null;
  document.getElementById('confirm-bar').style.display = 'none';
  // If active tag no longer has any links, reset to 'all'
  if (activeTag !== 'all' && !allTags().includes(activeTag)) {
    activeTag = 'all';
  }
  render();
}

function cancelDelete() {
  pendingDeleteId = null;
  document.getElementById('confirm-bar').style.display = 'none';
}

// ── Export ─────────────────────────────────────────────
function exportJSON() {
  const date = new Date().toISOString().slice(0, 10);
  const data = JSON.stringify(links, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${profile}-links-${date}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ── Import (into the current profile) ──────────────────
function importJSON(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!Array.isArray(parsed)) throw new Error('Expected a JSON array.');

      // Validate each entry has at minimum a name and url
      parsed.forEach((item, i) => {
        if (!item.name || !item.url) throw new Error(`Item ${i + 1} is missing name or url.`);
        if (!item.id) item.id = uid();
        if (!item.tags) item.tags = [];
        if (!item.icon) item.icon = '🔗';
      });

      const msg = `Import ${parsed.length} links into profile "${profile}".\n\nOK = replace the existing list, Cancel = merge.`;
      if (confirm(msg)) {
        links = parsed;
      } else {
        // Merge: add items whose ID doesn't already exist
        const existingIds = new Set(links.map(l => l.id));
        const newItems = parsed.filter(l => !existingIds.has(l.id));
        links = [...links, ...newItems];
      }

      saveLinks();
      activeTag = 'all';
      render();
    } catch (err) {
      alert('Import failed: ' + err.message);
    }
  };
  reader.readAsText(file);
}

// ── Utilities ──────────────────────────────────────────
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// navigator.clipboard needs HTTPS (e.g. tailscale serve); plain http falls back to execCommand.
async function copyText(text, message) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    ok = document.execCommand('copy');
    ta.remove();
  }
  toast(ok ? message : 'Could not copy to clipboard');
}

function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 1800);
}

const isTyping = el => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');

// ── Init & event wiring ────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  loadLocal();
  renderProfiles();
  render();
  pullFromServer();

  // Pick up changes made on another device when coming back to the tab.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pullFromServer();
  });

  // Header
  document.getElementById('btn-add').addEventListener('click', () => openModal(null));
  document.getElementById('btn-export').addEventListener('click', exportJSON);
  document.getElementById('profile-select').addEventListener('change', e => {
    if (e.target.value === '__new__') newProfile(); else switchProfile(e.target.value);
  });

  // Import file input
  document.getElementById('import-file').addEventListener('change', e => {
    importJSON(e.target.files[0]);
    e.target.value = ''; // reset so same file can be re-imported
  });

  // Modal
  document.getElementById('link-form').addEventListener('submit', saveCard);
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-cancel').addEventListener('click', closeModal);
  document.getElementById('modal-overlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeModal();
  });

  // Delete confirmation
  document.getElementById('confirm-yes').addEventListener('click', confirmDelete);
  document.getElementById('confirm-no').addEventListener('click', cancelDelete);

  // Search: Enter opens the first match, Escape clears.
  const search = document.getElementById('search-input');
  search.addEventListener('input', e => {
    searchQuery = e.target.value.trim();
    render();
  });
  search.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const first = document.querySelector('#card-grid .card');
      if (first) first.click();
    } else if (e.key === 'Escape') {
      search.value = '';
      searchQuery = '';
      search.blur();
      render();
    }
  });

  // Keyboard: "/" focuses search, Escape closes modal / confirm bar
  document.addEventListener('keydown', e => {
    if (e.key === '/' && !isTyping(document.activeElement)) {
      e.preventDefault();
      search.focus();
      search.select();
    } else if (e.key === 'Escape') {
      closeModal();
      cancelDelete();
    }
  });
});
