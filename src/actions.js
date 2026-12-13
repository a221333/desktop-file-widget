// One selection model for keyboard, marquee, context menu and native file operations.
const chosen = () => [...selected.values()];
const pathsOf = (items) => items.map((i) => i.path);
const filesOnly = (items) => items.filter((i) => !i.missing && !i.isDir);
function paintSelection() {
  for (const tile of document.querySelectorAll('.grid .tile'))
    tile.classList.toggle('selected', selected.has(tile.dataset.key));
  $('#selection span').textContent = '已选 ' + selected.size;
  show($('#selection'), selected.size > 1);
}
function clearSelection() {
  selected.clear();
  focusItem = anchor = null;
  paintSelection();
  resume();
}
function selectItem(item, list, e = {}) {
  const key = keyOf(item.path),
    items = rows.get(list);
  if (!e.ctrlKey) selected.clear();
  if (e.shiftKey && activeList === list && anchor) {
    const a = items.findIndex((i) => samePath(i.path, anchor.path)),
      b = items.findIndex((i) => samePath(i.path, item.path));
    if (a >= 0 && b >= 0)
      for (const i of items.slice(Math.min(a, b), Math.max(a, b) + 1)) selected.set(keyOf(i.path), i);
    else selected.set(key, item);
  } else {
    if (e.ctrlKey && selected.has(key)) selected.delete(key);
    else selected.set(key, item);
    anchor = item;
  }
  focusItem = selected.has(key) ? item : chosen().at(-1);
  activeList = list;
  paintSelection();
  resume();
}
function report(r) {
  toast(
    '成功 ' +
      r.done +
      ' · 跳过 ' +
      r.skipped +
      ' · 失败 ' +
      r.failed.length +
      (r.failed.length ? '\n' + r.failed[0] : ''),
    [],
    4200,
  );
}
async function archive(paths, dir, policy = 'ask') {
  if (!paths.length) return toast('请选择文件');
  try {
    const r = await invoke('copy_to_folder', { paths, dir, policy });
    if (r.conflicts.length) {
      toast(
        '发现 ' + r.conflicts.length + ' 个重名文件。未选择时不会写入。',
        [
          { label: '跳过重名', primary: true, action: () => archive(paths, dir, 'skip') },
          { label: '保留两份', action: () => archive(paths, dir, 'both') },
          { label: '确认覆盖', action: () => archive(paths, dir, 'replace') },
        ],
        30000,
      );
      return;
    }
    report(r);
  } catch (e) {
    fail(e);
  }
}
function paste(item) {
  if (!item?.isDir || item.missing || activeList !== favList) return toast('请先选择常用文件夹');
  invoke('clipboard_files')
    .then((paths) => archive(paths, item.path))
    .catch(fail);
}
async function transfer(items, drag = false) {
  const paths = pathsOf(filesOnly(items));
  if (!paths.length) return toast('请选择有效文件');
  nativeDrag = drag;
  try {
    await invoke('transfer', { paths, drag });
    if (!drag)
      toast('已复制 ' + paths.length + ' 个文件，跳过 ' + (items.length - paths.length) + ' 项');
  } catch (e) {
    fail(e);
  } finally {
    nativeDrag = false;
    resetHint();
    resume();
  }
}
function collect(items, index = null) {
  invoke('add_favorites', { paths: pathsOf(items), index }).catch(fail);
}
function fileActions(item) {
  const items = selected.has(keyOf(item.path)) ? chosen() : [item];
  return [
    { label: '快速预览', disabled: item.missing, action: () => preview(item) },
    ...(item.isDir
      ? [{ label: '粘贴文件到此处', disabled: activeList !== favList, action: () => paste(item) }]
      : [
          { label: '复制文件', sub: items.length + ' 项', action: () => transfer(items) },
          { label: '加入文件篮', action: () => updateBasket('add', pathsOf(items)) },
          { label: '删除文件到回收站…', sub: 'Delete', disabled: !filesOnly(items).length, action: () => askRecycle(items) },
        ]),
  ];
}
$('#copy').onclick = () => transfer(chosen());
$('#collect').onclick = () => collect(chosen());
$('#put').onclick = () => updateBasket('add', pathsOf(chosen()));
$('#cancel').onclick = clearSelection;

