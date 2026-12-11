use super::*;
use serde_json::json;

fn store_at(path: PathBuf, id: &str, key: &[u8]) -> Store {
    let mut store = Store::new(
        path,
        Vault::new("vector-tests".into()),
        "https://vector.invalid",
    );
    store.active = Some(Active {
        id: id.into(),
        user_id: 7,
        expires_at: unix_time() + 60,
        key: Zeroizing::new(key.to_vec()),
    });
    store
}

#[test]
fn migration_runs_for_new_database_and_reopens() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("offline.sqlite");
    for _ in 0..2 {
        let db = open_db(&path)?;
        let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        assert_eq!(version, SCHEMA_VERSION);
        assert_eq!(
            db.query_row("SELECT count(*) FROM snapshots", [], |row| row
                .get::<_, i64>(0))?,
            0
        );
    }
    open_db(&path)?.pragma_update(None, "user_version", SCHEMA_VERSION + 1)?;
    assert!(matches!(open_db(&path), Err(Error::Schema)));
    Ok(())
}

#[test]
fn upgrades_existing_database_and_persists_ui_preferences() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("offline.sqlite");
    let db = Connection::open(&path)?;
    db.execute_batch(include_str!("../../migrations/001_offline.sql"))?;
    db.pragma_update(None, "user_version", 1)?;
    drop(db);

    let mut store = store_at(path.clone(), "account-a", &[42; 32]);
    store.set_preference("vector_theme", "dark")?;
    assert!(store.set_preference("vector_token", "forbidden").is_err());
    drop(store);
    let mut reopened = store_at(path, "account-a", &[42; 32]);
    assert_eq!(
        reopened
            .preferences()?
            .get("vector_theme")
            .map(String::as_str),
        Some("dark")
    );
    Ok(())
}

#[test]
fn reopens_encrypted_data_and_checks_session_lease() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("offline.sqlite");
    let key = [42; 32];
    let private = json!([{"title": "Project snapshot plaintext"}]);
    let mut store = store_at(path.clone(), "account-a", &key);
    store.write("account-a", "/api/projects", private.clone())?;
    store.write("account-a", ROUTE, json!("/projects/19/todo/21?card=22"))?;
    assert!(store.read("account-b", "/api/projects")?.is_none());
    drop(store);

    assert!(!String::from_utf8_lossy(&fs::read(&path)?).contains("Project snapshot plaintext"));
    let mut restored = store_at(path.clone(), "account-a", &key);
    assert_eq!(
        restored.read("account-a", "/api/projects")?.unwrap().data,
        private
    );
    assert_eq!(
        restored.read("account-a", ROUTE)?.unwrap().data,
        "/projects/19/todo/21?card=22"
    );
    restored.active.as_mut().unwrap().expires_at = unix_time();
    assert!(restored.read("account-a", "/api/projects")?.is_none());
    drop(restored);

    let mut other = store_at(path, "account-b", &[24; 32]);
    assert!(other.read("account-b", "/api/projects")?.is_none());
    Ok(())
}

#[test]
fn sqlite_corruption_creates_a_fresh_store() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("offline.sqlite");
    fs::write(&path, "invalid SQLite bytes".repeat(12))?;
    let mut store = store_at(path, "account-a", &[42; 32]);
    assert!(store.read("account-a", ROUTE)?.is_none());
    assert_eq!(fs::read_dir(dir.path())?.count(), 2);
    Ok(())
}

#[test]
fn cache_drops_revoked_rows_and_filters_sensitive_paths() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let mut store = store_at(dir.path().join("offline.sqlite"), "account-a", &[42; 32]);
    assert!(allowed_path("/api/notifications?folder=hidden"));
    assert!(!allowed_path("/api/auth/login"));
    assert!(!allowed_path("/api/storage/files/42/download"));
    assert!(!allowed_path("/api/extensions/versions/42/preview-token"));
    assert!(!allowed_path("/api/moderation/staff"));
    store.write("account-a", "/api/projects/42", json!({ "id": 42 }))?;
    store.write("account-a", ROUTE, json!("/projects/42"))?;
    store.purge_snapshots("account-a")?;
    assert!(store.read("account-a", "/api/projects/42")?.is_none());
    assert!(store.read("account-a", ROUTE)?.is_some());
    Ok(())
}

