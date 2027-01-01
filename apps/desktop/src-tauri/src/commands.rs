//! One Tauri command per app operation. Every command runs the blocking
//! call on a worker thread (`spawn_blocking`), never on the main thread,
//! so a sync over the network never freezes the window. Errors cross as
//! `lockdown_app::AppError` (a code and plain words).

use std::time::Duration;

use lockdown_app::{
    App, AppError, AppResult, ApprovalKind, ErrorCode, GateInput, LockPolicy, Settings,
};
use serde::{Deserialize, Serialize};
use tauri::ipc::Response;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

use crate::clipboard::{self, ClipboardGuard};
use crate::items::{FieldChangeInput, into_changes};

fn failed(message: impl Into<String>) -> AppError {
    AppError {
        code: ErrorCode::Refused,
        message: message.into(),
        detail: None,
    }
}

/// Runs `f` off the main thread and waits for it.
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

#[tauri::command]
async fn probe(app: State<'_, App>) -> AppResult<lockdown_app::Probe> {
    blocking(&app, |a| a.probe()).await
}

/// Opens what is here; with `create`, the first open after a join. The
/// core refuses to make device keys from nothing: a new vault starts
/// sealed (`first_run_create`, `account_login_sealed`, `recover_sealed`,
/// the sealed `join_start`), and the join opens with `open_joined`.
#[tauri::command]
async fn open_vault(app: State<'_, App>, create: bool) -> AppResult<lockdown_app::Status> {
    blocking(&app, move |a| a.open_or_create(create)).await
}

#[tauri::command]
async fn unlock(app: State<'_, App>) -> AppResult<lockdown_app::Status> {
    blocking(&app, |a| a.unlock()).await
}

#[tauri::command]
async fn lock(app: State<'_, App>, guard: State<'_, ClipboardGuard>) -> AppResult<()> {
    guard.forget();
    blocking(&app, |a| a.lock()).await
}

#[tauri::command]
async fn lock_state(app: State<'_, App>) -> AppResult<lockdown_app::LockState> {
    blocking(&app, |a| a.lock_state()).await
}

#[tauri::command]
async fn touch(app: State<'_, App>) -> AppResult<()> {
    blocking(&app, |a| a.touch()).await
}

#[tauri::command]
async fn set_hidden(app: State<'_, App>, hidden: bool) -> AppResult<lockdown_app::LockState> {
    blocking(&app, move |a| a.set_hidden(hidden)).await
}

/// The timers as the settings screen edits them; `null` means never.
#[derive(Deserialize)]
pub struct PolicyInput {
    idle_secs: Option<u64>,
    hidden_secs: Option<u64>,
    sleep_gap_secs: Option<u64>,
}

#[tauri::command]
async fn set_policy(
    app: State<'_, App>,
    policy: PolicyInput,
) -> AppResult<lockdown_app::LockState> {
    let policy = LockPolicy {
        idle: policy.idle_secs.map(Duration::from_secs),
        hidden: policy.hidden_secs.map(Duration::from_secs),
        sleep_gap: policy.sleep_gap_secs.map(Duration::from_secs),
    };
    blocking(&app, move |a| a.set_policy(policy)).await
}

#[tauri::command]
async fn list(app: State<'_, App>) -> AppResult<Vec<lockdown_app::ItemSummary>> {
    blocking(&app, |a| a.list()).await
}

/// Masked metadata only: the webview never gets a hidden value from here.
#[tauri::command]
async fn show(app: State<'_, App>, id: String) -> AppResult<lockdown_app::ItemDetail> {
    blocking(&app, move |a| a.show(&id, false)).await
}

/// One hidden field, as raw bytes (an `ArrayBuffer` in the webview, never
/// a JSON string). The webview wipes its copy when the field masks again.
#[tauri::command]
async fn reveal(
    app: State<'_, App>,
    id: String,
    field_id: String,
    gate: Option<GateInput>,
) -> AppResult<Response> {
    let gate = gate.unwrap_or_default();
    let revealed = blocking(&app, move |a| a.reveal(&id, &field_id, gate)).await?;
    Ok(Response::new(revealed.into_bytes().to_vec()))
}

/// A copy the shell made: the seconds until its clear, for the control's
/// countdown, and its generation, the webview's name for this copy when it
/// asks `clipboard_holds` (unicron's SecretField hands it back as the
/// opaque `hash` from `copyRef`). Nothing in it is derived from the value.
#[derive(Serialize)]
pub struct Copied {
    pub(crate) clears_in_secs: u64,
    copy: u64,
}

