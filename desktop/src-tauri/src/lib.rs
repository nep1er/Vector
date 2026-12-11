mod store;
mod vault;

use std::{collections::BTreeMap, io::Write, sync::Mutex};

#[cfg(target_os = "android")]
use base64::{engine::general_purpose::STANDARD, Engine};
#[cfg(desktop)]
use percent_encoding::percent_decode_str;
use serde_json::Value;
#[cfg(desktop)]
use tauri::webview::NewWindowResponse;
use tauri::{
    ipc::{InvokeBody, Request},
    AppHandle, Manager, Runtime, Url, WebviewWindowBuilder,
};
use tauri_plugin_dialog::DialogExt;
#[cfg(target_os = "android")]
use tauri_plugin_fs::{FsExt, OpenOptions};
#[cfg(desktop)]
use tauri_plugin_opener::OpenerExt;
#[cfg(desktop)]
use tempfile::NamedTempFile;

use store::{Restored, Snapshot, Started, Store};

async fn with_store<R: Runtime, T: Send + 'static>(
    app: AppHandle<R>,
    operation: impl FnOnce(&mut Store) -> Result<T, store::Error> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Mutex<Store>>();
        let mut store = state.lock().map_err(|_| "Локальное хранилище недоступно")?;
        operation(&mut store).map_err(|error| error.to_string())
    })
    .await
    .map_err(|_| "Локальное хранилище недоступно".to_owned())?
}

#[tauri::command]
async fn restore_session<R: Runtime>(app: AppHandle<R>) -> Result<Option<Restored>, String> {
    with_store(app, Store::restore).await
}

#[tauri::command]
async fn store_session<R: Runtime>(
    app: AppHandle<R>,
    token: String,
    user: Value,
) -> Result<Started, String> {
    with_store(app, move |store| store.start(token, user)).await
}

#[tauri::command]
async fn clear_session<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    with_store(app, Store::clear).await
}

#[tauri::command]
async fn read_snapshot<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    path: String,
) -> Result<Option<Snapshot>, String> {
    with_store(app, move |store| store.read(&id, &path)).await
}

#[tauri::command]
async fn write_snapshot<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    path: String,
    data: Value,
) -> Result<bool, String> {
    with_store(app, move |store| store.write(&id, &path, data)).await
}

#[tauri::command]
async fn purge_snapshots<R: Runtime>(app: AppHandle<R>, id: String) -> Result<(), String> {
    with_store(app, move |store| store.purge_snapshots(&id)).await
}

#[tauri::command]
async fn read_preferences<R: Runtime>(
    app: AppHandle<R>,
) -> Result<BTreeMap<String, String>, String> {
    with_store(app, Store::preferences).await
}

#[tauri::command]
async fn write_preference<R: Runtime>(
    app: AppHandle<R>,
    name: String,
    value: String,
) -> Result<(), String> {
    with_store(app, move |store| store.set_preference(&name, &value)).await
}

#[tauri::command]
async fn save_download<R: Runtime>(app: AppHandle<R>, request: Request<'_>) -> Result<(), String> {
    #[cfg(desktop)]
    let (name, bytes) = download_payload(request.body(), request.headers())?;
    #[cfg(target_os = "android")]
    let (name, bytes) = download_payload(request.body())?;
    tauri::async_runtime::spawn_blocking(move || {
        let dialog = app.dialog().file().set_file_name(name);
        #[cfg(desktop)]
        let dialog = match app.get_webview_window("main") {
            Some(window) => dialog.set_parent(&window),
            None => dialog,
        };
        let Some(destination) = dialog.blocking_save_file() else {
            return Ok(());
        };
        #[cfg(desktop)]
        let result = write_download(destination, &bytes);
        #[cfg(target_os = "android")]
        let result = write_download(&app, destination, &bytes);
        result
    })
    .await
    .map_err(|_| "Не удалось сохранить файл".to_owned())?
    .map_err(str::to_owned)
}

const MAX_FILE_SIZE: usize = 25 * 1024 * 1024;

#[cfg(desktop)]
fn download_payload(
    body: &InvokeBody,
    headers: &tauri::http::HeaderMap,
) -> Result<(String, Vec<u8>), String> {
    let InvokeBody::Raw(bytes) = body else {
        return Err("Недопустимый формат файла".into());
    };
    if bytes.len() > MAX_FILE_SIZE {
        return Err("Файл превышает 25 МБ".into());
    }
    let name = headers
        .get("x-vector-file-name")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| percent_decode_str(value).decode_utf8().ok())
        .map(|value| safe_file_name(&value))
        .unwrap_or_else(|| "file".to_owned());
    Ok((name, bytes.clone()))
}