let basketQueue = Promise.resolve();
function updateBasket(action = 'list', paths = []) {
  basketQueue = basketQueue
    .then(async () => {
      const previous = basket.length;
      basket = await invoke('basket', { action, paths });
      $('#total').textContent =
        basket.length + ' 项 · ' + sizeOf(basket.reduce((sum, i) => sum + (i.size || 0), 0));
      setRows(basketList, basket);
      if (action === 'add')
        toast(
          '已加入 ' +
            (basket.length - previous) +
            ' 个文件，跳过 ' +
            (paths.length - basket.length + previous) +
            ' 项',
        );
      if (action === 'clear' || action === 'remove') clearSelection();
      if ($('#query').value) filter().catch(fail);
    })
    .catch(fail);
  return basketQueue;
}
function renderBasket(item) {
  const tile = makeTile(item, item.name, item.missing ? '文件已失效' : sizeOf(item.size));
  tile.classList.toggle('missing', item.missing);
  const remove = () => updateBasket('remove', [item.path]);
  const x = button('×', remove);
  x.className = 'remove';
  x.title = '从文件篮移除';
  x.onpointerdown = (e) => e.stopPropagation();
  x.ondblclick = (e) => e.stopPropagation();
  tile.append(x);
  tile.ondblclick = () => !item.missing && openPath(item.path);
  tile.oncontextmenu = (e) =>
    showMenu(e.clientX, e.clientY, [...fileActions(item), { label: '从文件篮移除', action: remove }]);
  wire(tile, item, basketList);
  return tile;
}
$('#basket-toggle').onclick = () => {
  $('#basket').classList.toggle('expanded');
  if (activeList === basketList) clearSelection();
  updateBasket();
};
$('#copy-all').onclick = () => transfer(basket);
$('#clear').onclick = () => updateBasket('clear');
$('#zip').onclick = async () => {
  if (!basket.length) return toast('文件篮为空');
  try {
    const dest = await invoke('plugin:dialog|save', {
      options: { defaultPath: '文件篮.zip', filters: [{ name: 'ZIP', extensions: ['zip'] }] },
    });
    if (dest) report(await invoke('create_zip', { paths: pathsOf(basket), dest }));
  } catch (e) {
    fail(e);
  }
};

function wire(tile, item, list, index) {
  tile.addEventListener('pointerdown', (e) => {
    if (gesture || nativeDrag || settings.privacyMode || e.target.closest('button,input')) return;
    if (e.button === 2) {
      if (!selected.has(keyOf(item.path))) selectItem(item, list);
      activeList = list;
      focusItem = item;
      return;
    }
    if (e.button !== 0) return;
    const keep = selected.has(keyOf(item.path)) && !e.ctrlKey && !e.shiftKey;
    if (!keep) selectItem(item, list, e);
    gesture = { tile, item, list, index, keep, id: e.pointerId, x: e.clientX, y: e.clientY };
    tile.setPointerCapture(e.pointerId);
  });
}

for (const list of lists) {
  const body = list.parentElement;
  body.addEventListener('pointerdown', (e) => {
    if (gesture || e.button !== 0 || e.target.closest('.tile') || settings.privacyMode) return;
    activeList = list;
    if (!e.ctrlKey) clearSelection();
    gesture = {
      tile: body,
      box: true,
      list,
      initial: new Map(selected),
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
    };
    body.setPointerCapture(e.pointerId);
  });
}
function hit(x, y) {
  const el = document.elementFromPoint(x, y);
  if (el?.closest('#basket')) return { basket: true };
  if (!insideFavCard(x, y)) return {};
  const tile = el?.closest('#fav-list .tile');
  if (tile) {
    const item = favorites[+tile.dataset.index],
      r = tile.getBoundingClientRect();
    if (
      item?.isDir &&
      !item.missing &&
      Math.abs(x - r.left - r.width / 2) < r.width * 0.33 &&
      Math.abs(y - r.top - r.height / 2) < r.height * 0.4 &&
      !gesture?.item?.isDir
    )
      return { dir: item.path, tile };
  }
  return { fav: true, ...dropIndexAt(x, y) };
}
function resetHint() {
  clearMarkers();
  favCard.classList.remove('drop-target');
  document.querySelectorAll('.target').forEach((el) => el.classList.remove('target'));
}
function hint(x, y) {
  resetHint();
  const target = hit(x, y);
  if (target.basket) $('#basket').classList.add('target');
  else if (target.dir) target.tile.classList.add('target');
  else if (target.fav) {
    favCard.classList.add('drop-target');
    target.tile?.classList.add(target.before ? 'drop-before' : 'drop-after');
  }
  return target;
}
function cancelGesture() {
  const s = gesture;
  gesture = null;
  s?.ghost?.remove();
  s?.tile.classList.remove('dragging');
  if (s?.tile.hasPointerCapture(s.id)) s.tile.releasePointerCapture(s.id);
  $('#selection').classList.remove('dragging');
  resetHint();
  if (s) resume();
}
function marquee(s, x, y) {
  const l = Math.min(x, s.x),
    t = Math.min(y, s.y),
    r = Math.max(x, s.x),
    b = Math.max(y, s.y);
  Object.assign(s.ghost.style, {
    left: l + 'px',
    top: t + 'px',
    width: r - l + 'px',
    height: b - t + 'px',
  });
  selected.clear();
  s.initial.forEach((v, k) => selected.set(k, v));
  const viewport = s.list.parentElement.getBoundingClientRect();
  for (const el of s.list.children) {
    const rect = el.getBoundingClientRect();
    if (
      rect.right > l &&
      rect.left < r &&
      rect.bottom > Math.max(t, viewport.top) &&
      rect.top < Math.min(b, viewport.bottom)
    ) {
      const item = rows.get(s.list).find((i) => keyOf(i.path) === el.dataset.key);
      if (item) selected.set(el.dataset.key, item);
    }
  }
  focusItem = chosen().at(-1);
  paintSelection();
}
document.addEventListener('pointermove', (e) => {
  const s = gesture;
  if (!s || s.id !== e.pointerId) return;
  const x = e.clientX,
    y = e.clientY;
  if (!s.ghost) {
    if (Math.hypot(x - s.x, y - s.y) < 6) return;
    hideTip();
    s.ghost = document.createElement('div');
    s.ghost.className = s.box ? 'marquee' : 'ghost btn';
    document.body.append(s.ghost);
    if (!s.box) {
      s.tile.classList.add('dragging');
      $('#selection').classList.add('dragging');
      s.items = selected.has(keyOf(s.item.path)) ? chosen() : [s.item];
    }
  }
  if (s.box) return marquee(s, x, y);
  if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) {
    if (s.item.isDir || s.item.missing) return;
    cancelGesture();
    transfer(s.items, true);
    return;
  }
  const target = hint(x, y);
  s.ghost.style.left = Math.min(x + 8, innerWidth - 200) + 'px';
  s.ghost.style.top = Math.min(y + 8, innerHeight - 44) + 'px';
  const verb = target.dir
    ? '复制到 ' + favorites[+target.tile.dataset.index].name
    : target.basket
      ? '加入文件篮'
      : target.fav
        ? s.list === favList
          ? '调整顺序'
          : '添加收藏'
        : '拖出复制';
  s.ghost.textContent = s.items.length + ' 项 · ' + verb;
});
document.addEventListener('pointerup', (e) => {
  const s = gesture;
  if (!s || s.id !== e.pointerId) return;
  const target = hit(e.clientX, e.clientY);
  cancelGesture();
  if (s.box) return;
  if (!s.ghost) {
    if (s.keep) selectItem(s.item, s.list);
    return;
  }
  if (target.basket) updateBasket('add', pathsOf(s.items));
  else if (target.dir) archive(pathsOf(s.items), target.dir);
  else if (target.fav) {
    if (s.list === favList) {
      const to = target.index > s.index ? target.index - 1 : target.index;
      if (to !== s.index) invoke('reorder_favorites', { from: s.index, to }).catch(fail);
    } else collect(s.items, target.index);
  }
});
for (const name of ['pointercancel', 'lostpointercapture'])
  document.addEventListener(name, (e) => {
    if (gesture?.id === e.pointerId) cancelGesture();
  });