/// Copies one hidden field to the clipboard from the Rust side; the value
/// never reaches the webview. Cleared after `clear_after_secs` (default
/// 30, range 10–90) if the clipboard still holds it. A crown jewel's copy
/// goes through the `Use` gate first (D101).
#[tauri::command]
async fn copy_secret(
    app: State<'_, App>,
    guard: State<'_, ClipboardGuard>,
    handle: AppHandle,
    id: String,
    field_id: String,
    clear_after_secs: Option<u64>,
    gate: Option<GateInput>,
) -> AppResult<Copied> {
    let gate = gate.unwrap_or_default();
    let revealed = blocking(&app, move |a| a.reveal_to_use(&id, &field_id, gate)).await?;
    copy_with_timer(&guard, &handle, revealed, clear_after_secs)
}

/// Copies the code valid now for one code field (`which` = `next` copies
/// the one after it, as the display offers in a code's last seconds), on
/// the same clipboard path and timer as `copy_secret`; the set-up never
/// leaves the core. A code inside a crown jewel goes through the `Use`
/// gate first (D101).
// Three of the eight are Tauri's injected handles; the five the webview sends
// mirror `copy_secret` plus `which` and `gate`.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
async fn copy_code(
    app: State<'_, App>,
    guard: State<'_, ClipboardGuard>,
    handle: AppHandle,
    item_id: String,
    field_id: String,
    clear_after_secs: Option<u64>,
    which: Option<String>,
    gate: Option<GateInput>,
) -> AppResult<Copied> {
    let next = which.as_deref() == Some("next");
    let gate = gate.unwrap_or_default();
    let revealed = blocking(&app, move |a| a.code_now(&item_id, &field_id, next, gate)).await?;
    copy_with_timer(&guard, &handle, revealed, clear_after_secs)
}

/// The clipboard rule (clipboard.rs): write, remember a hash and a
/// generation, clear later only if both still match.
pub(crate) fn copy_with_timer(
    guard: &ClipboardGuard,
    handle: &AppHandle,
    revealed: lockdown_app::Revealed,
    clear_after_secs: Option<u64>,
) -> AppResult<Copied> {
    let text = std::str::from_utf8(revealed.expose())
        .map(|s| zeroize::Zeroizing::new(s.to_string()))
        .map_err(|_| failed("this field isn't text"))?;
    // Written with the marks that keep it out of clipboard history and
    // cloud clipboard (hygiene.rs); read back and cleared as before.
    crate::hygiene::write_secret(text.as_str()).map_err(failed)?;
    let generation = guard.note_written(text.as_bytes());
    drop(text);
    drop(revealed);
    let after = clipboard::clear_after(clear_after_secs);
    let handle2 = handle.clone();
    tauri::async_runtime::spawn(async move {
        tokio_sleep(after).await;
        let Some(guard) = handle2.try_state::<ClipboardGuard>() else {
            return;
        };
        let current = handle2.clipboard().read_text().ok();
        if guard.should_clear(generation, current.as_deref().map(str::as_bytes)) {
            let _ = handle2.clipboard().clear();
            guard.forget();
        }
    });
    Ok(Copied {
        clears_in_secs: after.as_secs(),
        copy: generation,
    })
}

/// Whether the clipboard still holds what Lockdown last copied, for the
/// copy control's own countdown (unicron's SecretField asks before it
/// says "Cleared"). `copy` is the generation `copy_secret` returned for
/// the copy the control made; it is compared with the shell's own record
/// only, never with the clipboard (clipboard.rs), so the answer is only
/// ever about the shell's own copy.
#[tauri::command]
async fn clipboard_holds(
    guard: State<'_, ClipboardGuard>,
    handle: AppHandle,
    copy: Option<u64>,
) -> AppResult<bool> {
    let current = handle.clipboard().read_text().ok();
    Ok(guard.holds(current.as_deref().map(str::as_bytes), copy))
}

