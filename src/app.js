/* 桌面文件小组件 —— 前端（Tauri） */
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const currentWebview = window.__TAURI__.webviewWindow.getCurrentWebviewWindow();

const $ = (s) => document.querySelector(s);
const recentList = $('#recent-list');
const favList = $('#fav-list');
const favCard = $('#fav-card');
let settings = { opacity: 'medium', ocBuild: false };

// ---------------------------------------------------------------------------
// 工具函数
// ---------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, '0');
function fmtTime(ms) {
  const d = new Date(ms);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// 按显示宽度做“中间省略”：保留开头、结尾和扩展名
const charW = (c) => (/[\u2e80-\uffff]/.test(c) ? 2 : 1);
function nameBudget() {
  const gw = recentList.clientWidth || favList.clientWidth || 410;
  const cols = settings.singleColumn ? 1 : Math.max(1, Math.floor((gw + 8) / 178));
  const tileW = (gw - (cols - 1) * 8) / cols;
  const textW = Math.max(90, tileW - 56);
  return Math.max(24, Math.floor(textW / 6.8) * 2);
}
function middleEllipsis(name, maxW = nameBudget()) {
  const chars = Array.from(name);
  const width = chars.reduce((s, c) => s + charW(c), 0);
  if (width <= maxW) return name;
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : '';
  const base = Array.from(ext ? name.slice(0, dot) : name);
  const budget = maxW - ext.length - 3;
  if (budget < 6) return chars.slice(0, Math.max(4, Math.floor(maxW / 2) - 2)).join('') + '...' + ext;
  const headW = Math.ceil(budget * 0.6), tailW = budget - headW;
  let head = '', w = 0;
  for (const c of base) { if (w + charW(c) > headW) break; head += c; w += charW(c); }
  let tail = ''; w = 0;
  for (let i = base.length - 1; i >= 0; i--) { if (w + charW(base[i]) > tailW) break; tail = base[i] + tail; w += charW(base[i]); }
  return `${head}...${tail}${ext}`;
}
function refreshNames() {
  const maxW = nameBudget();
  for (const tile of document.querySelectorAll('.tile')) {
    const raw = tile.dataset.rawName;
    const nameEl = tile.querySelector('.name');
    if (raw && nameEl && !tile.querySelector('input.rename')) {
      paintName(nameEl, raw, maxW);
    }
  }
}

// 系统图标获取失败时的彩色兜底图标
const FALLBACK = [
  [/^(xlsx?|et|csv)$/, '#1f9d55', 'S'],
  [/^(docx?|wps|rtf)$/, '#2f6fde', 'W'],
  [/^(pptx?|dps)$/, '#e8672c', 'P'],
  [/^pdf$/, '#e2364b', 'PDF'],
  [/^(png|jpe?g|gif|bmp|webp|svg)$/, '#8e5be8', '图'],
  [/^(zip|rar|7z)$/, '#c99a12', 'Z'],
  [/^(txt|md)$/, '#5b6b82', 'T'],
];
function fallbackIcon(item) {
  if (item.isDir) {
    return '<svg viewBox="0 0 24 24"><path fill="#f5b938" d="M2 6a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/><path fill="#fcd462" d="M2 9h20v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/></svg>';
  }
  const hit = FALLBACK.find(([re]) => re.test(item.ext || ''));
  const [color, label] = hit ? [hit[1], hit[2]] : ['#7c8aa0', (item.ext || '?').slice(0, 3).toUpperCase()];
  const fs = label.length > 2 ? 6.5 : label.length > 1 ? 8 : 11;
  return `<svg viewBox="0 0 24 24"><rect x="3" y="1.5" width="18" height="21" rx="3" fill="${color}"/>` +
    `<text x="12" y="15.5" text-anchor="middle" font-size="${fs}" font-weight="700" fill="#fff" font-family="Arial">${label}</text></svg>`;
}

async function setIcon(el, item) {
  el.innerHTML = fallbackIcon(item);
  if (item.missing) return;
  try {
    const url = await invoke('get_icon', { path: item.path, isDir: item.isDir });
    if (url) {
      const img = new Image();
      img.src = url;
      img.draggable = false;
      el.replaceChildren(img);
    }
  } catch { /* 使用兜底图标 */ }
}

function makeTile(item, title, sub) {
  const tile = document.createElement('div');
  tile.className = 'tile';
  tile.dataset.rawName = item.name;
  tile.innerHTML = '<div class="ico"></div><div class="meta"><div class="name"></div><div class="sub"></div></div>';
  tile.querySelector('.name').textContent = title;
  tile.querySelector('.sub').textContent = sub;
  tile.addEventListener('mouseenter', () => scheduleTip(tile, item));
  tile.addEventListener('mouseleave', leaveTip);
  tile.addEventListener('mousedown', hideTip);
  queueIcon(tile, item);
  return tile;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
  }
  toast('已复制');
}