#[cfg(target_os = "android")]
fn download_payload(body: &InvokeBody) -> Result<(String, Vec<u8>), String> {
    // Android Tauri IPC transports JSON even when other platforms support raw bytes.
    let InvokeBody::Json(payload) = body else {
        return Err("Недопустимый формат файла".into());
    };
    let encoded = payload["encoded"]
        .as_str()
        .ok_or("Недопустимый формат файла")?;
    if encoded.len() > MAX_FILE_SIZE.div_ceil(3) * 4 {
        return Err("Файл превышает 25 МБ".into());
    }
    let bytes = STANDARD
        .decode(encoded)
        .map_err(|_| "Недопустимый формат файла")?;
    if bytes.len() > MAX_FILE_SIZE {
        return Err("Файл превышает 25 МБ".into());
    }
    Ok((
        safe_file_name(payload["name"].as_str().unwrap_or("file")),
        bytes,
    ))
}

#[cfg(desktop)]
fn write_download(
    destination: tauri_plugin_dialog::FilePath,
    bytes: &[u8],
) -> Result<(), &'static str> {
    let destination = destination
        .into_path()
        .map_err(|_| "Недопустимый путь к файлу")?;
    let parent = destination.parent().ok_or("Недопустимый путь к файлу")?;
    let mut file = NamedTempFile::new_in(parent).map_err(|_| "Не удалось создать файл")?;
    file.write_all(bytes)
        .map_err(|_| "Не удалось записать файл")?;
    file.as_file()
        .sync_all()
        .map_err(|_| "Не удалось записать файл")?;
    file.persist(destination)
        .map_err(|_| "Не удалось сохранить файл")?;
    Ok(())
}

#[cfg(target_os = "android")]
fn write_download<R: Runtime>(
    app: &AppHandle<R>,
    destination: tauri_plugin_dialog::FilePath,
    bytes: &[u8],
) -> Result<(), &'static str> {
    let mut options = OpenOptions::new();
    options.write(true).truncate(true);
    let mut file = app
        .fs()
        .open(destination, options)
        .map_err(|_| "Не удалось открыть выбранный файл")?;
    file.write_all(bytes)
        .map_err(|_| "Не удалось записать файл")
}

fn safe_file_name(name: &str) -> String {
    let name: String = name
        .chars()
        .map(|c| {
            if c.is_control() || r#"<>:"/\|?*"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .take(180)
        .collect();
    let name = name.trim_matches([' ', '.']);
    if name.is_empty() {
        "file".to_owned()
    } else {
        name.to_owned()
    }
}

#[cfg(desktop)]
fn external_url(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.has_host()
        && url.username().is_empty()
        && url.password().is_none()
}

fn local_page(url: &Url, origin: &Url) -> bool {
    url.scheme() == origin.scheme()
        && url.host() == origin.host()
        && url.port_or_known_default() == origin.port_or_known_default()
        && url.username().is_empty()
        && url.password().is_none()
        && matches!(url.path(), "/" | "/index.html")
        && url.query().is_none()
}

fn prepare_window<R: Runtime>(
    app: &mut tauri::App<R>,
    vault: vault::Vault,
    origin: &'static str,
    local: Url,
) -> tauri::Result<()> {
    let path = app.path().app_local_data_dir()?.join("offline.sqlite");
    app.manage(Mutex::new(Store::new(path, vault, origin)));
    let window = WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
        .on_navigation(move |url| local_page(url, &local));
    #[cfg(desktop)]
    let window = {
        let app_handle = app.handle().clone();
        window.on_new_window(move |url, _| {
            if external_url(&url) {
                let _ = app_handle.opener().open_url(url.as_str(), None::<&str>);
            }
            NewWindowResponse::Deny
        })
    };
    let window = window.build()?;
    window.show()?;
    Ok(())
}

#[cfg(desktop)]
fn focus_existing_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg(desktop)]
fn desktop_plugins<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            focus_existing_window(app)
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
}

fn configure_app<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(cfg!(target_os = "android"))
                .build(),
        )
        .setup(|app| {
            let origin = option_env!("VECTOR_DESKTOP_API_ORIGIN").unwrap_or("");
            #[cfg(desktop)]
            let vault = vault::Vault::new(app.config().identifier.clone());
            #[cfg(target_os = "android")]
            let vault = app.state::<vault::Vault>().inner().clone();
            let local = if tauri::is_dev() {
                app.config().build.dev_url.clone().expect("local Vite URL")
            } else if cfg!(any(windows, target_os = "android")) {
                Url::parse("http://tauri.localhost/")?
            } else {
                Url::parse("tauri://localhost/")?
            };
            prepare_window(app, vault, origin, local).map_err(Into::into)
        })
        .invoke_handler(tauri::generate_handler![
            restore_session,
            store_session,
            clear_session,
            read_snapshot,
            write_snapshot,
            purge_snapshots,
            read_preferences,
            write_preference,
            save_download
        ])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = desktop_plugins(builder);
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(vault::init())
        .plugin(tauri_plugin_fs::init());
    configure_app(builder)
        .run(tauri::generate_context!())
        .expect("failed to start Vector");
}

#[cfg(test)]
#[path = "../tests/unit/lib.rs"]
mod tests;