/// Clears the clipboard now, for the copy numbered `copy` (the `copy` of
/// the `Copied` that `copy_secret` or `copy_code` gave the control): only
/// while that copy is still the shell's last write and still on the
/// clipboard (`ClipboardGuard::may_clear`). A component's countdown calls
/// this at expiry; the shell's own timer runs regardless. Answers whether
/// it cleared, so the control says "Cleared" only when it did.
#[tauri::command]
async fn clipboard_clear(
    guard: State<'_, ClipboardGuard>,
    handle: AppHandle,
    copy: u64,
) -> AppResult<bool> {
    let current = handle.clipboard().read_text().ok();
    if !guard.may_clear(copy, current.as_deref().map(str::as_bytes)) {
        // Another copy since, or the person copied something else: left alone,
        // and the component says nothing (it says "Cleared" only on `true`).
        return Ok(false);
    }
    handle
        .clipboard()
        .clear()
        .map_err(|e| failed(format!("couldn't clear the clipboard: {e}")))?;
    guard.forget();
    Ok(true)
}

/// Sleeps on the async runtime without pulling tokio into this crate's
/// dependencies by name.
async fn tokio_sleep(d: Duration) {
    let (tx, rx) = tauri::async_runtime::channel::<()>(1);
    std::thread::spawn(move || {
        std::thread::sleep(d);
        let _ = tx.blocking_send(());
    });
    let mut rx = rx;
    let _ = rx.recv().await;
}

#[tauri::command]
async fn add_login(
    app: State<'_, App>,
    site: String,
    username: String,
    password: Vec<u8>,
    title: Option<String>,
) -> AppResult<String> {
    blocking(&app, move |a| {
        a.add_login(&site, &username, password, title.as_deref())
    })
    .await
}

/// A crown jewel's edit goes through the `Use` gate (D110), so this takes
/// a `gate` like `edit_item`.
#[tauri::command]
async fn edit_login(
    app: State<'_, App>,
    id: String,
    title: Option<String>,
    username: Option<String>,
    password: Option<Vec<u8>>,
    gate: Option<GateInput>,
) -> AppResult<u64> {
    let gate = gate.unwrap_or_default();
    blocking(&app, move |a| {
        a.edit_login(&id, title.as_deref(), username.as_deref(), password, gate)
    })
    .await
}

/// Every kind's template, for the "New item" list, the editor and the
/// detail; and the kinds a field added by hand may take. Static data.
#[derive(Serialize)]
pub struct Templates {
    kinds: Vec<lockdown_app::TemplateView>,
    custom_kinds: Vec<lockdown_app::CustomKindView>,
}

#[tauri::command]
async fn templates(app: State<'_, App>) -> AppResult<Templates> {
    Ok(Templates {
        kinds: app.templates(),
        custom_kinds: app.custom_kinds(),
    })
}

/// How hard the password the person is typing in the editor would be to
/// guess: zxcvbn's 0–4 score, `null` when empty (D116). `candidate` is the
/// bytes of what was just typed, wiped here after the estimate; `context`
/// is the same form's plain words (title, username, website), which make a
/// password weaker when it contains them. Never called with a stored
/// secret: a reveal is never scored.
#[tauri::command]
async fn password_strength(
    app: State<'_, App>,
    candidate: Vec<u8>,
    context: Vec<String>,
) -> AppResult<Option<u8>> {
    let candidate = zeroize::Zeroizing::new(candidate);
    blocking(&app, move |a| {
        let words: Vec<&str> = context.iter().map(String::as_str).collect();
        a.password_strength(&candidate, &words)
    })
    .await
}

/// Makes an item of any kind a person may make (D110). Secrets arrive as
/// byte arrays inside `fields` (items.rs) and are wiped after the call.
/// `vault` names the vault to make it in; left out, the first one.
#[tauri::command]
async fn add_item(
    app: State<'_, App>,
    kind: String,
    title: Option<String>,
    crown_jewel: Option<bool>,
    fields: Vec<FieldChangeInput>,
    vault: Option<String>,
) -> AppResult<String> {
    let changes = into_changes(fields)?;
    blocking(&app, move |a| match vault {
        Some(v) => a.add_item_in(
            &v,
            &kind,
            title.as_deref(),
            crown_jewel.unwrap_or(false),
            changes,
        ),
        None => a.add_item(
            &kind,
            title.as_deref(),
            crown_jewel.unwrap_or(false),
            changes,
        ),
    })
    .await
}

/// Saves a new version from an edit that names every field of the item:
/// `keep` for a secret the person did not retype, so it never crosses
/// back. A crown jewel's edit goes through the `Use` gate first.
#[tauri::command]
async fn edit_item(
    app: State<'_, App>,
    id: String,
    title: Option<String>,
    changes: Vec<FieldChangeInput>,
    gate: Option<GateInput>,
) -> AppResult<u64> {
    let changes = into_changes(changes)?;
    let gate = gate.unwrap_or_default();
    blocking(&app, move |a| {
        a.edit_item(&id, title.as_deref(), changes, gate)
    })
    .await
}