#[test]
fn offline_expiry_is_bound_to_the_confirmed_account() {
    let expiry = unix_time() + 120;
    let make_token = |id, exp| {
        let payload = URL_SAFE_NO_PAD.encode(json!({ "id": id, "exp": exp }).to_string());
        format!("header.{payload}.signature")
    };
    assert_eq!(token_expiry(&make_token(7, expiry), 7).unwrap(), expiry);
    assert!(token_expiry(&make_token(8, expiry), 7).is_err());
    assert!(token_expiry(&make_token(7, unix_time() - 1), 7).is_err());
    assert!(token_expiry(&make_token(7, expiry + 86400), 7).is_err());
}

#[test]
fn ciphertext_is_authenticated_for_its_record() -> Result<()> {
    let key = [42; 32];
    let mut sealed = encrypt(&key, "/api/projects", &json!([42]))?;
    assert!(decrypt::<Value>(&key, "/api/friends", &sealed).is_err());
    sealed[12] ^= 1;
    assert!(decrypt::<Value>(&key, "/api/projects", &sealed).is_err());
    Ok(())
}

fn token_for(id: u64, expires_at: u64) -> String {
    let claims = URL_SAFE_NO_PAD.encode(json!({ "id": id, "exp": expires_at }).to_string());
    format!("header.{claims}.signature")
}

fn user() -> Value {
    json!({ "id": 7, "username": "First", "email": "first@example.test" })
}

#[test]
fn persists_offline_session_and_clears_previous_account_on_sign_in() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let mut store = Store::new(
        dir.path().join("offline.sqlite"),
        Vault::from_mock(),
        "https://vector.invalid",
    );
    assert!(store.restore()?.is_none());
    let expiry = unix_time() + 6 * 60 * 60;
    let token = token_for(7, expiry);
    let started = store.start(token.clone(), user())?;
    assert_eq!(started.expires_at, expiry);
    let id = started.id.unwrap();
    assert!(store.write(&id, ROUTE, json!("/projects/42"))?);
    let mut updated_user = user();
    updated_user["username"] = json!("Renamed");
    assert!(store.write(&id, PROFILE, updated_user.clone())?);
    store.active = None;
    store.db = None;
    let restored = store.restore()?.unwrap();
    assert_eq!(restored.session.user, updated_user);
    assert_eq!(restored.session.token, token);
    assert_eq!(restored.route.as_deref(), Some("/projects/42"));
    assert!(restored.synced_at.is_some());

    let new_account = json!({ "id": 8, "username": "Second", "email": "second@example.test" });
    let next = store
        .start(token_for(8, expiry), new_account.clone())?
        .id
        .unwrap();
    assert_ne!(id, next);
    assert!(store.read(&id, PROFILE)?.is_none());
    assert!(store.read(&next, PROFILE)?.is_none());
    let restored = store.restore()?.unwrap();
    assert_eq!(restored.session.user, new_account);
    assert!(restored.synced_at.is_none());
    store.clear()?;
    assert!(store.vault.read()?.is_none());
    assert!(store.restore()?.is_none());
    Ok(())
}

#[test]
fn rejects_stale_credentials_and_clears_unreadable_sessions() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let mut store = Store::new(
        dir.path().join("offline.sqlite"),
        Vault::from_mock(),
        "https://vector.invalid",
    );
    let token = token_for(7, unix_time() + 300);
    store.origin = "";
    assert!(store.restore()?.is_none());
    assert!(matches!(
        store.start(token.clone(), user()),
        Err(Error::Invalid)
    ));
    store.origin = "https://vector.invalid";
    store.start(token.clone(), user())?;
    store.origin = "https://changed.invalid";
    assert!(store.restore()?.is_none());
    assert!(store.vault.read()?.is_none());

    store.start(token.clone(), user())?;
    store.vault.clear()?;
    assert!(store.restore()?.is_none());
    assert!(store.active.is_none());

    store.start(token, user())?;
    store
        .db()?
        .execute("UPDATE session SET data = x'0000'", [])?;
    assert!(matches!(store.restore(), Err(Error::Invalid)));
    assert!(store.vault.read()?.is_none());
    assert!(store.restore()?.is_none());
    Ok(())
}

