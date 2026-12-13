// File operations never delete a source. Commit complete outputs in the destination directory.
use serde::Serialize;
use std::{
    collections::HashSet,
    fs::{self, File},
    io::{self, Write},
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;
use zip::{write::SimpleFileOptions, ZipWriter};

#[derive(Default, Serialize, Debug)]
pub struct Report {
    pub done: usize,
    pub skipped: usize,
    pub failed: Vec<String>,
    pub conflicts: Vec<String>,
}

fn numbered(name: &Path, n: usize) -> String {
    let stem = name.file_stem().unwrap_or_default().to_string_lossy();
    let ext = name
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    format!("{stem} ({n}){ext}")
}

fn source(path: &str) -> io::Result<File> {
    if !Path::new(path).is_absolute() || !Path::new(path).is_file() {
        return Err(io::Error::other("文件不存在或不是普通文件"));
    }
    File::open(path)
}

fn copy_one(
    path: &str,
    dir: &Path,
    policy: &str,
    protected: &HashSet<PathBuf>,
) -> io::Result<bool> {
    let mut input = source(path)?;
    let name = Path::new(path).file_name().unwrap();
    let dest = dir.join(name);
    if dest.try_exists()? {
        if policy == "skip" {
            return Ok(false);
        }
        if policy == "replace" && (protected.contains(&dest.canonicalize()?) || !dest.is_file()) {
            return Ok(false);
        }
    }
    let mut temp = NamedTempFile::new_in(dir)?;
    io::copy(&mut input, &mut temp)?;
    temp.flush()?;
    if policy == "replace" {
        temp.persist(dest)?;
    } else {
        let mut target = dest;
        for i in 2.. {
            match temp.persist_noclobber(&target) {
                Ok(_) => break,
                Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists => {
                    if policy != "both" {
                        return Ok(false);
                    }
                    temp = e.file;
                    target = dir.join(numbered(Path::new(name), i));
                }
                Err(e) => return Err(e.error),
            }
        }
    }
    Ok(true)
}

pub fn copy(paths: Vec<String>, dir: &Path, policy: &str) -> Result<Report, String> {
    if !dir.is_absolute() || !dir.is_dir() {
        return Err("目标文件夹不可用".into());
    }
    let mut result = Report::default();
    let mut names = HashSet::new();
    if policy == "ask" {
        for p in &paths {
            if let Some(name) = Path::new(p).file_name() {
                let key = name.to_string_lossy().to_lowercase();
                if !names.insert(key.clone()) || dir.join(name).exists() {
                    result.conflicts.push(key);
                }
            }
        }
        if !result.conflicts.is_empty() {
            return Ok(result);
        }
    }
    let mut protected: HashSet<_> = paths
        .iter()
        .filter_map(|p| fs::canonicalize(p).ok())
        .collect();
    for p in paths {
        match copy_one(&p, dir, policy, &protected) {
            Ok(true) => {
                result.done += 1;
                if policy == "replace" {
                    if let Ok(dest) = dir.join(Path::new(&p).file_name().unwrap()).canonicalize() {
                        protected.insert(dest);
                    }
                }
            }
            Ok(false) => result.skipped += 1,
            Err(e) => result.failed.push(format!("{p} · {e}")),
        }
    }
    Ok(result)
}

pub fn archive(paths: Vec<String>, dest: &Path) -> Result<Report, String> {
    if !dest.is_absolute()
        || dest.exists()
        || !dest
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("zip"))
    {
        return Err("请另选一个尚不存在的 ZIP 文件名".into());
    }
    let mut temp =
        NamedTempFile::new_in(dest.parent().ok_or("无效路径")?).map_err(|e| e.to_string())?;
    let mut zip = ZipWriter::new(temp.as_file_mut());
    let mut names = HashSet::new();
    let mut result = Report::default();
    for p in paths {
        let mut input = match source(&p) {
            Ok(f) => f,
            Err(e) => {
                result.failed.push(format!("{p} · {e}"));
                continue;
            }
        };
        let file = Path::new(Path::new(&p).file_name().unwrap());
        let mut entry = file.to_string_lossy().to_string();
        let mut n = 2;
        while !names.insert(entry.to_lowercase()) {
            entry = numbered(file, n);
            n += 1;
        }
        zip.start_file(entry, SimpleFileOptions::default().large_file(true))
            .map_err(|e| e.to_string())?;
        io::copy(&mut input, &mut zip).map_err(|e| format!("打包中止 {p} · {e}"))?;
        result.done += 1;
    }
    zip.finish().map_err(|e| e.to_string())?;
    if result.done > 0 {
        temp.persist_noclobber(dest).map_err(|e| e.to_string())?;
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn copy_and_archive() {
        let root = tempfile::tempdir().unwrap();
        let src = root.path().join("发票 01.pdf");
        fs::write(&src, b"original").unwrap();
        let folder = root.path().join("out");
        fs::create_dir(&folder).unwrap();
        let dest = folder.join(src.file_name().unwrap());
        fs::write(&dest, b"existing").unwrap();
        let paths = vec![src.display().to_string()];
        assert_eq!(
            copy(paths.clone(), &folder, "ask").unwrap().conflicts.len(),
            1
        );
        assert_eq!(copy(paths.clone(), &folder, "skip").unwrap().skipped, 1);
        assert_eq!(copy(paths.clone(), &folder, "both").unwrap().done, 1);
        assert_eq!(fs::read(&dest).unwrap(), b"existing");
        assert_eq!(
            fs::read(folder.join("发票 01 (2).pdf")).unwrap(),
            b"original"
        );
        assert_eq!(copy(paths.clone(), &folder, "replace").unwrap().done, 1);
        assert_eq!(
            copy(paths.clone(), root.path(), "replace").unwrap().skipped,
            1
        );
        assert_eq!(fs::read(&src).unwrap(), b"original");
        let out = root.path().join("batch.zip");
        let report = archive(
            vec![
                paths[0].clone(),
                dest.display().to_string(),
                "missing".into(),
            ],
            &out,
        )
        .unwrap();
        assert_eq!((report.done, report.failed.len()), (2, 1));
        let mut z = zip::ZipArchive::new(File::open(&out).unwrap()).unwrap();
        assert_eq!(z.by_name("发票 01 (2).pdf").unwrap().size(), 8);
        assert!(archive(paths, &out).is_err());
    }
}