#[tauri::command]
async fn trash(app: State<'_, App>, id: String) -> AppResult<()> {
    blocking(&app, move |a| a.trash(&id)).await
}

/// Brings a trashed item back (the Deleted view's Restore).
#[tauri::command]
async fn restore(app: State<'_, App>, id: String) -> AppResult<()> {
    blocking(&app, move |a| a.restore(&id)).await
}

#[tauri::command]
async fn status(app: State<'_, App>) -> AppResult<lockdown_app::Status> {
    blocking(&app, |a| a.status()).await
}

/// What registering returns to the webview: the notes, and the kit page
/// as bytes (shown once in a secret field, then wiped).
#[tauri::command]
async fn account_register(
    app: State<'_, App>,
    server: String,
    login: String,
    password: String,
    secret_key: Option<String>,
) -> AppResult<Response> {
    let password = zeroize::Zeroizing::new(password);
    let secret_key = secret_key.map(zeroize::Zeroizing::new);
    let registered = blocking(&app, move |a| {
        a.account_register(
            &server,
            &login,
            &password,
            secret_key.as_deref().map(|s| s.as_str()),
        )
    })
    .await?;
    // Lines first as JSON, then a NUL, then the kit page's bytes.
    let mut body = serde_json::to_vec(&registered.lines).map_err(|e| failed(e.to_string()))?;
    body.push(0);
    if let Some(kit) = registered.kit {
        body.extend_from_slice(kit.expose());
    }
    Ok(Response::new(body))
}

/// The account dialog's sign-in on a computer that holds the identity: a
/// fresh session. Its shape stays (D62); on a computer that hasn't joined,
/// the core answers `not_set_up` and writes nothing, and screen J joins
/// through `account_login_sealed` (docs/plan/56-no-plain-joins.md).
#[tauri::command]
async fn account_login(
    app: State<'_, App>,
    server: String,
    login: String,
    password: String,
    secret_key: Option<String>,
) -> AppResult<Vec<String>> {
    let password = zeroize::Zeroizing::new(password);
    let secret_key = secret_key.map(zeroize::Zeroizing::new);
    blocking(&app, move |a| {
        a.account_login(
            &server,
            &login,
            &password,
            secret_key.as_deref().map(|s| s.as_str()),
        )
    })
    .await
}

/// Kept for its shape (D62). It never joins: on a computer that hasn't
/// joined, the core answers `not_set_up` and writes nothing, and screen J
/// recovers through `recover_sealed` (docs/plan/56-no-plain-joins.md).
#[tauri::command]
async fn recover(
    app: State<'_, App>,
    server: String,
    login: String,
    password: String,
    secret_key: String,
    recovery_code: String,
) -> AppResult<Vec<String>> {
    let password = zeroize::Zeroizing::new(password);
    let secret_key = zeroize::Zeroizing::new(secret_key);
    let recovery_code = zeroize::Zeroizing::new(recovery_code);
    blocking(&app, move |a| {
        a.recover(&server, &login, &password, &secret_key, &recovery_code)
    })
    .await
}

#[tauri::command]
async fn sync(app: State<'_, App>) -> AppResult<lockdown_app::SyncOutcome> {
    blocking(&app, |a| a.sync()).await
}

/// The kit page as bytes after a NUL-terminated JSON list of notes.
#[tauri::command]
async fn kit_create(
    app: State<'_, App>,
    replace: bool,
    password: Option<String>,
) -> AppResult<Response> {
    let password = password.map(zeroize::Zeroizing::new);
    let made = blocking(&app, move |a| {
        a.kit_create(replace, password.as_deref().map(|p| p.as_str()))
    })
    .await?;
    let mut body = serde_json::to_vec(&made.notes).map_err(|e| failed(e.to_string()))?;
    body.push(0);
    body.extend_from_slice(made.kit.expose());
    Ok(Response::new(body))
}

