//! Import, export and backups as the window offers them
//! (docs/plan/14-import-export.md). The save and folder dialogs are the
//! operating system's own, opened from here (the dialog plugin is used from
//! Rust only; the webview gets no dialog or `fs` permission), so the path a
//! file is written to is one the person picked in a native dialog and the
//! core writes it; the export's bytes never cross to the webview.
//!
//! Without the `shell` feature this module is the naming rules, tested
//! without Tauri.

/// The extension an export in `format` is saved with.
pub fn extension_for(format: &str, sealed: bool) -> &'static str {
    match (format, sealed) {
        ("lockdown", true) => "lockdown",
        ("lockdown", false) => "lockdown.json",
        ("cxf", _) => "cxf.json",
        ("csv", _) => "csv",
        ("kdbx", _) => "kdbx",
        ("age", _) => "lockdown.age",
        _ => "bin",
    }
}

/// The name the save dialog suggests: `lockdown-export-2026-10-18.lockdown`.
pub fn suggested_name(format: &str, sealed: bool, date: &str) -> String {
    format!("lockdown-export-{date}.{}", extension_for(format, sealed))
}

/// The dialog's filter for `format`: a name and the extensions.
pub fn filter_for(format: &str, sealed: bool) -> (&'static str, &'static [&'static str]) {
    match (format, sealed) {
        ("lockdown", true) => ("Lockdown backup", &["lockdown"]),
        ("lockdown", false) => ("Lockdown export (plain text)", &["json"]),
        ("cxf", _) => ("CXF file (plain text)", &["json"]),
        ("csv", _) => ("CSV file (plain text)", &["csv"]),
        ("kdbx", _) => ("KeePass database", &["kdbx"]),
        ("age", _) => ("Lockdown export locked to a public key", &["age"]),
        _ => ("File", &["*"]),
    }
}

/// Today's date as `YYYY-MM-DD` (UTC), for a suggested file name.
pub fn today() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    lockdown_cxf_date(secs)
}

fn lockdown_cxf_date(secs: i64) -> String {
    // Howard Hinnant's civil-from-days, as the importers use.
    let days = secs.div_euclid(86_400);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Places the person chose in a native dialog, held on the Rust side
/// under one-time numbers so the webview can name a place but never make
/// one up.
#[derive(Default)]
pub struct Picked {
    inner: std::sync::Mutex<(u64, std::collections::BTreeMap<u64, std::path::PathBuf>)>,
}

/// A chosen place, as the webview sees it.
#[derive(Clone, Debug, serde::Serialize)]
pub struct Chosen {
    /// The number to hand back.
    pub token: u64,
    /// The path, to show.
    pub path: String,
    /// The file or folder name, to show.
    pub name: String,
}

impl Picked {
    /// Holds `path` and answers with its number.
    pub fn hold(&self, path: std::path::PathBuf) -> Chosen {
        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        g.0 += 1;
        let token = g.0;
        // Only the newest few are kept: a place is chosen to be used.
        while g.1.len() >= 4 {
            let first = *g.1.keys().next().unwrap_or(&0);
            g.1.remove(&first);
        }
        let chosen = Chosen {
            token,
            path: path.display().to_string(),
            name: path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| path.display().to_string()),
        };
        g.1.insert(token, path);
        chosen
    }

    /// The place held under `token`.
    pub fn get(&self, token: u64) -> Option<std::path::PathBuf> {
        let g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        g.1.get(&token).cloned()
    }

    /// Lets go of `token`'s place.
    pub fn take(&self, token: u64) -> Option<std::path::PathBuf> {
        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        g.1.remove(&token)
    }
}

/// The largest file the import reads: a Lockdown backup's own cap, the
/// biggest of the core's.
pub const MAX_IMPORT_BYTES: u64 = 512 * 1024 * 1024;

/// The file the import was read from, so it can be deleted once its items
/// are in. The webview can only ask for the file it was given a number for,
/// and only after that file's import was kept.
#[derive(Default)]
pub struct ImportSource {
    inner: std::sync::Mutex<Option<Source>>,
}

struct Source {
    token: u64,
    path: std::path::PathBuf,
    sha256: [u8; 32],
    /// The preview it was read for, then whether that was kept.
    preview: Option<u64>,
    kept: bool,
}

fn digest(bytes: &[u8]) -> [u8; 32] {
    use sha2::Digest as _;
    sha2::Sha256::digest(bytes).into()
}