// ---------------------------------------------------------------------------
// 提示条
// ---------------------------------------------------------------------------
let toastTimer = null;
function toast(msg, buttons = [], ms = 2200) {
  const el = $('#toast');
  clearTimeout(toastTimer);
  el.replaceChildren();
  const text = document.createElement('div');
  text.textContent = msg;
  el.appendChild(text);
  if (buttons.length) {
    const row = document.createElement('div');
    row.className = 'row';
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.textContent = b.label;
      if (b.primary) btn.className = 'primary';
      btn.onclick = () => { el.classList.add('hidden'); b.action && b.action(); };
      row.appendChild(btn);
    }
    el.appendChild(row);
  } else {
    toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
  }
  el.classList.remove('hidden');
}

// ---------------------------------------------------------------------------
// 打开 / 定位（含 OneCommander 处理）
// ---------------------------------------------------------------------------
async function pickOneCommander() {
  const p = await invoke('plugin:dialog|open', {
    options: { title: '选择 OneCommander.exe', multiple: false, directory: false, filters: [{ name: 'OneCommander', extensions: ['exe'] }] },
  });
  if (!p) return false;
  await invoke('set_setting', { key: 'ocPath', value: p });
  return true;
}

async function runPathAction(cmd, path, forceSystem = false) {
  try {
    await invoke(cmd, { path, forceSystem });
  } catch (err) {
    const msg = String(err);
    if (msg.includes('OC_NOT_FOUND')) {
      toast('没有找到 OneCommander，请指定 OneCommander.exe 的位置', [
        { label: '取消' },
        { label: '用资源管理器', action: () => runPathAction(cmd, path, true) },
        { label: '选择…', primary: true, action: async () => { if (await pickOneCommander()) runPathAction(cmd, path); } },
      ]);
    } else {
      toast(msg, [], 3500);
    }
  }
}
const openPath = (p, force) => runPathAction('open_path', p, force);
const revealPath = (p, force) => runPathAction('reveal', p, force);
const useOC = () => settings.ocBuild && settings.useOneCommander;

// ---------------------------------------------------------------------------
// 菜单（页面内实现）
// ---------------------------------------------------------------------------
const menuEl = $('#menu');
function showMenu(x, y, items) {
  hideTip();
  menuEl.replaceChildren();
  for (const it of items) {
    if (it === '-') { menuEl.appendChild(Object.assign(document.createElement('div'), { className: 'sep' })); continue; }
    if (it.title) { menuEl.appendChild(Object.assign(document.createElement('div'), { className: 'title', textContent: it.title })); continue; }
    const mi = document.createElement('div');
    mi.className = 'mi' + (it.disabled ? ' disabled' : '');
    const ck = document.createElement('span');
    ck.className = 'ck';
    ck.textContent = it.checked ? '✓' : '';
    const label = document.createElement('span');
    label.textContent = it.label;
    mi.append(ck, label);
    if (it.sub) mi.appendChild(Object.assign(document.createElement('span'), { className: 'sub', textContent: it.sub }));
    mi.addEventListener('click', () => { hideMenu(); it.action && it.action(); });
    menuEl.appendChild(mi);
  }
  menuEl.classList.remove('hidden');
  const r = menuEl.getBoundingClientRect();
  menuEl.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + 'px';
  menuEl.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + 'px';
}
function hideMenu() { menuEl.classList.add('hidden'); }
document.addEventListener('pointerdown', (e) => { if (!menuEl.contains(e.target)) hideMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { hideMenu(); hideTip(); } });
window.addEventListener('blur', () => { hideMenu(); hideTip(); });
document.addEventListener('contextmenu', (e) => e.preventDefault()); // 屏蔽浏览器默认菜单