#[tauri::command]
async fn kit_verify(
    app: State<'_, App>,
    secret_key: String,
    recovery_code: String,
    password: Option<String>,
    drill: bool,
) -> AppResult<Vec<String>> {
    let secret_key = zeroize::Zeroizing::new(secret_key);
    let recovery_code = zeroize::Zeroizing::new(recovery_code);
    let password = password.map(zeroize::Zeroizing::new);
    blocking(&app, move |a| {
        a.kit_verify(
            &secret_key,
            &recovery_code,
            password.as_deref().map(|p| p.as_str()),
            drill,
        )
    })
    .await
}

#[tauri::command]
async fn device_list(app: State<'_, App>) -> AppResult<Vec<lockdown_app::DeviceInfo>> {
    blocking(&app, |a| a.device_list()).await
}

#[tauri::command]
async fn device_revoke(
    app: State<'_, App>,
    id: String,
    gate: Option<GateInput>,
) -> AppResult<Vec<String>> {
    let gate = gate.unwrap_or_default();
    blocking(&app, move |a| a.device_revoke(&id, gate)).await
}

// --- settings, approvals, codes, personas, audit, import and export ------------

#[tauri::command]
async fn get_settings(app: State<'_, App>) -> AppResult<Settings> {
    blocking(&app, |a| a.settings()).await
}

#[tauri::command]
async fn set_settings(app: State<'_, App>, settings: Settings) -> AppResult<Settings> {
    blocking(&app, move |a| a.set_settings(settings)).await
}

/// Which check a kind would go to right now, so the UI asks the right way.
#[derive(Serialize)]
pub struct ApprovalRoute {
    /// `platform`, `password` or `window`.
    route: &'static str,
    /// `Touch ID`, `Windows Hello`, `password` or `window`.
    method: String,
}

#[tauri::command]
async fn approval_route(app: State<'_, App>, kind: ApprovalKind) -> AppResult<ApprovalRoute> {
    let (route, method) = blocking(&app, move |a| a.approval_route(kind)).await?;
    Ok(ApprovalRoute {
        route: route.as_str(),
        method,
    })
}

#[tauri::command]
async fn codes(app: State<'_, App>) -> AppResult<Vec<lockdown_app::CodeView>> {
    blocking(&app, |a| a.codes()).await
}

/// "Next code" on a counter-based (HOTP) code: the core moves the counter
/// on in a new item version and answers with the new code and counter
/// (codes.rs). A crown jewel's step goes through the `Use` gate first.
#[tauri::command]
async fn advance_code(
    app: State<'_, App>,
    item_id: String,
    field_id: String,
    gate: Option<GateInput>,
) -> AppResult<lockdown_app::CodeAdvanced> {
    blocking(&app, move |a| {
        crate::codes::advance_code(&a, &item_id, &field_id, gate)
    })
    .await
}

#[tauri::command]
async fn add_code(
    app: State<'_, App>,
    uri: String,
    title: Option<String>,
    into: Option<String>,
) -> AppResult<String> {
    let uri = zeroize::Zeroizing::new(uri);
    blocking(&app, move |a| {
        a.add_code(&uri, title.as_deref(), into.as_deref())
    })
    .await
}

#[tauri::command]
async fn personas(app: State<'_, App>) -> AppResult<Vec<lockdown_app::PersonaInfo>> {
    blocking(&app, |a| a.personas()).await
}

#[tauri::command]
async fn audit(app: State<'_, App>) -> AppResult<Vec<String>> {
    blocking(&app, |a| a.audit()).await
}

/// The file's bytes arrive from the webview's own file picker (the File
/// API, no `fs` capability); the parser treats them as hostile.
#[tauri::command]
async fn import_items(
    app: State<'_, App>,
    bytes: Vec<u8>,
    format: String,
) -> AppResult<lockdown_app::ImportReport> {
    blocking(&app, move |a| a.import_items(bytes, &format)).await
}

/// Opens an item's site in the default browser. Only http and https: the
/// webview never gets to launch anything else.
#[tauri::command]
async fn open_site(handle: AppHandle, url: String) -> AppResult<()> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err(failed("only http and https links open from here"));
    }
    handle
        .opener()
        .open_url(url, None::<&str>)
        .map_err(|e| failed(format!("couldn't open the browser: {e}")))
}

