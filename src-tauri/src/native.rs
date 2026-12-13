// Shell drag/clipboard and preview handlers run on the window's STA thread.
use super::*;
use std::cell::RefCell;
use windows::{
    core::{w, Interface, Result as WinResult, HSTRING},
    Win32::{
        Foundation::{GENERIC_READ, HWND, RECT, SIZE},
        Graphics::{Gdi::DeleteObject, Imaging::*},
        System::{Com::*, DataExchange::*, Ole::*},
        UI::{
            Shell::{
                PropertiesSystem::{IInitializeWithFile, IInitializeWithStream},
                *,
            },
            WindowsAndMessaging::*,
        },
    },
};

struct Ole;
impl Ole {
    fn enter() -> WinResult<Self> {
        unsafe {
            OleInitialize(None)?;
        }
        Ok(Self)
    }
}
impl Drop for Ole {
    fn drop(&mut self) {
        unsafe { OleUninitialize() }
    }
}

pub fn transfer(hwnd: HWND, paths: &[String], drag: bool) -> Result<(), String> {
    if paths.is_empty()
        || paths
            .iter()
            .any(|p| !Path::new(p).is_absolute() || !Path::new(p).is_file())
    {
        return Err("仅支持存在的文件，请检查所选路径".into());
    }
    unsafe {
        let _apt = Ole::enter().map_err(|e| e.to_string())?;
        let ids: Vec<_> = paths
            .iter()
            .map(|p| ILCreateFromPathW(&HSTRING::from(p)).cast_const())
            .collect();
        let array = if ids.iter().any(|id| id.is_null()) {
            Err("无法解析文件路径".into())
        } else {
            SHCreateShellItemArrayFromIDLists(&ids).map_err(|e| e.to_string())
        };
        for id in ids {
            if !id.is_null() {
                ILFree(Some(id));
            }
        }
        let data: IDataObject = array?
            .BindToHandler(None, &BHID_DataObject)
            .map_err(|e| e.to_string())?;
        if drag {
            use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
            if GetAsyncKeyState(VK_LBUTTON.0.into()) < 0 {
                SHDoDragDrop(Some(hwnd), &data, None, DROPEFFECT_COPY)
                    .map_err(|e| e.to_string())?;
            }
        } else {
            OleSetClipboard(&data)
                .and_then(|_| OleFlushClipboard())
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

pub fn clipboard() -> Result<Vec<String>, String> {
    unsafe {
        OpenClipboard(None).map_err(|e| e.to_string())?;
        let result = GetClipboardData(CF_HDROP.0.into()).map(|handle| {
            let drop = HDROP(handle.0);
            (0..DragQueryFileW(drop, u32::MAX, None))
                .map(|i| {
                    let mut buf = vec![0; DragQueryFileW(drop, i, None) as usize + 1];
                    let n = DragQueryFileW(drop, i, Some(&mut buf));
                    String::from_utf16_lossy(&buf[..n as usize])
                })
                .collect()
        });
        let _ = CloseClipboard();
        result.map_err(|_| "剪贴板没有文件".into())
    }
}

fn dimensions(w: f64, h: f64, limit: u32) -> (u32, u32) {
    let factor = (limit as f64 / w.max(h)).min(1.);
    (
        (w * factor).round().clamp(1., limit as f64) as u32,
        (h * factor).round().clamp(1., limit as f64) as u32,
    )
}

pub fn image(path: &str, limit: u32, thumbnail: bool) -> WinResult<Option<String>> {
    unsafe {
        let factory: IWICImagingFactory =
            CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
        let path = HSTRING::from(path);
        let source: IWICBitmapSource = if thumbnail {
            let shell: IShellItemImageFactory = SHCreateItemFromParsingName(&path, None)?;
            let bitmap = shell.GetImage(
                SIZE {
                    cx: limit as i32,
                    cy: limit as i32,
                },
                SIIGBF_THUMBNAILONLY,
            )?;
            let result =
                factory.CreateBitmapFromHBITMAP(bitmap, Default::default(), WICBitmapIgnoreAlpha);
            let _ = DeleteObject(bitmap.into());
            result?.cast()?
        } else {
            factory
                .CreateDecoderFromFilename(
                    &path,
                    None,
                    GENERIC_READ,
                    WICDecodeMetadataCacheOnDemand,
                )?
                .GetFrame(0)?
                .cast()?
        };
        let (mut w, mut h) = (0, 0);
        source.GetSize(&mut w, &mut h)?;
        let (w, h) = dimensions(w as f64, h as f64, limit);
        let scaler = factory.CreateBitmapScaler()?;
        scaler.Initialize(&source, w, h, WICBitmapInterpolationModeLinear)?;
        let converter = factory.CreateFormatConverter()?;
        converter.Initialize(
            &scaler,
            &GUID_WICPixelFormat32bppRGBA,
            WICBitmapDitherTypeNone,
            None,
            0.,
            WICBitmapPaletteTypeCustom,
        )?;
        let mut rgba = vec![0; (w * h * 4) as usize];
        converter.CopyPixels(std::ptr::null(), w * 4, &mut rgba)?;
        Ok(png_url(w, h, rgba))
    }
}

pub fn pdf(path: &str, index: u32, limit: u32) -> WinResult<Value> {
    use base64::Engine;
    use windows::{
        Data::Pdf::*,
        Storage::{StorageFile, Streams::*},
    };
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path))?.join()?;
    let doc = PdfDocument::LoadFromFileAsync(&file)?.join()?;
    let page = doc.GetPage(index)?;
    let size = page.Size()?;
    let scale = limit as f64 / size.Width.max(size.Height).max(1.) as f64;
    let (w, h) = dimensions(size.Width as f64 * scale, size.Height as f64 * scale, limit);
    let options = PdfPageRenderOptions::new()?;
    options.SetDestinationWidth(w)?;
    options.SetDestinationHeight(h)?;
    let stream = InMemoryRandomAccessStream::new()?;
    page.RenderWithOptionsToStreamAsync(&stream, &options)?
        .join()?;
    page.Close()?;
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
    let n = reader.LoadAsync(stream.Size()? as u32)?.join()?;
    let mut buf = vec![0; n as usize];
    reader.ReadBytes(&mut buf)?;
    Ok(
        serde_json::json!({"pages":doc.PageCount()?,"image":format!("data:image/png;base64,{}",base64::engine::general_purpose::STANDARD.encode(buf))}),
    )
}

struct Host {
    handler: IPreviewHandler,
    child: HWND,
    _ole: Ole,
}
impl Drop for Host {
    fn drop(&mut self) {
        unsafe {
            let _ = self.handler.Unload();
            let _ = DestroyWindow(self.child);
        }
    }
}
thread_local! {static HOST:RefCell<Option<Host>>=const{RefCell::new(None)};}
pub fn close() {
    HOST.with(|v| {
        v.take();
    });
}

pub fn office(hwnd: HWND, path: &str, bounds: [i32; 4]) -> Result<(), String> {
    close();
    let ext = format!(".{}", ext_of(path));
    if !matches!(
        ext.as_str(),
        ".doc" | ".docx" | ".xls" | ".xlsx" | ".ppt" | ".pptx" | ".dwg" | ".dxf" | ".wps" | ".et"
    ) {
        return Err("无预览组件".into());
    }
    let root = winreg::RegKey::predef(winreg::enums::HKEY_CLASSES_ROOT);
    let key = root
        .open_subkey(&ext)
        .ok()
        .and_then(|k| k.get_value::<String, _>("").ok())
        .unwrap_or_default();
    let class = [ext, key]
        .into_iter()
        .filter(|s| !s.is_empty())
        .find_map(|s| {
            root.open_subkey(format!(
                r"{}\shellex\{{8895b1c6-b41f-4c1c-a562-0d564250836f}}",
                s
            ))
            .ok()?
            .get_value::<String, _>("")
            .ok()
        })
        .ok_or("无预览组件")?;
    let [x, y, width, height] = bounds;
    let run = || -> WinResult<Host> {
        unsafe {
            let apt = Ole::enter()?;
            let clsid = CLSIDFromString(&HSTRING::from(class))?;
            let handler: IPreviewHandler = CoCreateInstance(&clsid, None, CLSCTX_LOCAL_SERVER)?;
            let file = HSTRING::from(path);
            if let Ok(loader) = handler.cast::<IInitializeWithStream>() {
                let stream = SHCreateStreamOnFileEx(&file, STGM_SHARE_DENY_NONE.0, 0, false, None)?;
                loader.Initialize(&stream, STGM_READ.0)?;
            } else if let Ok(loader) = handler.cast::<IInitializeWithFile>() {
                loader.Initialize(&file, STGM_READ.0)?;
            } else {
                let item: IShellItem = SHCreateItemFromParsingName(&file, None)?;
                handler
                    .cast::<IInitializeWithItem>()?
                    .Initialize(&item, STGM_READ.0)?;
            }
            let child = CreateWindowExW(
                Default::default(),
                w!("STATIC"),
                None,
                WS_CHILD | WS_VISIBLE | WS_CLIPCHILDREN,
                x,
                y,
                width,
                height,
                Some(hwnd),
                None,
                None,
                None,
            )?;
            let host = Host {
                handler,
                child,
                _ole: apt,
            };
            host.handler.SetWindow(
                child,
                &RECT {
                    left: 0,
                    top: 0,
                    right: width,
                    bottom: height,
                },
            )?;
            host.handler.DoPreview()?;
            BringWindowToTop(child)?;
            Ok(host)
        }
    };
    let host = run().map_err(|e| e.to_string())?;
    HOST.with(|v| v.replace(Some(host)));
    Ok(())
}

// Older WebView2 runtimes may not implement ICoreWebView2_19.
pub fn memory_mode(window: &WebviewWindow, hidden: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    let _ = window.with_webview(move |view| unsafe {
        if hidden {
            close();
        }
        if let Ok(web) = view
            .controller()
            .CoreWebView2()
            .and_then(|w| w.cast::<ICoreWebView2_19>())
        {
            let level = if hidden {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            };
            let _ = web.SetMemoryUsageTargetLevel(level);
        }
    });
}