/// Reads the file at `path` for the import: a file, not a folder, and not
/// over the cap.
pub fn read_import(path: &std::path::Path) -> Result<zeroize::Zeroizing<Vec<u8>>, String> {
    let meta = std::fs::metadata(path)
        .map_err(|_| "Lockdown can't open that file; choose it again".to_string())?;
    if !meta.is_file() {
        return Err("that's a folder; choose the file your old app saved".into());
    }
    if meta.len() > MAX_IMPORT_BYTES {
        return Err("that file is too big to be an export".into());
    }
    std::fs::read(path)
        .map(zeroize::Zeroizing::new)
        .map_err(|_| "Lockdown can't read that file; check that you may open it".into())
}

impl ImportSource {
    /// Notes the file `token` names and what was in it.
    pub fn read(&self, token: u64, path: std::path::PathBuf, bytes: &[u8]) {
        *self.inner.lock().unwrap_or_else(|e| e.into_inner()) = Some(Source {
            token,
            path,
            sha256: digest(bytes),
            preview: None,
            kept: false,
        });
    }

    /// The preview that came of it.
    pub fn previewed(&self, token: u64, preview: u64) {
        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(s) = g.as_mut().filter(|s| s.token == token) {
            s.preview = Some(preview);
        }
    }

    /// That preview was kept, so its file may go.
    pub fn kept(&self, preview: u64) {
        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(s) = g.as_mut().filter(|s| s.preview == Some(preview)) {
            s.kept = true;
        }
    }

    /// Deletes the file, for good. Refused before its items are in, and
    /// when what is there now isn't what was brought in.
    pub fn delete(&self, token: u64) -> Result<(), String> {
        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let source = g
            .as_ref()
            .filter(|s| s.token == token && s.kept)
            .ok_or("Lockdown deletes a file only after bringing it in")?;
        // The real file, not a link to it.
        let path = match std::fs::canonicalize(&source.path) {
            Ok(p) => p,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                *g = None;
                return Ok(());
            }
            Err(_) => return Err("Lockdown can't reach that file; delete it yourself".into()),
        };
        if digest(&read_import(&path)?) != source.sha256 {
            return Err(
                "that file changed since it was brought in, so Lockdown left it alone; delete it yourself".into(),
            );
        }
        std::fs::remove_file(&path).map_err(|_| {
            "Lockdown isn't allowed to delete that file; delete it yourself".to_string()
        })?;
        *g = None;
        Ok(())
    }
}

/// The last export saved, so it can be shown in its folder.
#[derive(Default)]
pub struct LastExport(std::sync::Mutex<Option<std::path::PathBuf>>);

impl LastExport {
    /// Remembers it.
    pub fn set(&self, path: std::path::PathBuf) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(path);
    }

    /// Where it is.
    pub fn get(&self) -> Option<std::path::PathBuf> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

/// What a drop on the window says to the page: a file to import, by number.
pub const DROPPED: &str = "lockdown://import-dropped";
/// A file is over the window (`true`), or left it.
pub const DRAGGING: &str = "lockdown://import-dragging";

#[cfg(feature = "shell")]
pub(crate) mod commands {
    use lockdown_app::{
        App, AppError, AppResult, BackupStatus, ErrorCode, ExportDone, ExportPreview, GateInput,
        ImportFormatView, ImportPreview, ImportReport,
    };
    use tauri::{AppHandle, Emitter, Manager, State};
    use tauri_plugin_dialog::DialogExt;
    use tauri_plugin_opener::OpenerExt;

    use super::{
        Chosen, DRAGGING, DROPPED, ImportSource, LastExport, Picked, filter_for, read_import,
        suggested_name, today,
    };

    fn failed(message: impl Into<String>) -> AppError {
        AppError {
            code: ErrorCode::Refused,
            message: message.into(),
            detail: None,
        }
    }

