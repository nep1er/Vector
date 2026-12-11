use super::*;
use serde_json::json;

#[test]
fn ipc_adapters_persist_session_snapshots_and_preferences() {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::new(
        dir.path().join("offline.sqlite"),
        vault::Vault::from_mock(),
        "https://vector.invalid",
    );
    let app = configure_app(tauri::test::mock_builder().manage(Mutex::new(store)))
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    let webview = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let call = |cmd: &str, body: Value| {
        tauri::test::get_ipc_response(
            &webview,
            tauri::webview::InvokeRequest {
                cmd: cmd.into(),
                callback: tauri::ipc::CallbackFn(0),
                error: tauri::ipc::CallbackFn(1),
                url: "http://tauri.localhost/".parse().unwrap(),
                body: InvokeBody::Json(body),
                headers: Default::default(),
                invoke_key: tauri::test::INVOKE_KEY.to_owned(),
            },
        )
        .map(|body| body.deserialize::<Value>().unwrap())
    };
    assert!(call("restore_session", json!({})).unwrap().is_null());
    let claims = json!({ "id": 7, "exp": std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() + 300 });
    let payload = base64::Engine::encode(
        &base64::engine::general_purpose::URL_SAFE_NO_PAD,
        claims.to_string(),
    );
    let user = json!({ "id": 7, "username": "Tester", "email": "tester@example.test" });
    call(
        "store_session",
        json!({ "token": format!("header.{payload}.signature"), "user": user }),
    )
    .unwrap();
    let restored = call("restore_session", json!({})).unwrap();
    assert_eq!(restored["session"]["user"], user);
    let id = restored["session"]["id"].as_str().unwrap();
    let path = "/api/projects";
    assert_eq!(
        call(
            "write_snapshot",
            json!({ "id": id, "path": path, "data": [7] })
        )
        .unwrap(),
        true
    );
    assert_eq!(
        call("read_snapshot", json!({ "id": id, "path": path })).unwrap()["data"],
        json!([7])
    );
    call("purge_snapshots", json!({ "id": id })).unwrap();
    assert!(call("read_snapshot", json!({ "id": id, "path": path }))
        .unwrap()
        .is_null());
    call(
        "write_preference",
        json!({ "name": "vector_theme", "value": "dark" }),
    )
    .unwrap();
    assert_eq!(
        call("read_preferences", json!({})).unwrap()["vector_theme"],
        "dark"
    );
    let error = call(
        "write_preference",
        json!({ "name": "token", "value": "private" }),
    )
    .unwrap_err();
    assert_eq!(error, "Локальные данные повреждены или недействительны");
    assert_eq!(
        call("save_download", json!({})).unwrap_err(),
        "Недопустимый формат файла"
    );
    call("clear_session", json!({})).unwrap();
    assert!(call("restore_session", json!({})).unwrap().is_null());
}

#[test]
fn creates_the_main_window_and_registers_its_offline_store() {
    let mut context = tauri::test::mock_context(tauri::test::noop_assets());
    context.config_mut().build.dev_url = Some(Url::parse("http://127.0.0.1:1420/").unwrap());
    context
        .config_mut()
        .app
        .windows
        .push(tauri::utils::config::WindowConfig {
            label: "main".into(),
            create: false,
            ..Default::default()
        });
    let _desktop = desktop_plugins(tauri::test::mock_builder());
    let app = configure_app(tauri::test::mock_builder())
        .build(context)
        .unwrap();
    focus_existing_window(app.handle());
    assert_eq!(
        app.run_return(|handle, event| {
            if matches!(event, tauri::RunEvent::Ready) {
                assert!(handle.try_state::<Mutex<Store>>().is_some());
                focus_existing_window(handle);
                handle.get_webview_window("main").unwrap().close().unwrap();
            }
        }),
        0,
    );
}

#[test]
fn desktop_download_uses_bytes_and_a_safe_decoded_name() {
    let body = InvokeBody::Raw(vec![0, 1, 255]);
    let mut headers = tauri::http::HeaderMap::new();
    assert_eq!(
        download_payload(&body, &headers).unwrap(),
        ("file".into(), vec![0, 1, 255])
    );
    headers.insert("x-vector-file-name", "docs%2F%C3%A9.txt".parse().unwrap());
    assert_eq!(download_payload(&body, &headers).unwrap().0, "docs_é.txt");
    headers.insert("x-vector-file-name", "%FF".parse().unwrap());
    assert_eq!(download_payload(&body, &headers).unwrap().0, "file");
    assert!(download_payload(&InvokeBody::Json(Value::Null), &headers).is_err());
    let oversized = InvokeBody::Raw(vec![0; MAX_FILE_SIZE + 1]);
    assert_eq!(
        download_payload(&oversized, &headers).unwrap_err(),
        "Файл превышает 25 МБ"
    );
}

#[test]
fn desktop_download_replaces_an_existing_file_and_fails_cleanly_on_bad_destination() {
    use tauri_plugin_dialog::FilePath;
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("download");
    std::fs::write(&file, b"old content").unwrap();
    write_download(FilePath::Path(file.clone()), b"new").unwrap();
    assert_eq!(std::fs::read(file).unwrap(), b"new");
    let missing_parent = dir.path().join("nonexistent").join("file");
    assert_eq!(
        write_download(FilePath::Path(missing_parent), b"new").unwrap_err(),
        "Не удалось создать файл",
    );
    assert_eq!(
        write_download(
            FilePath::Url("https://vector.invalid/file".parse().unwrap()),
            b"new"
        )
        .unwrap_err(),
        "Недопустимый путь к файлу",
    );
    assert_eq!(
        write_download(FilePath::Path(dir.path().to_owned()), b"new").unwrap_err(),
        "Не удалось сохранить файл",
    );
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn external_links_accept_only_web_urls_without_credentials() {
    for url in ["https://example.org/a", "http://example.org/"] {
        assert!(external_url(&Url::parse(url).unwrap()));
    }
    for url in [
        "file:///tmp/file",
        "mailto:a@example.org",
        "https://user@example.org",
        "about:blank",
    ] {
        assert!(!external_url(&Url::parse(url).unwrap()));
    }
}

#[test]
fn navigation_stays_on_the_embedded_entry_point() {
    let local = Url::parse("http://tauri.localhost/").unwrap();
    assert!(local_page(
        &Url::parse("http://tauri.localhost/#/profile").unwrap(),
        &local
    ));
    assert!(!local_page(
        &Url::parse("http://tauri.localhost:4000/").unwrap(),
        &local
    ));
    assert!(!local_page(
        &Url::parse("http://tauri.localhost/elsewhere").unwrap(),
        &local
    ));
    assert!(!local_page(
        &Url::parse("https://example.org/").unwrap(),
        &local
    ));
}

#[test]
fn suggested_download_name_cannot_include_a_path() {
    assert_eq!(safe_file_name("План 6.xlsx"), "План 6.xlsx");
    assert_eq!(safe_file_name("../план\\2026.pdf"), "_план_2026.pdf");
    assert_eq!(safe_file_name("... "), "file");
}