const setSetting = (key, value) => invoke('set_setting', { key, value }).catch((e) => toast(String(e)));

function showAppMenu(x, y) {
  const s = settings;
  const items = [
    { label: '快捷键、预览与监控目录…', action: options },
    { title: '背景不透明度' },
    { label: '低（更通透）', checked: s.opacity === 'low', action: () => setSetting('opacity', 'low') },
    { label: '中', checked: s.opacity === 'medium', action: () => setSetting('opacity', 'medium') },
    { label: '高（更清晰）', checked: s.opacity === 'high', action: () => setSetting('opacity', 'high') },
    '-',
    { label: '始终置顶', checked: s.alwaysOnTop, action: () => setSetting('alwaysOnTop', !s.alwaysOnTop) },
    { label: '开机自启', checked: s.autoStart, action: () => setSetting('autoStart', !s.autoStart) },
    { label: '最近列表包含文件夹', checked: s.includeFolders, action: () => setSetting('includeFolders', !s.includeFolders) },
    { label: '单列显示（显示更长文件名）', checked: s.singleColumn, action: () => setSetting('singleColumn', !s.singleColumn) },
    { label: '隐私模式（隐藏文件名）', checked: s.privacyMode, action: () => setSetting('privacyMode', !s.privacyMode) },
  ];
  if (s.ocBuild) {
    items.push('-',
      { label: '用 OneCommander 打开文件夹', checked: s.useOneCommander, action: () => setSetting('useOneCommander', !s.useOneCommander) },
      { label: '记录从 OneCommander 打开的文件', checked: s.trackOneCommander, action: () => setSetting('trackOneCommander', !s.trackOneCommander) },
      { label: '设置 OneCommander 路径…', sub: s.ocPath ? s.ocPath.split(/[\\/]/).slice(-2).join('\\') : '自动检测', action: pickOneCommander });
  }
  items.push('-',
    { label: '恢复已移除的最近文件', disabled: !s.hiddenCount, sub: s.hiddenCount ? `${s.hiddenCount} 项` : '', action: () => invoke('restore_hidden') },
    { label: '重置窗口位置', action: () => invoke('reset_position') },
    { label: '检查更新', action: () => checkUpdate(true) },
    { label: '隐藏到托盘', action: () => invoke('hide_window') },
    { label: '退出', action: () => invoke('quit') },
    { title: `版本 ${s.version || ''}${s.ocBuild ? ' · OneCommander 版' : ''}` });
  showMenu(x, y, items);
}

function showRecentMenu(e, item) {
  showMenu(e.clientX, e.clientY, [
    ...fileActions(item),
    { label: '打开', action: () => openPath(item.path) },
    { label: useOC() ? '在 OneCommander 中定位' : '定位文件', action: () => revealPath(item.path) },
    ...(useOC() ? [{ label: '在资源管理器中定位', action: () => revealPath(item.path, true) }] : []),
    '-',
    item.pinned
      ? { label: '取消收藏', action: () => invoke('set_pinned', { path: item.path, pinned: false }) }
      : { label: '收藏置顶', action: () => invoke('set_pinned', { path: item.path, pinned: true }) },
    { label: favorites.some((f) => samePath(f.path, item.path)) ? '已在常用中' : '添加到常用',
      disabled: favorites.some((f) => samePath(f.path, item.path)),
      action: () => invoke('add_favorites', { paths: [item.path], index: null }) },
    { label: '复制路径', action: () => copyText(item.path) },
    '-',
    ...(feed==='recent' ? [{ label: '从列表中移除', action: () => invoke('hide_recent', { path: item.path }) }] : []),
  ]);
}

