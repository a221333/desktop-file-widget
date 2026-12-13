use super::*;
use notify::{RecursiveMode, Watcher};
use pinyin::ToPinyin;
use std::cmp::Reverse;
use std::collections::BinaryHeap;
use std::sync::mpsc::{sync_channel, SyncSender};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Root {
    pub path: String,
    pub recursive: bool,
}

#[derive(Default, Serialize)]
pub struct Catalog {
    downloads: Vec<Value>,
    modified: Vec<Value>,
    errors: Vec<String>,
}

pub struct Library {
    data: Mutex<Catalog>,
    refresh: SyncSender<()>,
}

fn info(path: &str, time: Option<f64>) -> Value {
    let m = fs::metadata(path).ok();
    serde_json::json!({
        "path":path,"name":base_name(path),"ext":ext_of(path),
        "time":time.unwrap_or_else(||m.as_ref().and_then(|v|v.modified().ok()).map(ms).unwrap_or(0.)),
        "size":m.as_ref().map(|v|v.len()),"missing":m.is_none(),
        "isDir":m.is_some_and(|v|v.is_dir()),"app":"文件"
    })
}

fn scan(roots: &[Root], download: bool, errors: &mut Vec<String>) -> Vec<Value> {
    let mut newest = BinaryHeap::new();
    let mut seen = HashSet::new();
    for root in roots {
        let depth = if root.recursive { usize::MAX } else { 1 };
        let mut incomplete = false;
        for entry in walkdir::WalkDir::new(&root.path)
            .follow_links(false)
            .max_depth(depth)
            .into_iter()
            .filter_entry(|e| !is_reparse(e.path()))
        {
            let Ok(entry) = entry else {
                incomplete = true;
                continue;
            };
            if !entry.file_type().is_file() {
                continue;
            }
            let name = entry.file_name().to_string_lossy();
            if name.starts_with(['.', '~'])
                || matches!(name.to_lowercase().as_str(), "desktop.ini" | "thumbs.db")
            {
                continue;
            }
            let Some(path) = entry.path().to_str() else {
                continue;
            };
            if matches!(
                ext_of(path).as_str(),
                "tmp" | "crdownload" | "part" | "download" | "partial"
            ) {
                continue;
            }
            let Ok(m) = entry.metadata() else { continue };
            let Ok(t) = (if download {
                m.created().or_else(|_| m.modified())
            } else {
                m.modified()
            }) else {
                continue;
            };
            if newest.len() == 500 && newest.peek().is_some_and(|Reverse((old, _))| *old >= t) {
                continue;
            }
            if seen.insert(norm(path)) {
                newest.push(Reverse((t, path.to_owned())));
                if newest.len() > 500 {
                    let Reverse((_, old)) = newest.pop().unwrap();
                    seen.remove(&norm(&old));
                }
            }
        }
        if incomplete {
            errors.push(format!("部分目录无法读取 · {}", root.path))
        }
    }
    newest
        .into_sorted_vec()
        .into_iter()
        .map(|Reverse((t, p))| info(&p, Some(ms(t))))
        .collect()
}

fn is_reparse(path: &Path) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Avoid traversing junctions into unrelated directory trees.
        fs::symlink_metadata(path).is_ok_and(|m| m.is_dir() && m.file_attributes() & 0x400 != 0)
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        false
    }
}

pub fn start(app: AppHandle, state: Arc<AppState>) {
    let (tx, rx) = sync_channel(1);
    app.manage(Library {
        data: Mutex::default(),
        refresh: tx.clone(),
    });
    std::thread::spawn(move || {
        let downloads: Vec<_> = app
            .path()
            .download_dir()
            .ok()
            .map(|p| Root {
                path: p.display().to_string(),
                recursive: false,
            })
            .into_iter()
            .collect();
        let mut previous = None;
        let mut watcher = None;
        let mut issues = vec![];
        loop {
            let roots = state.cfg().roots.clone();
            if previous.as_ref() != Some(&roots) || watcher.is_none() {
                issues.clear();
                let sender = tx.clone();
                watcher = notify::recommended_watcher(move |ev: notify::Result<notify::Event>| {
                    if !matches!(ev,Ok(e) if e.kind.is_access()) {
                        let _ = sender.try_send(());
                    }
                })
                .ok();
                if let Some(w) = watcher.as_mut() {
                    let mut registered = HashSet::new();
                    for r in roots.iter().chain(&downloads) {
                        if !registered.insert(norm(&r.path)) {
                            continue;
                        }
                        let mode = if r.recursive {
                            RecursiveMode::Recursive
                        } else {
                            RecursiveMode::NonRecursive
                        };
                        if w.watch(Path::new(&r.path), mode).is_err() {
                            issues.push(format!("无法监听 · {}", r.path));
                        }
                    }
                } else {
                    issues.push("实时监听不可用".into());
                }
                previous = Some(roots.clone());
            }
            let mut errors = issues.clone();
            let downloaded = scan(&downloads, true, &mut errors);
            let mut all = downloads.clone();
            all.extend(roots);
            let modified = scan(&all, false, &mut errors);
            *app.state::<Library>().data.lock().unwrap() = Catalog {
                downloads: downloaded,
                modified,
                errors,
            };
            emit(&app, "catalog-changed");
            let _ = rx.recv_timeout(Duration::from_secs(900));
            std::thread::sleep(Duration::from_millis(450));
            let _ = rx.try_recv();
        }
    });
}

