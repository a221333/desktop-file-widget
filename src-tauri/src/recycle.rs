// Only permit Shell operations marked for recycling. Never fall back to unlink.
use std::{
    path::{Component, Path, Prefix},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
use windows::{
    core::{implement, Ref, Result as WinResult, HRESULT, HSTRING, PCWSTR},
    Win32::{
        Foundation::{E_ABORT, HWND},
        Storage::FileSystem::GetDriveTypeW,
        System::{
            Com::{CoCreateInstance, CLSCTX_INPROC_SERVER},
            Ole::{OleInitialize, OleUninitialize},
        },
        UI::Shell::*,
    },
};

#[implement(IFileOperationProgressSink)]
struct RecycleGuard(Arc<AtomicBool>);

#[allow(non_snake_case)]
impl IFileOperationProgressSink_Impl for RecycleGuard_Impl {
    fn PreDeleteItem(&self, flags: u32, _: Ref<IShellItem>) -> WinResult<()> {
        if flags & TSF_DELETE_RECYCLE_IF_POSSIBLE.0 as u32 == 0 {
            return Err(E_ABORT.into());
        }
        Ok(())
    }

    fn PostDeleteItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        status: HRESULT,
        created: Ref<IShellItem>,
    ) -> WinResult<()> {
        self.0
            .store(status.is_ok() && !created.is_null(), Ordering::Release);
        Ok(())
    }

    fn StartOperations(&self) -> WinResult<()> {
        Ok(())
    }
    fn FinishOperations(&self, _: HRESULT) -> WinResult<()> {
        Ok(())
    }
    fn UpdateProgress(&self, _: u32, _: u32) -> WinResult<()> {
        Ok(())
    }
    fn ResetTimer(&self) -> WinResult<()> {
        Ok(())
    }
    fn PauseTimer(&self) -> WinResult<()> {
        Ok(())
    }
    fn ResumeTimer(&self) -> WinResult<()> {
        Ok(())
    }
    fn PreRenameItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR) -> WinResult<()> {
        Err(E_ABORT.into())
    }
    fn PostRenameItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: &PCWSTR,
        _: HRESULT,
        _: Ref<IShellItem>,
    ) -> WinResult<()> {
        Ok(())
    }
    fn PreMoveItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: Ref<IShellItem>,
        _: &PCWSTR,
    ) -> WinResult<()> {
        Err(E_ABORT.into())
    }
    fn PostMoveItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: Ref<IShellItem>,
        _: &PCWSTR,
        _: HRESULT,
        _: Ref<IShellItem>,
    ) -> WinResult<()> {
        Ok(())
    }
    fn PreCopyItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: Ref<IShellItem>,
        _: &PCWSTR,
    ) -> WinResult<()> {
        Err(E_ABORT.into())
    }
    fn PostCopyItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: Ref<IShellItem>,
        _: &PCWSTR,
        _: HRESULT,
        _: Ref<IShellItem>,
    ) -> WinResult<()> {
        Ok(())
    }
    fn PreNewItem(&self, _: u32, _: Ref<IShellItem>, _: &PCWSTR) -> WinResult<()> {
        Err(E_ABORT.into())
    }
    fn PostNewItem(
        &self,
        _: u32,
        _: Ref<IShellItem>,
        _: &PCWSTR,
        _: &PCWSTR,
        _: u32,
        _: HRESULT,
        _: Ref<IShellItem>,
    ) -> WinResult<()> {
        Ok(())
    }
}

fn local_file(path: &Path) -> Option<HSTRING> {
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return None;
    };
    let Prefix::Disk(letter) = prefix.kind() else {
        return None;
    };
    // Reject shortcuts into the bin, path traversal and non-files.
    if path.components().any(|part| match part {
        Component::ParentDir => true,
        Component::Normal(name) => name.eq_ignore_ascii_case("$Recycle.Bin"),
        _ => false,
    }) || !path.is_absolute()
        || !path.symlink_metadata().ok()?.is_file()
    {
        return None;
    }
    let root = HSTRING::from(format!("{}:\\", letter as char));
    const DRIVE_FIXED: u32 = 3;
    if unsafe { GetDriveTypeW(&root) } != DRIVE_FIXED {
        return None;
    }
    let mut info = SHQUERYRBINFO {
        cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
        ..Default::default()
    };
    unsafe {
        SHQueryRecycleBinW(&root, &mut info).ok()?;
    }
    Some(HSTRING::from(path.as_os_str()))
}

unsafe fn recycle_one(hwnd: HWND, path: &HSTRING) -> WinResult<bool> {
    let item: IShellItem = SHCreateItemFromParsingName(path, None)?;
    let operation: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;
    operation.SetOwnerWindow(hwnd)?;
    operation.SetOperationFlags(
        FOFX_RECYCLEONDELETE
            | FOF_ALLOWUNDO
            | FOF_NO_CONNECTED_ELEMENTS
            | FOF_SILENT
            | FOF_NOERRORUI
            | FOFX_EARLYFAILURE
            | FOF_NORECURSEREPARSE,
    )?;
    let recycled = Arc::new(AtomicBool::new(false));
    let sink: IFileOperationProgressSink = RecycleGuard(recycled.clone()).into();
    operation.DeleteItem(&item, &sink)?;
    operation.PerformOperations()?;
    Ok(!operation.GetAnyOperationsAborted()?.as_bool() && recycled.load(Ordering::Acquire))
}

pub fn run(owner: isize, paths: Vec<String>) -> Result<Vec<String>, String> {
    let mut done = vec![];
    unsafe {
        OleInitialize(None).map_err(|e| e.to_string())?;
        for path in paths {
            let Some(name) = local_file(Path::new(&path)) else {
                continue;
            };
            if recycle_one(HWND(owner as *mut _), &name).unwrap_or(false) {
                done.push(path);
            }
        }
        OleUninitialize();
    }
    Ok(done)
}
