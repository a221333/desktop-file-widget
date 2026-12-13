// Data sources and visible rows. Keep selection independent of recycled DOM nodes.
const basketList = $('#basket-list');
const lists = [recentList, favList, basketList];
const rows = new Map(lists.map((list) => [list, []]));
const keyOf = (path) => path.replace(/\//g, '\\').toLowerCase();
function unique(items) {
  const byPath = new Map();
  for (const item of items) {
    const key = keyOf(item.path);
    if (!byPath.has(key)) byPath.set(key, item);
  }
  return [...byPath.values()];
}
const fail = (error) => toast(String(error), [], 4000);
const sizeOf = (n) =>
  n == null
    ? '未知大小'
    : n < 1024
      ? n + ' B'
      : n < 1048576
        ? (n / 1024).toFixed(1) + ' KB'
        : (n / 1048576).toFixed(1) + ' MB';
const button = (text, action) =>
  Object.assign(document.createElement('button'), { textContent: text, onclick: action });
const show = (el, visible) => el.classList.toggle('hidden', !visible);
const visible = (el) => !el.classList.contains('hidden');
const selected = new Map();
let activeList = recentList,
  anchor = null,
  focusItem = null;
let recent = [],
  favorites = [],
  basket = [],
  catalog = { downloads: [], modified: [] };
let feed = 'recent',
  pending = false,
  loading = false,
  queued = false;
let gesture = null,
  nativeDrag = false,
  searchTicket = 0,
  searchTimer;
const busy = () => gesture || nativeDrag || $('#recycle').open || recycling || $('input.rename') || visible($('#preview'));
let trayHidden = false;
const frozen = () => trayHidden || busy() || selected.size > 1 || document.hidden;
const types = {
  PDF: /^pdf$/,
  Excel: /^(xlsx?|xlsm|csv|et)$/,
  Word: /^(docx?|wps|rtf)$/,
  CAD: /^(dwg|dxf|dwt)$/,
  图片: /^(png|jpe?g|gif|bmp|webp|tiff?|svg)$/,
};

// Compare adjacent names in sorted order, regardless of display order.
const nameHints = new WeakMap();
function compareNames(items) {
  const sorted = [...items].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const hints = new Map();
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1],
      b = sorted[i];
    if (a.name === b.name) {
      for (const item of [a, b]) {
        const parent = item.path.replaceAll('\\', '/').split('/').at(-2);
        hints.set(item, { parent });
      }
      continue;
    }
    const x = Array.from(a.name),
      y = Array.from(b.name);
    let start = 0,
      end = 0;
    const min = Math.min(x.length, y.length);
    while (start < min && x[start] === y[start]) start++;
    if (start < 3) continue;
    while (end < min - start && x.at(-1 - end) === y.at(-1 - end)) end++;
    for (const [item, chars] of [
      [a, x],
      [b, y],
    ]) {
      const part = chars.slice(start, chars.length - end).join('');
      if (part && part.length <= 10 && !hints.has(item)) hints.set(item, { part });
    }
  }
  return hints;
}

function paintName(el, raw, maxW) {
  const hint = el.dataset.difference;
  const tokens =
    /v\d+(?:\.\d+)*|(?:19|20)\d{2}[-.年]?\d{1,2}[-.月]?\d{1,2}日?|\d{2,}|修改版|最终版|盖章版|修订版|第\d+版/gi;
  const parts = raw.split(new RegExp('(' + tokens.source + ')', 'gi'));
  if (hint && !tokens.test(raw)) {
    const at = raw.indexOf(hint);
    if (at >= 0) parts.splice(0, 1, raw.slice(0, at), hint, raw.slice(at + hint.length));
  }
  el.replaceChildren();
  const important = parts.filter((_, i) => i % 2).join('');
  const width = (str) => Array.from(str).reduce((n, ch) => n + charW(ch), 0);
  if (!important || width(important) > maxW - 6) {
    el.textContent = middleEllipsis(raw, maxW);
    return;
  }
  let spare = maxW - width(important);
  const widths = parts.map((p, i) => (i % 2 ? 0 : width(p)));
  const budgets = widths.map(() => 0);
  // Distribute remaining space, keeping short segments (especially extensions) intact.
  while (spare > 0 && widths.some((n, i) => n > budgets[i])) {
    for (let i = 0; i < parts.length && spare > 0; i += 2)
      if (widths[i] > budgets[i]) {
        budgets[i]++;
        spare--;
      }
  }
  parts.forEach((part, i) => {
    if (i % 2) el.append(Object.assign(document.createElement('mark'), { textContent: part }));
    else el.append(middleEllipsis(part, budgets[i]));
  });
}