#[tauri::command]
pub fn catalog(lib: State<Library>, refresh: bool) -> Value {
    if refresh {
        let _ = lib.refresh.try_send(());
    }
    serde_json::to_value(&*lib.data.lock().unwrap()).unwrap_or_default()
}

#[tauri::command]
pub fn set_roots(
    app: AppHandle,
    state: St,
    lib: State<Library>,
    roots: Vec<Root>,
) -> Result<(), String> {
    if roots
        .iter()
        .any(|r| !Path::new(&r.path).is_absolute() || Path::new(&r.path).parent().is_none())
    {
        return Err("请选择具体目录，不能监听整个磁盘".into());
    }
    state.cfg().roots = roots;
    state.mark_dirty();
    let _ = lib.refresh.try_send(());
    emit(&app, "settings-changed");
    Ok(())
}

#[tauri::command]
pub async fn basket(
    state: St<'_>,
    action: String,
    paths: Vec<String>,
) -> Result<Vec<Value>, String> {
    let s = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let valid: Vec<_> = paths
            .iter()
            .filter(|p| action == "add" && Path::new(p).is_file())
            .collect();
        let items = {
            let mut c = s.cfg();
            match action.as_str() {
                "clear" => c.basket.clear(),
                "remove" => c.basket.retain(|p| !paths.iter().any(|v| same(p, v))),
                "add" => {
                    let mut keys: HashSet<_> = c.basket.iter().map(|p| norm(p)).collect();
                    for p in valid {
                        if keys.insert(norm(p)) {
                            c.basket.push(p.clone());
                        }
                    }
                }
                _ => {}
            }
            c.basket.clone()
        };
        if action != "list" {
            s.mark_dirty();
            s.save_now();
        }
        items.iter().map(|p| info(p, None)).collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn search_files(names: Vec<String>, query: String) -> Result<Vec<usize>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        names
            .iter()
            .enumerate()
            .filter_map(|(i, n)| {
                let initials: String = n
                    .chars()
                    .filter_map(|c| {
                        c.to_pinyin()
                            .and_then(|p| p.plain().chars().next())
                            .or_else(|| c.is_ascii_alphanumeric().then_some(c.to_ascii_lowercase()))
                    })
                    .collect();
                initials.contains(&query).then_some(i)
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

pub fn register(app: &AppHandle, key: &str) -> Result<(), String> {
    app.global_shortcut()
        .on_shortcut(key, |app, _, ev| {
            if ev.state != ShortcutState::Pressed {
                return;
            }
            let Some(w) = app.get_webview_window("main") else {
                return;
            };
            if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
                emit(app, "dismiss");
                return;
            }
            if let (Ok(p), Ok(size)) = (app.cursor_position(), w.outer_size()) {
                if let Ok(Some(m)) = app.monitor_from_point(p.x, p.y) {
                    let area = m.work_area();
                    let limit = |n: f64, min: i32, len: u32, width: u32| {
                        (n as i32 - 24).clamp(min, min + len.saturating_sub(width) as i32)
                    };
                    let _ = w.set_position(PhysicalPosition::new(
                        limit(p.x, area.position.x, area.size.width, size.width),
                        limit(p.y, area.position.y, area.size.height, size.height),
                    ));
                }
            }
            set_hidden(&w, false);
            let _ = w.unminimize();
            let _ = w.set_focus();
            emit(app, "summoned");
        })
        .map_err(|e| format!("快捷键不可用，请更换组合 · {e}"))
}

#[tauri::command]
pub fn shortcut(app: AppHandle, state: St, key: String) -> Result<(), String> {
    let old = state.cfg().hotkey.clone();
    if old != key || !app.global_shortcut().is_registered(key.as_str()) {
        if !key.is_empty() {
            register(&app, &key)?;
        }
        if old != key && !old.is_empty() {
            let _ = app.global_shortcut().unregister(old.as_str());
        }
        state.cfg().hotkey = key;
        state.mark_dirty();
        emit(&app, "settings-changed");
    }
    Ok(())
}
