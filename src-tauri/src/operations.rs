use super::*;
use std::io::Read;

#[tauri::command]
pub async fn transfer(
    window: WebviewWindow,
    state: St<'_>,
    paths: Vec<String>,
    drag: bool,
) -> Result<(), String> {
    if state.cfg().privacy_mode {
        return Err("隐私模式已开启".into());
    }
    #[cfg(windows)]
    {
        // Start the modal Shell loop after WebView2 has returned from the IPC callback.
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        let owner = window.clone();
        window
            .run_on_main_thread(move || {
                let result = owner
                    .hwnd()
                    .map_err(|e| e.to_string())
                    .and_then(|hwnd| native::transfer(hwnd, &paths, drag));
                let _ = tx.send(result);
            })
            .map_err(|e| e.to_string())?;
        return tauri::async_runtime::spawn_blocking(move || rx.recv())
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    Err("仅支持 Windows".into())
}

#[tauri::command]
pub fn clipboard_files() -> Result<Vec<String>, String> {
    #[cfg(windows)]
    return native::clipboard();
    #[cfg(not(windows))]
    Err("仅支持 Windows".into())
}

#[tauri::command]
pub async fn copy_to_folder(
    paths: Vec<String>,
    dir: String,
    policy: String,
) -> Result<files::Report, String> {
    tauri::async_runtime::spawn_blocking(move || files::copy(paths, Path::new(&dir), &policy))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn create_zip(paths: Vec<String>, dest: String) -> Result<files::Report, String> {
    tauri::async_runtime::spawn_blocking(move || files::archive(paths, Path::new(&dest)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn office_preview(
    window: WebviewWindow,
    state: St,
    path: Option<String>,
    bounds: Option<[i32; 4]>,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        native::close();
        if let (Some(p), Some(b)) = (path, bounds) {
            if state.cfg().privacy_mode || !Path::new(&p).is_file() {
                return Err("无法预览".into());
            }
            return native::office(window.hwnd().map_err(|e| e.to_string())?, &p, b);
        }
        Ok(())
    }
    #[cfg(not(windows))]
    Err("仅支持 Windows".into())
}

#[tauri::command]
pub async fn details(
    state: St<'_>,
    path: String,
    page: Option<u32>,
    sheet: Option<usize>,
    limit: u32,
) -> Result<Value, String> {
    if state.cfg().privacy_mode {
        return Err("隐私模式已开启".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        read_preview(path, page, sheet.unwrap_or(0), limit.clamp(96, 1600))
    })
    .await
    .map_err(|e| e.to_string())?
}

// Limit concurrent decoders even when moving quickly between items.
fn read_preview(
    path: String,
    page: Option<u32>,
    sheet: usize,
    limit: u32,
) -> Result<Value, String> {
    static DECODER: Mutex<()> = Mutex::new(());
    let _guard = DECODER.lock().unwrap();
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    let mut out = serde_json::json!({"size":meta.len(),"modified":meta.modified().ok().map(ms)});
    if meta.is_dir() {
        if let Some(index) = page {
            let mut list: Vec<_> = fs::read_dir(&path)
                .map_err(|e| e.to_string())?
                .flatten()
                .skip(index as usize * 40)
                .take(41)
                .map(|e| e.file_name().to_string_lossy().to_string())
                .collect();
            out["more"] = (list.len() > 40).into();
            list.truncate(40);
            out["text"] = list.join("\n").into();
        }
        return Ok(out);
    }
    if !meta.is_file() {
        return Err("不是普通文件".into());
    }
    let ext = ext_of(&path);
    if let Some(index) = page.filter(|_| matches!(ext.as_str(), "xlsx" | "xlsm")) {
        let table = spreadsheet::read(Path::new(&path), sheet, index)?;
        out["table"] = serde_json::to_value(table).map_err(|e| e.to_string())?;
        return Ok(out);
    }
    if page.is_some()
        && matches!(
            ext.as_str(),
            "txt"
                | "log"
                | "md"
                | "json"
                | "csv"
                | "toml"
                | "xml"
                | "ini"
                | "rs"
                | "js"
                | "css"
                | "html"
        )
    {
        let mut buf = Vec::new();
        fs::File::open(&path)
            .and_then(|f| f.take(1 << 20).read_to_end(&mut buf))
            .map_err(|e| e.to_string())?;
        out["text"] = String::from_utf8_lossy(&buf).into_owned().into();
        out["truncated"] = (meta.len() > 1 << 20).into();
        return Ok(out);
    }
    #[cfg(windows)]
    {
        use windows::Win32::System::WinRT::*;
        let initialized = unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_ok();
        if let Some(i) = page.filter(|_| ext == "pdf") {
            if let Ok(data) = native::pdf(&path, i, limit) {
                out["image"] = data["image"].clone();
                out["pages"] = data["pages"].clone();
            }
        }
        let picture = matches!(
            ext.as_str(),
            "jpg" | "jpeg" | "png" | "bmp" | "webp" | "gif" | "tiff" | "tif"
        );
        if out.get("image").is_none() && (page.is_some() || picture || ext == "pdf") {
            if let Ok(Some(image)) = native::image(&path, limit, !picture || page.is_none()) {
                out["image"] = image.into();
            }
        }
        if initialized {
            unsafe { RoUninitialize() }
        }
    }
    Ok(out)
}

#[tauri::command]
pub async fn recycle_files(
    window: WebviewWindow,
    state: St<'_>,
    paths: Vec<String>,
) -> Result<Vec<String>, String> {
    if state.cfg().privacy_mode {
        return Err("隐私模式已开启".into());
    }
    #[cfg(windows)]
    {
        let owner = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
        // A dedicated STA keeps Shell dialogs off the WebView event callback.
        let done = tauri::async_runtime::spawn_blocking(move || {
            std::thread::spawn(move || recycle::run(owner, paths))
                .join()
                .map_err(|_| "回收操作失败".to_string())?
        })
        .await
        .map_err(|e| e.to_string())??;
        if !done.is_empty() {
            let keys: HashSet<_> = done.iter().map(|p| norm(p)).collect();
            {
                let mut cfg = state.cfg();
                cfg.pinned.retain(|p| !keys.contains(&norm(p)));
                cfg.tracked_recent
                    .retain(|t| !keys.contains(&norm(&t.path)));
                cfg.basket.retain(|p| !keys.contains(&norm(p)));
                cfg.favorites.retain(|f| !keys.contains(&norm(&f.path)));
            }
            state.mark_dirty();
            state.save_now();
        }
        Ok(done)
    }
    #[cfg(not(windows))]
    Err("仅支持 Windows 回收站".into())
}