/// Opens this computer's date and time settings, for the code display's
/// "Fix clock": macOS and Windows have a URL for the pane; elsewhere this
/// answers `false` and the UI says where to look instead.
#[tauri::command]
async fn open_clock_settings(handle: AppHandle) -> AppResult<bool> {
    let url = if cfg!(target_os = "macos") {
        Some("x-apple.systempreferences:com.apple.preference.datetime")
    } else if cfg!(windows) {
        Some("ms-settings:dateandtime")
    } else {
        None
    };
    let Some(url) = url else {
        return Ok(false);
    };
    handle
        .opener()
        .open_url(url, None::<&str>)
        .map_err(|e| failed(format!("couldn't open the clock settings: {e}")))?;
    Ok(true)
}

// --- the security center (docs/plan/13-security-center.md) -----------------

/// The report from what this device knows now; no network.
#[tauri::command]
async fn security_report(app: State<'_, App>) -> AppResult<lockdown_app::SecurityReport> {
    blocking(&app, |a| a.security_report()).await
}

/// Checks again: the breach range check (five hex characters per password
/// leave the device) and the account's alerts, then the report.
#[tauri::command]
async fn security_check(app: State<'_, App>) -> AppResult<lockdown_app::SecurityReport> {
    blocking(&app, |a| a.security_check()).await
}

/// Dismisses (`until` empty) or snoozes a finding: a setting on the item.
#[tauri::command]
async fn security_dismiss(
    app: State<'_, App>,
    item_id: String,
    key: String,
    until: Option<i64>,
) -> AppResult<lockdown_app::SecurityReport> {
    blocking(&app, move |a| a.security_dismiss(&item_id, &key, until)).await
}

/// Brings a dismissed or snoozed finding back.
#[tauri::command]
async fn security_restore(
    app: State<'_, App>,
    item_id: String,
    key: String,
) -> AppResult<lockdown_app::SecurityReport> {
    blocking(&app, move |a| a.security_restore(&item_id, &key)).await
}

/// Dismisses an account alert for every device of the account.
#[tauri::command]
async fn security_dismiss_alert(
    app: State<'_, App>,
    seq: u64,
) -> AppResult<lockdown_app::SecurityReport> {
    blocking(&app, move |a| a.security_dismiss_alert(seq)).await
}

/// Opens the item's change-password page in the default browser and says
/// which page it was.
#[tauri::command]
async fn security_change_password(
    app: State<'_, App>,
    handle: AppHandle,
    item_id: String,
) -> AppResult<lockdown_app::security::ChangeLink> {
    blocking(&app, move |a| {
        crate::security::change_password(&a, &item_id, |url| {
            handle
                .opener()
                .open_url(url, None::<&str>)
                .map_err(|e| format!("couldn't open the browser: {e}"))
        })
    })
    .await
}

/// What to do about each kind of finding.
#[tauri::command]
async fn security_playbooks(
    app: State<'_, App>,
) -> AppResult<Vec<lockdown_app::security::Playbook>> {
    Ok(app.security_playbooks())
}