    async fn blocking<T, F>(app: &App, f: F) -> AppResult<T>
    where
        T: Send + 'static,
        F: FnOnce(App) -> AppResult<T> + Send + 'static,
    {
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || f(app))
            .await
            .map_err(|e| failed(format!("the call didn't finish: {e}")))?
    }

    /// The formats the import wizard lists.
    #[tauri::command]
    pub(crate) async fn import_formats(app: State<'_, App>) -> AppResult<Vec<ImportFormatView>> {
        Ok(app.import_formats())
    }

    /// Asks for the file to import, in the OS's own dialog. The webview
    /// gets a number and the name; the file is read here. `None` when the
    /// person closed the dialog.
    #[tauri::command]
    pub(crate) async fn import_choose(
        handle: AppHandle,
        picked: State<'_, Picked>,
    ) -> AppResult<Option<Chosen>> {
        let path = tauri::async_runtime::spawn_blocking(move || {
            handle
                .dialog()
                .file()
                .set_title("Choose the file from your old app")
                .blocking_pick_file()
        })
        .await
        .map_err(|e| failed(format!("the file dialog didn't open: {e}")))?;
        let Some(path) = path else {
            return Ok(None);
        };
        let path = path
            .into_path()
            .map_err(|_| failed("pick a file on this computer"))?;
        Ok(Some(picked.hold(path)))
    }

    /// A file dragged over the window or dropped on it. The path stays
    /// here: the page hears a number and the name, and does nothing with
    /// them unless Import is open.
    pub(crate) fn on_drag(window: &tauri::Window, event: &tauri::DragDropEvent) {
        let over = match event {
            tauri::DragDropEvent::Enter { .. } => true,
            tauri::DragDropEvent::Drop { paths, .. } => {
                if let [path] = paths.as_slice()
                    && let Some(picked) = window.try_state::<Picked>()
                {
                    let _ = window.emit_to("main", DROPPED, picked.hold(path.clone()));
                }
                false
            }
            tauri::DragDropEvent::Leave => false,
            _ => return,
        };
        let _ = window.emit_to("main", DRAGGING, over);
    }

    /// Parses the file chosen under `file` and answers with counts and
    /// words only. The bytes never reach the webview.
    // Two of the seven are Tauri's injected states.
    #[allow(clippy::too_many_arguments)]
    #[tauri::command]
    pub(crate) async fn import_preview(
        app: State<'_, App>,
        picked: State<'_, Picked>,
        source: State<'_, ImportSource>,
        file: u64,
        format: String,
        password: Option<Vec<u8>>,
        vault: Option<String>,
    ) -> AppResult<ImportPreview> {
        let path = picked
            .get(file)
            .ok_or_else(|| failed("choose the file again"))?;
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        let from = path.clone();
        let mut bytes = blocking(&app, move |_| read_import(&from).map_err(failed)).await?;
        source.read(file, path, &bytes);
        let bytes = std::mem::take(&mut *bytes);
        let preview = blocking(&app, move |a| {
            a.import_preview(bytes, &format, &name, password, vault)
        })
        .await?;
        source.previewed(file, preview.token);
        Ok(preview)
    }

    /// Counts the previewed import again for another vault.
    #[tauri::command]
    pub(crate) async fn import_into(
        app: State<'_, App>,
        token: u64,
        vault: Option<String>,
    ) -> AppResult<ImportPreview> {
        blocking(&app, move |a| a.import_into(token, vault)).await
    }

    /// Keeps the previewed import.
    #[tauri::command]
    pub(crate) async fn import_commit(
        app: State<'_, App>,
        source: State<'_, ImportSource>,
        token: u64,
    ) -> AppResult<ImportReport> {
        let report = blocking(&app, move |a| a.import_commit(token)).await?;
        source.kept(token);
        Ok(report)
    }

    /// Deletes the file chosen under `file`, once its items are in.
    #[tauri::command]
    pub(crate) async fn import_delete_file(
        source: State<'_, ImportSource>,
        file: u64,
    ) -> AppResult<()> {
        source.delete(file).map_err(failed)
    }

    /// Drops the previewed import.
    #[tauri::command]
    pub(crate) async fn import_cancel(app: State<'_, App>) -> AppResult<()> {
        blocking(&app, |a| a.import_cancel()).await
    }

    /// What an export would carry and leave out. `sealed` (added in doc 48;
    /// absent is a plain file) counts a locked Lockdown backup, which
    /// carries every crown jewel while "Include crown jewels" is on.
    #[tauri::command]
    pub(crate) async fn export_preview(
        app: State<'_, App>,
        format: String,
        vault: Option<String>,
        sealed: Option<bool>,
    ) -> AppResult<ExportPreview> {
        let sealed = sealed.unwrap_or(false);
        blocking(&app, move |a| a.export_preview_for(&format, vault, sealed)).await
    }

    /// Asks where to save, in the OS's own dialog. The path stays here,
    /// under a one-time number; the webview gets the number and the file's
    /// name to show, and hands the number to `export_save`. `None` when
    /// the person closed the dialog.
    #[tauri::command]
    pub(crate) async fn export_choose(
        handle: AppHandle,
        picked: State<'_, Picked>,
        format: String,
        sealed: bool,
    ) -> AppResult<Option<Chosen>> {
        let (name, exts) = filter_for(&format, sealed);
        let suggested = suggested_name(&format, sealed, &today());
        let path = tauri::async_runtime::spawn_blocking(move || {
            handle
                .dialog()
                .file()
                .set_title("Save the export")
                .set_file_name(suggested)
                .add_filter(name, exts)
                .blocking_save_file()
        })
        .await
        .map_err(|e| failed(format!("the save dialog didn't open: {e}")))?;
        let Some(path) = path else {
            return Ok(None);
        };
        let path = path.into_path().map_err(|_| {
            failed("that place can't be written from here; pick a folder on this computer")
        })?;
        Ok(Some(picked.hold(path)))
    }

    /// Has the core write the export to the place chosen under `target`,
    /// after the `Reveal` gate. A plain file needs `plain_confirmed`. The
    /// chosen place stays held until the write succeeds, so the gate can
    /// ask and call again.
    // Three of the nine are Tauri's injected states; the six the webview
    // sends are the place, the format, the password, the yes, the vault, the gate.
    #[allow(clippy::too_many_arguments)]
    #[tauri::command]
    pub(crate) async fn export_save(
        app: State<'_, App>,
        picked: State<'_, Picked>,
        last: State<'_, LastExport>,
        target: u64,
        format: String,
        password: Option<Vec<u8>>,
        plain_confirmed: bool,
        vault: Option<String>,
        gate: Option<GateInput>,
    ) -> AppResult<ExportDone> {
        let gate = gate.unwrap_or_default();
        let path = picked
            .get(target)
            .ok_or_else(|| failed("choose where to save first"))?;
        let done = blocking(&app, move |a| {
            a.export_to(path, &format, password, plain_confirmed, vault, gate)
        })
        .await?;
        if let Some(path) = picked.take(target) {
            last.set(path);
        }
        Ok(done)
    }

    /// Shows the last export saved, in its folder.
    #[tauri::command]
    pub(crate) async fn export_show(
        handle: AppHandle,
        last: State<'_, LastExport>,
    ) -> AppResult<()> {
        let path = last.get().ok_or_else(|| failed("nothing was saved yet"))?;
        handle
            .opener()
            .reveal_item_in_dir(path)
            .map_err(|_| failed("Lockdown couldn't open that folder; find the file yourself"))
    }

    /// Turns a crown jewel's "include in exports and backups" on (behind
    /// the `Reveal` gate) or off.
    #[tauri::command]
    pub(crate) async fn set_export_opt_in(
        app: State<'_, App>,
        id: String,
        on: bool,
        gate: Option<GateInput>,
    ) -> AppResult<u64> {
        let gate = gate.unwrap_or_default();
        blocking(&app, move |a| a.set_export_opt_in(&id, on, gate)).await
    }

    /// Automatic backups as they stand.
    #[tauri::command]
    pub(crate) async fn backup_status(app: State<'_, App>) -> AppResult<BackupStatus> {
        blocking(&app, |a| a.backup_status()).await
    }

    /// The OS's folder picker. The folder stays here under a one-time
    /// number; the webview gets the number and the path to show (a path is
    /// not a secret), and hands the number to `backup_setup`.
    #[tauri::command]
    pub(crate) async fn backup_pick_folder(
        handle: AppHandle,
        picked: State<'_, Picked>,
    ) -> AppResult<Option<Chosen>> {
        let path = tauri::async_runtime::spawn_blocking(move || {
            handle
                .dialog()
                .file()
                .set_title("Choose a folder for backups")
                .blocking_pick_folder()
        })
        .await
        .map_err(|e| failed(format!("the folder dialog didn't open: {e}")))?;
        match path {
            None => Ok(None),
            Some(p) => {
                let p = p
                    .into_path()
                    .map_err(|_| failed("pick a folder on this computer"))?;
                Ok(Some(picked.hold(p)))
            }
        }
    }

    /// Turns backups on or changes them, behind the `Reveal` gate: the
    /// folder chosen under `folder` (or the one in use when `None`), how
    /// often, how many to keep, and the backup password the first time.
    #[tauri::command]
    pub(crate) async fn backup_setup(
        app: State<'_, App>,
        picked: State<'_, Picked>,
        folder: Option<u64>,
        password: Option<Vec<u8>>,
        interval_hours: u32,
        keep_last: u32,
        gate: Option<GateInput>,
    ) -> AppResult<BackupStatus> {
        let gate = gate.unwrap_or_default();
        let dir = match folder {
            Some(t) => picked
                .get(t)
                .map(|p| p.display().to_string())
                .ok_or_else(|| failed("choose the folder again"))?,
            None => blocking(&app, |a| a.settings())
                .await?
                .backup
                .folder
                .ok_or_else(|| failed("choose a folder for backups first"))?,
        };
        let status = blocking(&app, move |a| {
            a.backup_setup(dir, password, interval_hours, keep_last, gate)
        })
        .await?;
        if let Some(t) = folder {
            picked.take(t);
        }
        Ok(status)
    }

    /// Writes a backup now.
    #[tauri::command]
    pub(crate) async fn backup_now(app: State<'_, App>) -> AppResult<BackupStatus> {
        blocking(&app, |a| a.backup_now()).await
    }

    /// Turns scheduled backups off; `forget` also drops the backup password here.
    #[tauri::command]
    pub(crate) async fn backup_off(app: State<'_, App>, forget: bool) -> AppResult<BackupStatus> {
        blocking(&app, move |a| a.backup_off(forget)).await
    }

    /// Opens a backup from the folder for the import preview.
    #[tauri::command]
    pub(crate) async fn backup_restore_preview(
        app: State<'_, App>,
        name: String,
        password: Option<Vec<u8>>,
    ) -> AppResult<ImportPreview> {
        blocking(&app, move |a| a.backup_restore_preview(&name, password)).await
    }

    /// Turns "Include crown jewels" on or off for locked backups (D138 as
    /// decided, doc 48), behind the `Reveal` gate both ways.
    #[tauri::command]
    pub(crate) async fn backup_crown_jewels(
        app: State<'_, App>,
        on: bool,
        gate: Option<GateInput>,
    ) -> AppResult<BackupStatus> {
        let gate = gate.unwrap_or_default();
        blocking(&app, move |a| a.backup_crown_jewels(on, gate)).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_say_whether_the_file_is_sealed() {
        assert_eq!(
            suggested_name("lockdown", true, "2026-10-18"),
            "lockdown-export-2026-10-18.lockdown"
        );
        assert_eq!(
            suggested_name("lockdown", false, "2026-10-18"),
            "lockdown-export-2026-10-18.lockdown.json"
        );
        assert_eq!(extension_for("kdbx", true), "kdbx");
        assert_eq!(filter_for("csv", false).0, "CSV file (plain text)");
        assert_eq!(lockdown_cxf_date(0), "1970-01-01");
        assert_eq!(lockdown_cxf_date(1_792_281_600), "2026-10-18");
        assert_eq!(today().len(), 10);
    }

    #[test]
    fn the_old_apps_file_goes_only_once_its_items_are_in_and_only_unchanged() {
        let dir = std::env::temp_dir().join(format!("lockdown-import-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("export.csv");
        let write = |text: &str| std::fs::write(&path, text).unwrap();
        write("title,password");
        let source = ImportSource::default();
        source.read(3, path.clone(), &read_import(&path).unwrap());
        source.previewed(3, 7);
        assert!(source.delete(3).is_err(), "its items aren't in yet");
        source.kept(8);
        assert!(source.delete(3).is_err(), "another import was kept");
        source.kept(7);
        assert!(source.delete(4).is_err(), "another file's number");
        write("something else");
        assert!(source.delete(3).unwrap_err().contains("changed"));
        write("title,password");
        source.delete(3).unwrap();
        assert!(!path.exists());
        assert!(source.delete(3).is_err(), "once");
        assert!(read_import(&dir).unwrap_err().contains("folder"));
        std::fs::remove_dir(&dir).unwrap();
    }

    #[test]
    fn a_chosen_place_is_named_by_number_and_used_once() {
        let p = Picked::default();
        let a = p.hold("/home/ada/export.lockdown".into());
        assert_eq!(a.name, "export.lockdown");
        assert_eq!(p.get(a.token).unwrap().display().to_string(), a.path);
        assert!(
            p.get(a.token + 1).is_none(),
            "a number never handed out names nothing"
        );
        assert!(p.take(a.token).is_some());
        assert!(p.get(a.token).is_none());
        for i in 0..10 {
            p.hold(format!("/tmp/{i}").into());
        }
        assert!(p.inner.lock().unwrap().1.len() <= 4);
    }
}