// Only create a few rows beyond the scroll viewport. Reuse unchanged cards.
function render(list) {
  if (trayHidden || gesture || list.querySelector('.rename')) return;
  const items = rows.get(list),
    body = list.parentElement;
  const cols = settings.singleColumn ? 1 : Math.max(1, Math.floor((list.clientWidth + 8) / 178));
  const count = Math.ceil(items.length / cols);
  const first = Math.max(0, Math.min(count - 1, Math.floor(body.scrollTop / 76)) - 2);
  const last = Math.min(count, first + Math.ceil(body.clientHeight / 76) + 5);
  const old = new Map([...list.children].map((el) => [el.dataset.key, el]));
  const nodes = [];
  for (let i = first * cols; body.clientHeight && i < Math.min(items.length, last * cols); i++) {
    const item = items[i],
      key = keyOf(item.path);
    let tile = old.get(key);
    const hint = nameHints.get(list)?.get(item);
    const signature = JSON.stringify([item, list === recentList ? null : i, hint]);
    if (!tile || tile.signature !== signature) {
      tile?.remove();
      tile =
        list === recentList
          ? renderRecent(item)
          : list === favList
            ? renderFavorite(item, i)
            : renderBasket(item);
      tile.dataset.key = key;
      tile.signature = signature;
      if (hint?.parent) tile.querySelector('.sub').prepend(hint.parent + ' · ');
      if (hint?.part) tile.querySelector('.name').dataset.difference = hint.part;
      paintName(tile.querySelector('.name'), item.name, nameBudget());
    }
    tile.classList.toggle('selected', selected.has(key));
    nodes.push(tile);
    old.delete(key);
  }
  list.style.paddingTop = first * 76 + 'px';
  list.style.paddingBottom = Math.max(0, count - last) * 76 + 'px';
  for (const tile of old.values()) tile.remove();
  nodes.forEach((tile, i) => {
    if (list.children[i] !== tile) list.insertBefore(tile, list.children[i] || null);
  });
}

const icons = new Map();
let inFlight = 0;
function queueIcon(tile, item) {
  tile.querySelector('.ico').innerHTML = fallbackIcon(item);
  if (item.missing) return;
  icons.set(tile, item);
  queueMicrotask(pumpIcons);
}
function pumpIcons() {
  while (inFlight < 4 && icons.size) {
    const [tile, item] = icons.entries().next().value;
    icons.delete(tile);
    if (!tile.isConnected) continue;
    inFlight++;
    setIcon(tile.querySelector('.ico'), item).finally(() => {
      inFlight--;
      pumpIcons();
    });
  }
}

for (const list of lists) {
  const body = list.parentElement;
  let raf;
  const update = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => render(list));
  };
  body.addEventListener('scroll', update, { passive: true });
  new ResizeObserver(update).observe(body);
}

function setRows(list, items) {
  nameHints.set(list, compareNames(items));
  rows.set(list, items);
  render(list);
  show($('#' + list.id.replace('list', 'empty')), !items.length);
}

async function filter(reset = false) {
  const ticket = ++searchTicket;
  const q = $('#query').value.trim().toLowerCase(),
    type = $('#type').value,
    days = +$('#days').value;
  const local = new Date();
  local.setHours(0, 0, 0, 0);
  const since = new Date(local);
  since.setDate(since.getDate() - (days === 7 ? 6 : days === 2 ? 1 : 0));
  let items =
    feed === 'recent' ? recent : feed === 'pinned' ? recent.filter((i) => i.pinned) : catalog[feed];
  if (q) {
    items = unique([
      ...items,
      ...recent,
      ...favorites,
      ...basket,
      ...catalog.downloads,
      ...catalog.modified,
    ]);
    const matches = new Set(
      /^[a-z0-9]+$/.test(q)
        ? await invoke('search_files', { names: items.map((i) => i.name), query: q })
        : [],
    );
    if (ticket !== searchTicket) return;
    items = items.filter(
      (item, i) => matches.has(i) || (item.name + '\n' + item.path).toLowerCase().includes(q),
    );
  }
  if (type) items = items.filter((i) => (type === '文件夹' ? i.isDir : types[type].test(i.ext)));
  if (days) items = items.filter((i) => i.time >= +since && (days !== 2 || i.time < +local));
  if (frozen()) {
    pending = true;
    return;
  }
  if (reset) recentList.parentElement.scrollTop = 0;
  $('#recent-empty').textContent = q || days || type ? '没有匹配的文件' : '暂无记录';
  setRows(recentList, items);
  if (activeList === recentList && focusItem && !items.some((i) => samePath(i.path, focusItem.path)))
    clearSelection();
}