function showFavoriteMenu(e, item, index) {
  const ocDir = useOC() && item.isDir;
  showMenu(e.clientX, e.clientY, [
    ...fileActions(item),
    { label: ocDir ? '在 OneCommander 中打开' : '打开', disabled: item.missing, action: () => openPath(item.path) },
    ...(ocDir ? [{ label: '用资源管理器打开', disabled: item.missing, action: () => openPath(item.path, true) }] : []),
    { label: useOC() ? '在 OneCommander 中定位' : '定位文件', action: () => revealPath(item.path) },
    { label: '重命名显示名称', action: () => startRename(index) },
    { label: '复制路径', action: () => copyText(item.path) },
    '-',
    { label: '移除收藏', action: () => invoke('remove_favorite', { index }) },
  ]);
}

const samePath = (a, b) => a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase();

// ---------------------------------------------------------------------------
// 最近打开的文件
// ---------------------------------------------------------------------------
function renderRecent(item) {
  const sub = item.app || item.ext?.toUpperCase() || (item.isDir?'文件夹':'文件');
  const tile = makeTile(item, middleEllipsis(item.name), item.time ? sub+' · '+fmtTime(item.time) : sub);
  if (item.pinned) {
    const pin = document.createElement('span');
    pin.className = 'pin';
    pin.textContent = '★';
    pin.title = '已收藏置顶';
    tile.appendChild(pin);
  }
  tile.addEventListener('dblclick', () => openPath(item.path));
  tile.addEventListener('contextmenu', (e) => { e.preventDefault(); showRecentMenu(e, item); });
  wire(tile,item,recentList);
  return tile;
}

// ---------------------------------------------------------------------------
// 常用文件与文件夹
// ---------------------------------------------------------------------------
function renderFavorite(item, index) {
  const sub = item.missing ? '已失效（找不到路径）' : item.isDir ? '文件夹' : (item.ext ? item.ext.toUpperCase() + ' 文件' : '文件');
  const tile = makeTile(item, middleEllipsis(item.name), sub);
  tile.dataset.index = index;
  if (item.missing) tile.classList.add('missing');
  tile.addEventListener('dblclick', () => !item.missing && openPath(item.path));
  tile.addEventListener('contextmenu', (e) => { e.preventDefault(); showFavoriteMenu(e, item, index); });
  wire(tile,item,favList,index);
  return tile;
}

function startRename(index) {
  const tile = favList.querySelector(`.tile[data-index="${index}"]`);
  if (!tile) return;
  const nameEl = tile.querySelector('.name');
  const input = document.createElement('input');
  input.className = 'rename';
  input.value = favorites[index].name;
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    input.replaceWith(nameEl);
    if (ok) invoke('rename_favorite', { index, name: input.value });
    else loadFavorites();
  };
  input.addEventListener('pointerdown', (e) => e.stopPropagation());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

// ---------------------------------------------------------------------------
// 拖拽（基于指针事件：常用内排序 / 最近 → 常用）
// ---------------------------------------------------------------------------
function clearMarkers() {
  favList.querySelectorAll('.drop-before,.drop-after').forEach((t) => t.classList.remove('drop-before', 'drop-after'));
}
function insideFavCard(x, y) {
  const r = favCard.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}
function dropIndexAt(x, y) {
  const tiles = [...favList.querySelectorAll('.tile')];
  for (const t of tiles) {
    const r = t.getBoundingClientRect();
    if (y < r.top) return { index: +t.dataset.index, tile: t, before: true };
    if (y <= r.bottom && x < r.left + r.width / 2) return { index: +t.dataset.index, tile: t, before: true };
    if (y <= r.bottom && x <= r.right) return { index: +t.dataset.index + 1, tile: t, before: false };
  }
  return { index: favorites.length, tile: tiles[tiles.length - 1], before: false };
}
const EYE_ON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a18.4 18.4 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a2.8 2.8 0 1 1-3.96-3.96"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';