#[test]
fn handles_os_keyring_failure_without_restoring_other_accounts() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let mut store = Store::new(
        dir.path().join("offline.sqlite"),
        Vault::from_mock(),
        "https://vector.invalid",
    );
    let expiry = unix_time() + 300;
    store.start(token_for(7, expiry), user())?;
    store.vault.fail_next_operation();
    assert!(matches!(store.restore(), Err(Error::Vault)));
    store.vault.fail_next_operation();
    assert!(store.start(token_for(7, expiry), user())?.id.is_none());
    assert!(store.active.is_none());
    store.vault.fail_next_operation();
    assert!(matches!(store.clear(), Err(Error::Vault)));
    assert!(store.restore()?.is_none());
    Ok(())
}

#[test]
fn limits_snapshots_and_preserves_profile_and_route_during_eviction() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let mut store = store_at(dir.path().join("offline.sqlite"), "account-a", &[42; 32]);
    let id = "account-a";
    assert!(matches!(
        store.write(id, ROUTE, json!("outside")),
        Err(Error::Invalid)
    ));
    assert!(matches!(
        store.write(id, PROFILE, json!({ "id": 8 })),
        Err(Error::Invalid)
    ));
    assert!(!store.write("account-b", "/api/projects", json!([]))?);
    assert!(!store.write(id, "/api/projects", json!("x".repeat(MAX_SNAPSHOT)))?);
    assert!(store.write(id, ROUTE, json!("/projects/42"))?);
    assert!(store.write(id, PROFILE, user())?);
    for item in 1..=128 {
        assert!(store.write(id, &format!("/api/projects/{item}"), json!({ "id": item }))?);
    }
    assert!(store.read(id, "/api/projects/1")?.is_none());
    assert!(store.read(id, "/api/projects/128")?.is_some());
    assert!(store.read(id, ROUTE)?.is_some());
    assert!(store.read(id, PROFILE)?.is_some());
    Ok(())
}

#[test]
fn rejects_invalid_token_format_and_missing_account_fields() {
    for malformed in [
        "x".repeat(4097),
        "header.only-two".into(),
        "header.*.signature".into(),
        format!("header.{}.signature", URL_SAFE_NO_PAD.encode("not json")),
        format!("header.{}.signature", URL_SAFE_NO_PAD.encode("{}")),
    ] {
        assert!(matches!(token_expiry(&malformed, 7), Err(Error::Invalid)));
    }
    let token = token_for(7, unix_time() + 300);
    assert!(token_expiry(token.trim_end_matches("signature"), 7).is_err());
    assert!(
        user_id(&json!({"id": 0, "username": "First", "email": "first@example.test"})).is_none()
    );
    assert!(user_id(&json!({"id": 7, "username": "First"})).is_none());
}

#[test]
fn reports_a_store_with_an_incomplete_schema() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let mut store = Store::new(
        dir.path().join("offline.sqlite"),
        Vault::from_mock(),
        "https://vector.invalid",
    );
    let token = token_for(7, unix_time() + 300);
    let id = store.start(token, user())?.id.unwrap();
    store
        .db()?
        .execute_batch("DROP TABLE session; DROP TABLE snapshots; DROP TABLE preferences;")?;
    assert!(matches!(store.restore(), Err(Error::Sql(_))));
    assert!(matches!(store.read(&id, PROFILE), Err(Error::Sql(_))));
    assert!(matches!(store.purge_snapshots(&id), Err(Error::Sql(_))));
    assert!(matches!(
        store.set_preference("vector_theme", "dark"),
        Err(Error::Sql(_))
    ));
    Ok(())
}