function changeFilter() {
  clearSelection();
  activeList = recentList;
  filter(true).catch(fail);
}
$('#sources').onclick = (e) => {
  if (!e.target.dataset.feed || settings.privacyMode) return;
  feed = e.target.dataset.feed;
  for (const b of $('#sources').children) b.classList.toggle('active', b === e.target);
  $('#query').value = '';
  changeFilter();
};
function find(open) {
  if (settings.privacyMode) return;
  show($('#filters'), open);
  if (open) $('#query').focus();
  else {
    for (const el of $('#filters').children) el.value = '';
    changeFilter();
  }
}
$('#find').onclick = () => find(!visible($('#filters')));
$('#query').oninput = () => {
  clearTimeout(searchTimer);
  ++searchTicket;
  searchTimer = setTimeout(changeFilter, 150);
};
$('#type').onchange = $('#days').onchange = changeFilter;

async function loadRecent() {
  if (frozen()) {
    pending = true;
    return;
  }
  if (loading) {
    queued = true;
    return;
  }
  loading = true;
  $('#btn-refresh').classList.add('spin');
  try {
    recent = await invoke('get_recent');
    await filter();
  } catch (e) {
    fail(e);
  } finally {
    loading = false;
    $('#btn-refresh').classList.remove('spin');
    if (queued) {
      queued = false;
      loadRecent();
    }
  }
}
async function loadFavorites() {
  const data = await invoke('get_favorites');
  if (gesture || trayHidden) {
    pending = true;
    return;
  }
  favorites = data;
  setRows(favList, favorites);
  if ($('#query').value) filter().catch(fail);
}
async function loadCatalog(refresh = false) {
  if (!refresh && frozen()) {
    pending = true;
    return;
  }
  catalog = await invoke('catalog', { refresh });
  $('#errors').textContent = (catalog.errors || []).join(' · ');
  if (feed === 'downloads' || feed === 'modified' || $('#query').value) await filter();
}
function resume() {
  if (!frozen() && pending) {
    pending = false;
    loadRecent();
    loadCatalog().catch(fail);
    loadFavorites().catch(fail);
  }
}
function refreshAll() {
  clearSelection();
  loadRecent();
  loadFavorites().catch(fail);
  loadCatalog(true).catch(fail);
  updateBasket();
}
function applySettings() {
  if (settings.privacyMode) {
    cancelRecycle();
    cancelGesture();
    clearSelection();
    hideTip();
    hideMenu();
    closePreview();
    show($('#options'), false);
    show($('#toast'), false);
    findReset();
  }
  for (const list of lists) render(list);
  if (visible($('#options'))) options();
  if (!settings.privacyMode) resume();
}
function findReset() {
  for (const el of $('#filters').children) el.value = '';
  show($('#filters'), false);
  filter().catch(fail);
}

function options() {
  show($('#options'), true);
  $('#key').value = settings.hotkey || '';
  for (const id of ['autoHide', 'tips']) $('#' + id).checked = !!settings[id];
  const roots = settings.roots || [];
  const save = (roots) => invoke('set_roots', { roots }).catch(fail);
  $('#roots').replaceChildren(
    ...roots.map((root, index) => {
      const row = document.createElement('div');
      const box = Object.assign(document.createElement('input'), {
        type: 'checkbox',
        checked: root.recursive,
      });
      box.onchange = () =>
        save(roots.map((r, i) => (i === index ? { ...r, recursive: box.checked } : r)));
      row.append(
        root.path,
        document.createElement('br'),
        box,
        '包含子目录',
        button('移除', () => save(roots.filter((_, i) => i !== index))),
      );
      return row;
    }),
  );
}
$('#watch').onclick = async () => {
  const path = await invoke('plugin:dialog|open', { options: { directory: true, multiple: false } });
  const roots = settings.roots || [];
  if (path && !roots.some((r) => samePath(path, r.path)))
    await invoke('set_roots', { roots: [...roots, { path, recursive: false }] }).catch(fail);
};
$('#done').onclick = () => show($('#options'), false);
for (const id of ['autoHide', 'tips']) $('#' + id).onchange = (e) => setSetting(id, e.target.checked);
$('#bind').onclick = () => {
  const key = $('#key').value.trim();
  if (key && !/^(ctrl|control|alt|shift|super|meta)\+/i.test(key))
    return toast('请输入带修饰键的组合，如 Alt+Q');
  invoke('shortcut', { key })
    .then(() => toast(key ? '快捷键已保存' : '已关闭快捷键'))
    .catch(fail);
};
