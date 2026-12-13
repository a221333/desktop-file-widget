const tipEl = $('#tip'),
  panel = $('#preview'),
  content = $('#content');
let tipTimer,
  tipTicket = 0,
  previewTicket = 0,
  current = null,
  pageNo = 0,
  sheetNo = 0,
  zoom = 1;
let summoned = false,
  previewLoading = false,
  requestPending = false;
function hideTip() {
  ++tipTicket;
  clearTimeout(tipTimer);
  show(tipEl, false);
  tipEl.replaceChildren();
}
function leaveTip() {
  clearTimeout(tipTimer);
  tipTimer = setTimeout(hideTip, 160);
}
tipEl.onmouseenter = () => clearTimeout(tipTimer);
tipEl.onmouseleave = hideTip;
function detailText(item, data) {
  const lines = [item.path];
  if (!item.isDir) lines.push(sizeOf(data.size));
  if (data.modified) lines.push('修改 ' + new Date(data.modified).toLocaleString());
  const opened = recent.find((i) => samePath(i.path, item.path));
  if (opened?.time) lines.push('最近打开 ' + new Date(opened.time).toLocaleString());
  return lines.join('\n');
}
function scheduleTip(tile, item) {
  hideTip();
  if (settings.tips === false || settings.privacyMode) return;
  const ticket = tipTicket;
  tipTimer = setTimeout(async () => {
    if (gesture || nativeDrag || visible(menuEl) || !tile.isConnected) return;
    const data = await invoke('details', { path: item.path, page: null, limit: 160 }).catch(() => null);
    if (
      ticket !== tipTicket ||
      !tile.isConnected ||
      !tile.matches(':hover') ||
      settings.privacyMode ||
      gesture
    )
      return;
    tipEl.append(Object.assign(document.createElement('strong'), { textContent: item.name }));
    if (data?.image) tipEl.append(Object.assign(new Image(), { src: data.image }));
    const lines = document.createElement('div');
    lines.style.whiteSpace = 'pre-line';
    lines.textContent = data ? detailText(item, data) : item.path;
    tipEl.append(lines);
    if (!item.missing) {
      const action = (name, fn) =>
        button(name, () => {
          hideTip();
          fn();
        });
      tipEl.append(
        action('定位', () => revealPath(item.path)),
        action('预览', () => {
          activeList = tile.parentElement;
          preview(item);
        }),
      );
      if (!item.isDir) tipEl.append(action('复制', () => transfer([item])));
    }
    show(tipEl, true);
    const r = tile.getBoundingClientRect();
    tipEl.style.left = Math.max(6, Math.min(r.left, innerWidth - tipEl.offsetWidth - 6)) + 'px';
    tipEl.style.top =
      Math.max(
        6,
        r.bottom + tipEl.offsetHeight + 6 < innerHeight ? r.bottom + 2 : r.top - tipEl.offsetHeight - 2,
      ) + 'px';
  }, 500);
}

