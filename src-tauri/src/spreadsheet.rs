// Read cached values only. A sparse worksheet can claim a range of 1M x 16K
// even when it contains just a handful of cells, so never allocate a full Range.
use calamine::{Data, DataRef, Reader, SheetType, SheetVisible, Xlsx};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    fs::File,
    io::{BufReader, Seek},
    path::Path,
};

const ROWS: usize = 40;
const COLUMNS: usize = 64;
const LIMIT: &str = "工作簿过大，已停止预览。请点击“打开”查看原文件。";
const INVALID: &str = "无法读取工作簿，文件可能已加密、损坏或格式不受支持。请点击“打开”查看。";

#[derive(Serialize)]
pub struct SheetPage {
    sheets: Vec<String>,
    rows: Vec<(u32, Vec<(u32, String)>)>,
    more: bool,
    clipped: bool,
}

fn cell_text(value: &DataRef<'_>) -> String {
    if let DataRef::DateTime(date) = value {
        if !date.is_duration() {
            let (y, m, d, h, min, s, _) = date.to_ymd_hms_milli();
            let mut text = format!("{y:04}-{m:02}-{d:02}");
            if (h, min, s) != (0, 0, 0) {
                text.push_str(&format!(" {h:02}:{min:02}:{s:02}"));
            }
            return text;
        }
    }
    Data::from(value.clone()).to_string()
}

pub fn read(path: &Path, sheet: usize, page: u32) -> Result<SheetPage, &'static str> {
    let mut file = File::open(path).map_err(|_| "无法打开文件，请检查访问权限")?;
    // Shared strings and styles are loaded once per read by the decoder.
    if file.metadata().map_err(|_| INVALID)?.len() > 64 << 20 {
        return Err(LIMIT);
    }
    {
        let mut zip = zip::ZipArchive::new(&mut file).map_err(|_| INVALID)?;
        let mut metadata = 0u64;
        for i in 0..zip.len() {
            let part = zip.by_index_raw(i).map_err(|_| INVALID)?;
            let name = part.name().to_ascii_lowercase();
            if name.starts_with("xl/worksheets/") {
                if part.size() > 128 << 20 {
                    return Err(LIMIT);
                }
            } else if name.ends_with(".xml") || name.ends_with(".rels") {
                metadata = metadata.saturating_add(part.size());
                if metadata > 8 << 20 {
                    return Err(LIMIT);
                }
            }
        }
    }
    file.rewind().map_err(|_| INVALID)?;
    let mut book = Xlsx::new(BufReader::new(file)).map_err(|_| INVALID)?;
    let sheets: Vec<_> = book
        .sheets_metadata()
        .iter()
        .filter(|s| s.visible == SheetVisible::Visible && s.typ == SheetType::WorkSheet)
        .map(|s| s.name.clone())
        .collect();
    let name = sheets
        .get(sheet)
        .ok_or("找不到可见工作表，请重新打开文件")?;
    let mut reader = book.worksheet_cells_reader(name).map_err(|_| INVALID)?;
    let mut rows = BTreeMap::<u32, Vec<(u32, String)>>::new();
    let mut previous = None;
    let mut skip = page as usize * ROWS;
    let mut more = false;
    let mut clipped = false;
    let mut columns = std::collections::BTreeSet::new();
    while let Some(cell) = reader.next_cell().map_err(|_| INVALID)? {
        if matches!(cell.get_value(), DataRef::Empty) {
            continue;
        }
        let (row, col) = cell.get_position();
        let mut text = cell_text(cell.get_value());
        if text.trim().is_empty() {
            continue;
        }
        if previous != Some(row) {
            if rows.len() == ROWS {
                more = true;
                break;
            }
            if previous.is_some() {
                skip = skip.saturating_sub(1);
            }
            previous = Some(row);
        }
        if skip > 0 {
            continue;
        }
        let entries = rows.entry(row).or_default();
        if columns.len() >= COLUMNS && !columns.contains(&col) {
            clipped = true;
            continue;
        }
        columns.insert(col);
        let limit = 256;
        if text.len() > limit {
            let mut end = limit;
            while !text.is_char_boundary(end) {
                end -= 1;
            }
            text.truncate(end);
            text.push('…');
            clipped = true;
        }
        entries.push((col, text));
    }
    Ok(SheetPage {
        sheets,
        rows: rows.into_iter().collect(),
        more,
        clipped,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::{write::SimpleFileOptions, ZipWriter};

    #[test]
    fn paged_sparse_values_and_hidden_tabs() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("台账.xlsx");
        let mut zip = ZipWriter::new(File::create(&path).unwrap());
        let mut part = |name: &str, xml: &str| {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(xml.as_bytes()).unwrap();
        };
        part(
            "xl/_rels/workbook.xml.rels",
            r#"<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>"#,
        );
        part(
            "xl/workbook.xml",
            r#"<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="台账" sheetId="1" r:id="rId1"/><sheet name="隐藏" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>"#,
        );
        let mut xml = String::from("<worksheet><sheetData>");
        for i in 1..=41 {
            xml.push_str(&format!(
                r#"<row r="{i}"><c r="AA{i}"><v>{i}</v></c></row>"#
            ));
        }
        xml.push_str("</sheetData></worksheet>");
        part("xl/worksheets/sheet1.xml", &xml);
        zip.finish().unwrap();
        let first = read(&path, 0, 0).unwrap();
        assert_eq!(first.sheets, ["台账"]);
        assert!(first.more);
        assert_eq!(first.rows.len(), 40);
        let last = read(&path, 0, 1).unwrap();
        assert_eq!(last.rows, vec![(40, vec![(26, "41".into())])]);
        assert!(!last.more);
        assert!(read(&path, 1, 0).is_err());
    }
}