async function loadSettings() {
  settings = await invoke('get_settings');
  document.body.classList.remove('opacity-low', 'opacity-medium', 'opacity-high');
  document.body.classList.add(`opacity-${settings.opacity || 'medium'}`);
  document.body.classList.toggle('single-column', !!settings.singleColumn);
  document.body.classList.toggle('privacy-mode', !!settings.privacyMode);
  const pBtn = $('#btn-privacy');
  if (pBtn) {
    pBtn.classList.toggle('active', !!settings.privacyMode);
    pBtn.innerHTML = settings.privacyMode ? EYE_OFF : EYE_ON;
    pBtn.title = settings.privacyMode ? '退出隐私模式 (Ctrl+H)' : '隐私模式 (Ctrl+H)';
  }
  applySettings();
  refreshNames();
}
const togglePrivacy = () => setSetting('privacyMode', !settings.privacyMode);
$('#btn-privacy').addEventListener('click', togglePrivacy);
for (const b of document.querySelectorAll('.privacy-off')) {
  b.addEventListener('click', () => setSetting('privacyMode', false));
}
document.addEventListener('keydown', (e) => {
  if (!e.target.matches('input,textarea,select') && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'h') {
    e.preventDefault();
    togglePrivacy();
  }
});
for (const body of document.querySelectorAll('.card-body')) {
  body.addEventListener('scroll', () => hideTip(), { passive: true });
}
let resizeRaf = 0;
new ResizeObserver(() => {
  cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(refreshNames);
}).observe(recentList);

$('#btn-refresh').addEventListener('click', () => refreshAll());
$('#btn-add').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  const pick = async (directory) => {
    const res = await invoke('plugin:dialog|open', {
      options: { title: directory ? '添加文件夹到常用' : '添加文件到常用', multiple: true, directory },
    });
    const paths = Array.isArray(res) ? res : res ? [res] : [];
    if (paths.length) invoke('add_favorites', { paths, index: null });
  };
  showMenu(r.left - 60, r.bottom + 4, [
    { label: '添加文件…', action: () => pick(false) },
    { label: '添加文件夹…', action: () => pick(true) },
  ]);
});
$('#btn-menu').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  loadSettings().then(() => showAppMenu(r.right - 190, r.bottom + 4));
});

// ---------------------------------------------------------------------------
// 检查更新：读 GitHub 最新 Release，有新版本就用浏览器下载对应的安装包 / 便携版
// ---------------------------------------------------------------------------
const REPO = 'a221333/desktop-file-widget';
const newer = (a, b) => {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
};
async function checkUpdate(manual = false) {
  try {
    if (!settings.version) await loadSettings();
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rel = await res.json();
    const latest = String(rel.tag_name || '').replace(/^v/, '');
    if (!latest || !newer(latest, settings.version)) {
      if (manual) toast(`已是最新版本（${settings.version}）`);
      return;
    }
    if (!manual && localStorage.getItem('skipVersion') === latest) return;
    const name = `DesktopFileWidget-${settings.ocBuild ? 'OneCommander-' : ''}${latest}-${settings.installed ? 'setup' : 'portable'}.exe`;
    const asset = (rel.assets || []).find((a) => a.name === name);
    const url = asset ? asset.browser_download_url : rel.html_url;
    toast(`发现新版本 ${latest}${settings.installed ? '，下载后运行安装包即可覆盖升级，设置会保留' : '，下载后替换当前 exe 即可'}`, [
      { label: '下载', primary: true, action: () => invoke('open_url', { url }).catch((e) => toast(String(e))) },
      { label: '查看更新内容', action: () => invoke('open_url', { url: rel.html_url }) },
      { label: '跳过此版本', action: () => localStorage.setItem('skipVersion', latest) },
    ]);
  } catch (e) {
    if (manual) toast(`检查更新失败：${e.message || e}`);
  }
}
setTimeout(() => checkUpdate(false), 8000);