const closeOffice = () => invoke('office_preview', { path: null, bounds: null }).catch(() => {});
function closePreview() {
  ++previewTicket;
  if (current) closeOffice();
  current = null;
  requestPending = false;
  content.replaceChildren();
  $('#sheet').replaceChildren();
  show(panel, false);
  resume();
}
function preview(item, index = 0, sheet = 0) {
  if (!item || settings.privacyMode) return;
  if (item.missing) return toast('文件已失效');
  if (current) closeOffice();
  hideMenu();
  hideTip();
  current = item;
  pageNo = index;
  sheetNo = sheet;
  show($('#sheet-bar'), false);
  zoom = 1;
  ++previewTicket;
  show(panel, true);
  $('#preview strong').textContent = item.name;
  content.textContent = '正在读取…';
  $('#preview footer span').textContent = '';
  for (const id of ['back', 'forward', 'minus', 'plus']) show($('#' + id), false);
  renderPreview();
}
async function renderPreview() {
  if (previewLoading) {
    requestPending = true;
    return;
  }
  previewLoading = true;
  const item = current,
    ticket = previewTicket;
  try {
    const path = item.path;
    const office = /^(docx?|xls|pptx?|dwg|dxf|wps|et)$/.test(item.ext);
    if (office) {
      const r = content.getBoundingClientRect(),
        bounds = [r.x, r.y, r.width, r.height].map((n) => Math.round(n * devicePixelRatio));
      try {
        await invoke('office_preview', { path, bounds });
        if (ticket === previewTicket) content.textContent = '若系统预览未显示，请点击“打开”查看原文件。';
        return;
      } catch {
        /* Show a thumbnail and file details when no handler is installed. */
      }
    }
    const limit = Math.min(
      1600,
      Math.max(
        640,
        Math.ceil(Math.max(content.clientWidth, content.clientHeight) * devicePixelRatio * 1.6),
      ),
    );
    const data = await invoke('details', { path, page: pageNo, sheet: sheetNo, limit });
    if (ticket !== previewTicket) return;
    content.replaceChildren();
    content.scrollTop = content.scrollLeft = 0;
    if (data.table) {
      renderSheet(data.table);
      return;
    }
    if (data.image) {
      const img = Object.assign(new Image(), { src: data.image, draggable: false });
      img.style.width = '100%';
      content.append(img);
      show($('#minus'), true);
      show($('#plus'), true);
    }
    if (data.text != null)
      content.append(data.text || '空文件夹', data.truncated ? '\n（仅显示前 1 MB）' : '');
    else if (!data.image || office)
      content.append('\n未能加载完整预览，可点击“打开”。\n' + detailText(item, data));
    if (data.pages || item.isDir) {
      $('#preview footer span').textContent = pageNo + 1 + (data.pages ? ' / ' + data.pages : '');
      show($('#back'), true);
      show($('#forward'), true);
      $('#back').disabled = pageNo === 0;
      $('#forward').disabled = data.pages ? pageNo + 1 >= data.pages : !data.more;
    }
  } catch (e) {
    if (ticket === previewTicket) content.textContent = '无法预览 · ' + e;
  } finally {
    previewLoading = false;
    if (requestPending && current) {
      requestPending = false;
      renderPreview();
    }
  }
}
function columnName(index) {
  let name = '';
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

$('#sheet').onchange = (e) => preview(current, 0, Number(e.target.value));
function renderSheet({ sheets, rows, more, clipped }) {
  $('#sheet').replaceChildren(...sheets.map((name, i) => new Option(name, String(i))));
  $('#sheet').selectedIndex = sheetNo;
  show($('#sheet-bar'), true);
  if (!rows.length) content.textContent = '此工作表没有可显示的值。可切换工作表或点击“打开”。';
  else {
    const columns = [...new Set(rows.flatMap(([, cells]) => cells.map(([col]) => col)))].sort((a,b)=>a-b);
    const table = document.createElement('table');
    const header = table.createTHead().insertRow();
    for (const name of ['', ...columns.map(columnName)]) header.insertCell().textContent = name;
    const body = table.createTBody();
    for (const [number, cells] of rows) {
      const row = body.insertRow(), values = new Map(cells);
      row.insertCell().textContent = number + 1;
      for (const col of columns) row.insertCell().textContent = values.get(col) ?? '';
    }
    if (clipped) content.append('部分长文本或列已省略，请打开原文件查看完整内容。');
    content.append(table);
  }
  $('#preview footer span').textContent = '第 ' + (pageNo + 1) + ' 页';
  show($('#back'), true);
  show($('#forward'), true);
  $('#back').disabled = !pageNo;
  $('#forward').disabled = !more;
}

function step(delta) {
  const all = rows.get(activeList);
  const index = all.findIndex((i) => samePath(i.path, current.path));
  if (index < 0 || !all.length) return;
  const item = all[(index + delta + all.length) % all.length];
  if (item.missing) return toast('文件已失效');
  selectItem(item, activeList);
  preview(item);
}
function magnify(delta) {
  zoom = Math.max(0.25, Math.min(4, zoom + delta));
  const img = content.querySelector('img');
  if (img) img.style.width = zoom * 100 + '%';
}
$('#minus').onclick = () => magnify(-0.25);
$('#plus').onclick = () => magnify(0.25);
$('#back').onclick = () => preview(current, pageNo - 1, sheetNo);
$('#forward').onclick = () => preview(current, pageNo + 1, sheetNo);
$('#prev').onclick = () => step(-1);
$('#next').onclick = () => step(1);
$('#open').onclick = () => openPath(current.path);
$('#close').onclick = closePreview;
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (current) preview(current, pageNo, sheetNo);
  }, 180);
});