currentWebview.onDragDropEvent(({ payload: { type, position, paths } }) => {
  if (recycleDialog.open || nativeDrag || settings.privacyMode || visible($('#options')) || visible($('#preview'))) return;
  if (type === 'leave') return resetHint();
  const x = position?.x / devicePixelRatio,
    y = position?.y / devicePixelRatio;
  const target = hint(x, y);
  if (type === 'drop') {
    resetHint();
    if (!paths?.length) return;
    if (target.basket) updateBasket('add', paths);
    else if (target.dir) archive(paths, target.dir);
    else invoke('add_favorites', { paths, index: target.index ?? null }).catch(fail);
  }
});

// Snapshot the paths shown for confirmation, even if a list refreshes meanwhile.
const recycleDialog = $('#recycle');
let recyclePaths = [], recycling = false;
function askRecycle(items) {
  if (settings.privacyMode || recycling || recycleDialog.open || gesture || nativeDrag) return;
  const files = unique(filesOnly(items));
  if (!files.length) return toast('只能回收存在的文件，文件夹不会删除');
  hideTip();
  hideMenu();
  recyclePaths = pathsOf(files);
  const skipped = items.length - files.length;
  $('#recycle-title').textContent = '将 ' + files.length + ' 个文件移入回收站？' +
    (skipped ? '（跳过 ' + skipped + ' 项）' : '');
  $('#recycle ol').replaceChildren(...recyclePaths.map(path =>
    Object.assign(document.createElement('li'), {textContent: path})));
  recycleDialog.showModal();
}
function cancelRecycle() {
  if (recycleDialog.open) recycleDialog.close();
  recyclePaths = [];
  $('#recycle ol').replaceChildren();
}
recycleDialog.oncancel = cancelRecycle;
$('#recycle-cancel').onclick = cancelRecycle;
$('#recycle-confirm').onclick = async () => {
  if (!recycleDialog.open || recycling || settings.privacyMode || !recyclePaths.length) return;
  const paths = recyclePaths;
  recycling = true;
  cancelRecycle();
  try {
    const done = await invoke('recycle_files', {paths});
    if (done.length) {
      const removed = new Set(done.map(keyOf));
      for (const feed of ['downloads', 'modified'])
        catalog[feed] = catalog[feed].filter(item => !removed.has(keyOf(item.path)));
    }
    const skipped = paths.length - done.length;
    toast('已移入回收站 ' + done.length + ' 项' +
      (skipped ? '，未回收 ' + skipped + ' 项。请检查文件是否被占用或所在磁盘是否支持回收。' : ''), [], 4500);
  } catch (e) { fail(e); }
  finally {
    recycling = false;
    refreshAll();
  }
};