/// Every command the webview may call.
pub fn handler() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        probe,
        open_vault,
        unlock,
        lock,
        lock_state,
        touch,
        set_hidden,
        set_policy,
        list,
        show,
        reveal,
        copy_secret,
        copy_code,
        clipboard_holds,
        clipboard_clear,
        add_login,
        edit_login,
        templates,
        password_strength,
        add_item,
        edit_item,
        trash,
        restore,
        status,
        account_register,
        account_login,
        recover,
        sync,
        kit_create,
        kit_verify,
        device_list,
        device_revoke,
        open_site,
        open_clock_settings,
        get_settings,
        set_settings,
        approval_route,
        codes,
        advance_code,
        add_code,
        personas,
        audit,
        import_items,
        crate::transfer::commands::import_formats,
        crate::transfer::commands::import_choose,
        crate::transfer::commands::import_preview,
        crate::transfer::commands::import_into,
        crate::transfer::commands::import_commit,
        crate::transfer::commands::import_delete_file,
        crate::transfer::commands::import_cancel,
        crate::transfer::commands::export_preview,
        crate::transfer::commands::export_choose,
        crate::transfer::commands::export_save,
        crate::transfer::commands::export_show,
        crate::transfer::commands::set_export_opt_in,
        crate::transfer::commands::backup_status,
        crate::transfer::commands::backup_pick_folder,
        crate::transfer::commands::backup_setup,
        crate::transfer::commands::backup_now,
        crate::transfer::commands::backup_off,
        crate::transfer::commands::backup_restore_preview,
        crate::browser_commands::browser_status,
        crate::browser_commands::browser_pending,
        crate::browser_commands::browser_answer,
        crate::browser_commands::browser_paired,
        crate::browser_commands::browser_unpair,
        crate::browser_commands::browser_install,
        crate::organization::commands::vaults,
        crate::organization::commands::create_vault,
        crate::organization::commands::rename_vault,
        crate::organization::commands::set_trash_days,
        crate::organization::commands::add_folder,
        crate::organization::commands::change_folder,
        crate::organization::commands::remove_folder,
        crate::organization::commands::organize,
        crate::organization::commands::rename_tag,
        crate::organization::commands::archive,
        crate::organization::commands::unarchive,
        crate::organization::commands::move_item,
        crate::organization::commands::set_crown_jewel,
        crate::organization::commands::purge,
        crate::organization::commands::resolve_conflict,
        crate::organization::commands::duplicates,
        crate::organization::commands::merge_duplicates,
        crate::organization::commands::history,
        crate::organization::commands::show_version,
        crate::organization::commands::restore_version,
        crate::organization::commands::attach,
        crate::organization::commands::attachment,
        crate::organization::commands::detach,
        crate::organization::commands::note_use,
        crate::organization::commands::expiry_reminders,
        security_report,
        security_check,
        security_dismiss,
        security_restore,
        security_dismiss_alert,
        security_change_password,
        security_playbooks,
        crate::sharing::commands::sharing_overview,
        crate::sharing::commands::contact_lookup,
        crate::sharing::commands::contact_verify,
        crate::sharing::commands::contact_forget,
        crate::sharing::commands::vault_sharing,
        crate::sharing::commands::vault_share,
        crate::sharing::commands::vault_member_right,
        crate::sharing::commands::vault_member_remove,
        crate::sharing::commands::household_create,
        crate::sharing::commands::household_add,
        crate::sharing::commands::item_share,
        crate::sharing::commands::item_unshare,
        crate::sharing::commands::send_item,
        crate::sharing::commands::send_text,
        crate::sharing::commands::sends,
        crate::sharing::commands::send_delete,
        crate::sharing::commands::send_open,
        crate::sharing::commands::opened_value,
        crate::sharing::commands::opened_file,
        crate::sharing::commands::opened_save,
        crate::sharing::commands::request_create,
        crate::sharing::commands::requests,
        crate::sharing::commands::request_open,
        crate::sharing::commands::request_delete,
        crate::sharing::commands::request_label,
        crate::sharing::commands::request_answer,
        crate::sharing::commands::emergency_add,
        crate::sharing::commands::emergency_list,
        crate::sharing::commands::emergency_step,
        crate::sharing::commands::emergency_open,
        crate::sharing::commands::opened_copy,
        crate::sharing::commands::link_copy,
        crate::passkey_commands::passkeys,
        crate::passkey_commands::passkey_delete,
        crate::passkey_commands::passkey_restore,
        crate::passkey_commands::browser_passkey_pending,
        crate::passkey_commands::browser_passkey_answer,
        crate::live::commands::session_list,
        crate::live::commands::session_end,
        crate::live::commands::session_end_others,
        crate::depth::commands::user_templates,
        crate::depth::commands::save_user_template,
        crate::depth::commands::delete_user_template,
        crate::depth::commands::link_targets,
        crate::depth::commands::generator_preview,
        crate::depth::commands::make_secret,
        crate::depth::commands::made_secret,
        crate::depth::commands::copy_made,
        crate::depth::commands::drop_made,
        crate::depth::commands::site_rule,
        crate::depth::commands::wifi_qr,
        crate::depth::commands::log_away,
        crate::depth::commands::clear_away,
        crate::depth::commands::away_reminders,
        crate::depth::commands::storage_usage,
        crate::depth::commands::attach_choose,
        crate::depth::commands::attach_chosen,
        crate::depth::commands::attachment_save_choose,
        crate::depth::commands::attachment_save,
        crate::security_depth::commands::exposure,
        crate::security_depth::commands::exposures,
        crate::security_depth::commands::set_exposure,
        crate::security_depth::commands::legacy_opt_in,
        crate::security_depth::commands::set_legacy_opt_in,
        crate::security_depth::commands::reminders,
        crate::security_depth::commands::password_check,
        crate::security_depth::commands::password_snooze,
        crate::security_depth::commands::set_password_reminder_days,
        crate::security_depth::commands::drill_snooze,
        crate::security_depth::commands::kit_test_skip,
        crate::security_depth::commands::drill_checks,
        crate::security_depth::commands::strengthen_account,
        crate::security_depth::commands::phrase_invite,
        crate::security_depth::commands::phrase_incoming,
        crate::security_depth::commands::phrase_answer,
        crate::security_depth::commands::phrase_poll,
        crate::security_depth::commands::phrase_checks,
        crate::security_depth::commands::phrase_cancel,
        crate::security_depth::commands::security_keys,
        crate::security_depth::commands::security_key_add,
        crate::security_depth::commands::security_key_remove,
        crate::security_depth::commands::second_factor_open,
        crate::security_depth::commands::second_factor_wait,
        crate::security_depth::commands::link_offer,
        crate::security_depth::commands::link_poll,
        crate::security_depth::commands::copy_link_code,
        crate::security_depth::commands::link_approve,
        crate::security_depth::commands::link_decline,
        crate::security_depth::commands::secret_key_status,
        crate::security_depth::commands::join_start,
        crate::security_depth::commands::join_poll,
        crate::security_depth::commands::join_finish,
        crate::security_depth::commands::join_cancel,
        crate::security_depth::commands::account_register_opted_out,
        crate::bridges::commands::clock_status,
        crate::bridges::commands::clock_check,
        crate::bridges::commands::federation_map,
        crate::bridges::commands::federation_accept,
        crate::bridges::commands::federation_dismiss,
        crate::bridges::commands::federation_set_account,
        crate::bridges::commands::site_fix,
        crate::bridges::commands::site_fix_set,
        crate::bridges::commands::alias_overview,
        crate::bridges::commands::alias_service_add,
        crate::bridges::commands::alias_generate,
        crate::bridges::commands::alias_monitoring,
        crate::bridges::commands::alias_monitoring_set,
        crate::bridges::commands::incidents,
        crate::bridges::commands::incident,
        crate::bridges::commands::incident_mark,
        crate::bridges::commands::incident_reset,
        crate::bridges::commands::setup_guide,
        crate::bridges::commands::guide_sources,
        crate::bridges::commands::emergency_sheet,
        crate::bridges::commands::export_save_age,
        crate::quick::commands::quick_search,
        crate::quick::commands::quick_code,
        crate::quick::commands::quick_fill,
        crate::quick::commands::quick_hide,
        crate::quick::commands::quick_open_main,
        crate::quick::commands::quick_hotkey_status,
        crate::quick::commands::quick_hotkey_set,
        crate::scan::commands::scan_frame,
        crate::scan::commands::scan_text,
        crate::scan::commands::activation_approve,
        crate::scan::commands::activation_cancel,
        crate::scan::commands::qr_contact_frame,
        crate::scan::commands::qr_kit_frame,
        crate::hygiene::commands::capture_protect,
        crate::hygiene::commands::memory_report,
        crate::server_checks::commands::server_restore_drill,
        crate::server_checks::commands::kt_mirrors,
        crate::server_checks::commands::kt_mirrors_set,
        crate::pq_status::commands::pq_status,
        crate::passkey_commands::passkey_upgrades,
        crate::passkey_commands::passkey_upgrade_seen,
        crate::paper::commands::print_page,
        crate::paper::commands::kit_save_pdf,
        crate::paper::commands::emergency_sheet_save_pdf,
        crate::first_run::commands::first_run_create,
        crate::first_run::commands::unlock_with_password,
        crate::first_run::commands::set_master_password,
        crate::first_run::commands::password_reset_with_kit,
        crate::first_run::commands::onboarding_stage,
        crate::first_run::commands::set_name,
        crate::first_run::commands::check_master_password,
        crate::first_run::commands::quick_unlock_status,
        crate::first_run::commands::discovery_candidates,
        crate::first_run::commands::discovery_check,
        crate::first_run::commands::discovery_domain,
        crate::first_run::commands::discovery_confirm,
        crate::first_run::commands::discovery_forget,
        crate::first_run::commands::move_to_server,
        crate::first_run::commands::account_login_sealed,
        crate::first_run::commands::recover_sealed,
        crate::first_run::commands::open_joined,
        crate::transfer::commands::backup_crown_jewels,
        crate::sharing::commands::sharing_let_back_in,
        crate::sharing::commands::sharing_accept_keys,
        crate::updater::shell::commands::update_status,
        crate::updater::shell::commands::update_check,
        crate::updater::shell::commands::update_restart,
        crate::updater::shell::commands::update_auto_set,
        crate::updater::shell::commands::app_reload,
    ]
}