function dismiss() {
  if (gesture || nativeDrag) return;
  summoned = false;
  closePreview();
  hideTip();
  clearSelection();
  invoke('hide_window').catch(fail);
}
window.addEventListener('blur', () => {
  if (summoned && settings.autoHide && !busy() && !visible($('#options'))) dismiss();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    closePreview();
    hideTip();
    cancelGesture();
  } else resume();
});
document.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (e.isComposing || recycleDialog.open) return;
  if (key === 'escape') {
    if (e.target.matches('.rename')) return;
    if (gesture) cancelGesture();
    else if (current) closePreview();
    else if (visible($('#options'))) show($('#options'), false);
    else if (visible($('#filters'))) find(false);
    else if (selected.size) clearSelection();
    else if (summoned) dismiss();
    return;
  }
  if (
    settings.privacyMode ||
    visible($('#options')) ||
    e.target.matches('input,textarea,select,[contenteditable]')
  )
    return;
  if (current) {
    if (key === 'arrowright' || key === 'arrowleft') step(key === 'arrowleft' ? -1 : 1);
    else if (key === ' ') {
      e.preventDefault();
      closePreview();
    }
    return;
  }
  if (gesture || nativeDrag) return;
  if (key === 'delete' && !e.repeat && !e.shiftKey && !e.ctrlKey && !e.altKey && selected.size) {
    e.preventDefault();
    askRecycle(chosen());
    return;
  }
  if (key === ' ' && focusItem) {
    e.preventDefault();
    preview(focusItem);
    return;
  }
  if (!e.ctrlKey) return;
  if (!['f', 'a', 'c', 'v'].includes(key)) return;
  e.preventDefault();
  if (key === 'f') find(true);
  if (key === 'a') {
    selected.clear();
    for (const item of rows.get(activeList)) selected.set(keyOf(item.path), item);
    focusItem = chosen()[0];
    paintSelection();
  }
  if (key === 'c' && selected.size) {
    if (e.altKey || e.shiftKey)
      copyText(
        pathsOf(chosen())
          .map((p) => (e.altKey ? p.split(/[\\/]/).pop() : p))
          .join('\r\n'),
      );
    else transfer(chosen());
  }
  if (key === 'v' && selected.size === 1) paste(focusItem);
});

listen('widget-hidden', () => {
  trayHidden = true;
  cancelRecycle();
  pending = true;
  summoned = false;
  cancelGesture();
  closePreview();
  hideTip();
  hideMenu();
  clearSelection();
  show($('#options'), false);
  icons.clear();
  for (const list of lists) list.replaceChildren();
});
listen('widget-shown', () => {
  trayHidden = false;
  for (const list of lists) render(list);
  resume();
});
listen('dismiss', dismiss);
listen('summoned', () => {
  summoned = true;
  resume();
});
listen('recent-changed', loadRecent);
listen('favorites-changed', () => loadFavorites().catch(fail));
listen('catalog-changed', () => loadCatalog().catch(fail));
listen('settings-changed', () => loadSettings().catch(fail));
loadSettings()
  .then(() => {
    if (settings.hotkey && !settings.registered) toast('快捷键注册失败，请在设置中更换组合', [], 5000);
    loadRecent();
    loadFavorites().catch(fail);
    loadCatalog().catch(fail);
    updateBasket();
  })
  .catch(fail);
