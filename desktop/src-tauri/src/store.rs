use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::LazyLock,
    time::{SystemTime, UNIX_EPOCH},
};

use aes_gcm::{
    aead::{Aead, AeadCore, OsRng, Payload},
    Aes256Gcm, KeyInit, Nonce,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use regex::Regex;
use rusqlite::{params, Connection, ErrorCode, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use zeroize::Zeroizing;

const SCHEMA_VERSION: i64 = 2;
const MAX_SNAPSHOT: usize = 2 * 1024 * 1024;
const SESSION_RECORD: &str = "session-v1";
const ROUTE: &str = "@route";
const PROFILE: &str = "/api/auth/me";

static CACHE_PATH: LazyLock<Regex> = LazyLock::new(|| {
    let paths: Vec<String> = serde_json::from_str(include_str!("../../src/snapshot-paths.json"))
        .expect("static snapshot path list");
    Regex::new(&format!(r"^/api/({})$", paths.join("|"))).expect("static snapshot path expression")
});

#[derive(Debug, thiserror::Error)]
pub(crate) enum Error {
    #[error("Локальная база Vector недоступна")]
    Sql(#[from] rusqlite::Error),
    #[error("Не удалось открыть каталог данных Vector")]
    Io(#[from] std::io::Error),
    #[error("Системное хранилище учётных данных недоступно")]
    Vault(#[from] keyring::Error),
    #[error("Версия локальной базы новее версии приложения")]
    Schema,
    #[error("Локальные данные повреждены или недействительны")]
    Invalid,
}

type Result<T> = std::result::Result<T, Error>;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Session {
    pub id: String,
    pub token: String,
    pub user: Value,
    pub expires_at: u64,
    origin: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Restored {
    pub session: Session,
    pub route: Option<String>,
    pub synced_at: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Started {
    id: Option<String>,
    expires_at: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Snapshot {
    data: Value,
    synced_at: i64,
}

struct Active {
    id: String,
    user_id: u64,
    expires_at: u64,
    key: Zeroizing<Vec<u8>>,
}

pub(crate) struct Store {
    path: PathBuf,
    service: String,
    origin: &'static str,
    db: Option<Connection>,
    active: Option<Active>,
}

impl Store {
    pub fn new(path: PathBuf, service: String, origin: &'static str) -> Self {
        Self {
            path,
            service,
            origin,
            db: None,
            active: None,
        }
    }

    fn db(&mut self) -> Result<&mut Connection> {
        if self.db.is_none() {
            fs::create_dir_all(self.path.parent().ok_or(Error::Invalid)?)?;
            let db = match open_db(&self.path) {
                Err(Error::Sql(rusqlite::Error::SqliteFailure(code, _)))
                    if matches!(
                        code.code,
                        ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase
                    ) =>
                {
                    fs::rename(
                        &self.path,
                        self.path.with_extension(format!("corrupt-{}", unix_time())),
                    )?;
                    open_db(&self.path)?
                }
                result => result?,
            };
            self.db = Some(db);
        }
        self.db.as_mut().ok_or(Error::Invalid)
    }

    fn entry(&self) -> Result<keyring::Entry> {
        Ok(keyring::Entry::new(&self.service, "offline-session-key")?)
    }

    pub fn restore(&mut self) -> Result<Option<Restored>> {
        if self.origin.is_empty() {
            return Ok(None);
        }
        let Some(sealed) = self
            .db()?
            .query_row("SELECT data FROM session WHERE id = 1", [], |row| {
                row.get::<_, Vec<u8>>(0)
            })
            .optional()?
        else {
            return Ok(None);
        };
        let key = match self.entry()?.get_secret() {
            Ok(key) => Zeroizing::new(key),
            Err(keyring::Error::NoEntry) => {
                self.clear()?;
                return Ok(None);
            }
            Err(error) => return Err(error.into()),
        };
        let Ok(mut session) = decrypt::<Session>(&key, SESSION_RECORD, &sealed) else {
            self.clear()?;
            return Err(Error::Invalid);
        };
        if session.origin != self.origin || session.expires_at <= unix_time() {
            self.clear()?;
            return Ok(None);
        }
        let user_id = user_id(&session.user).ok_or(Error::Invalid)?;
        self.active = Some(Active {
            id: session.id.clone(),
            user_id,
            expires_at: session.expires_at,
            key,
        });
        if let Some(profile) = self.read(&session.id, PROFILE)? {
            if profile.data["id"].as_u64() == Some(user_id) {
                session.user = profile.data;
            }
        }
        let route = self
            .read(&session.id, ROUTE)?
            .and_then(|row| row.data.as_str().map(str::to_owned));
        let synced_at = self.db()?.query_row(
            "SELECT max(saved_at) FROM snapshots WHERE path != ?1",
            [ROUTE],
            |row| row.get(0),
        )?;
        Ok(Some(Restored {
            session,
            route,
            synced_at,
        }))
    }

    pub fn start(&mut self, token: String, user: Value) -> Result<Started> {
        let user_id = user_id(&user).ok_or(Error::Invalid)?;
        let expires_at = token_expiry(&token, user_id)?;
        if self.origin.is_empty() {
            return Err(Error::Invalid);
        }
        let id = URL_SAFE_NO_PAD.encode(Aes256Gcm::generate_nonce(&mut OsRng));
        let session = Session {
            id,
            token,
            user,
            expires_at,
            origin: self.origin.to_owned(),
        };
        let id = self
            .commit_session(&session, user_id)
            .is_ok()
            .then_some(session.id);
        Ok(Started { id, expires_at })
    }

    fn commit_session(&mut self, session: &Session, user_id: u64) -> Result<()> {
        let key = Zeroizing::new(Aes256Gcm::generate_key(&mut OsRng).to_vec());
        let sealed = encrypt(&key, SESSION_RECORD, session)?;
        self.active = None;
        // A crash between the vault and database writes leaves the old ciphertext unreadable.
        // Resume only after the new session and cleared snapshots commit together.
        self.entry()?.set_secret(&key)?;
        let tx = self.db()?.transaction()?;
        tx.execute("DELETE FROM snapshots", [])?;
        tx.execute(
            "INSERT OR REPLACE INTO session (id, data) VALUES (1, ?1)",
            [sealed],
        )?;
        tx.commit()?;
        self.active = Some(Active {
            id: session.id.clone(),
            user_id,
            expires_at: session.expires_at,
            key,
        });
        Ok(())
    }

    pub fn clear(&mut self) -> Result<()> {
        self.active = None;
        let vault_result = self
            .entry()
            .and_then(|entry| match entry.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(error) => Err(error.into()),
            });
        let tx = self.db()?.transaction()?;
        tx.execute("DELETE FROM session", [])?;
        tx.execute("DELETE FROM snapshots", [])?;
        tx.commit()?;
        vault_result
    }

    fn active(&self, id: &str) -> Option<&Active> {
        self.active
            .as_ref()
            .filter(|session| session.id == id && session.expires_at > unix_time())
    }

    pub fn read(&mut self, id: &str, path: &str) -> Result<Option<Snapshot>> {
        let Some(active) = self.active(id).filter(|_| allowed_path(path)) else {
            return Ok(None);
        };
        let key = active.key.clone();
        let db = self.db()?;
        let Some((sealed, saved_at)) = db
            .query_row(
                "SELECT data, saved_at FROM snapshots WHERE path = ?1",
                [path],
                |r| Ok((r.get::<_, Vec<u8>>(0)?, r.get::<_, i64>(1)?)),
            )
            .optional()?
        else {
            return Ok(None);
        };
        match decrypt(&key, path, &sealed) {
            Ok(data) => Ok(Some(Snapshot {
                data,
                synced_at: saved_at,
            })),
            Err(_) => {
                db.execute("DELETE FROM snapshots WHERE path = ?1", [path])?;
                Ok(None)
            }
        }
    }

    pub fn write(&mut self, id: &str, path: &str, data: Value) -> Result<bool> {
        let Some(active) = self.active(id).filter(|_| allowed_path(path)) else {
            return Ok(false);
        };
        if path == PROFILE && user_id(&data) != Some(active.user_id) {
            return Err(Error::Invalid);
        }
        if path == ROUTE
            && !data
                .as_str()
                .is_some_and(|route| route.starts_with('/') && route.len() <= 512)
        {
            return Err(Error::Invalid);
        }
        let sealed = encrypt(&active.key, path, &data)?;
        if sealed.len() > MAX_SNAPSHOT {
            return Ok(false);
        }
        let tx = self.db()?.transaction()?;
        tx.execute(
            "INSERT OR REPLACE INTO snapshots (path, data, saved_at) VALUES (?1, ?2, ?3)",
            params![path, sealed, unix_time() as i64],
        )?;
        tx.execute(
            "DELETE FROM snapshots WHERE path IN (
              SELECT path FROM snapshots WHERE path NOT IN (?1, ?2)
              ORDER BY saved_at DESC, rowid DESC LIMIT -1 OFFSET 127
            )",
            [PROFILE, ROUTE],
        )?;
        tx.commit()?;
        Ok(true)
    }

    pub fn purge_snapshots(&mut self, id: &str) -> Result<()> {
        if self.active(id).is_some() {
            self.db()?.execute(
                "DELETE FROM snapshots WHERE path NOT IN (?1, ?2)",
                [PROFILE, ROUTE],
            )?;
        }
        Ok(())
    }

    pub fn preferences(&mut self) -> Result<BTreeMap<String, String>> {
        let mut query = self.db()?.prepare("SELECT name, value FROM preferences")?;
        let rows = query.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn set_preference(&mut self, name: &str, value: &str) -> Result<()> {
        match (name, value) {
            ("vector_theme", "light" | "dark" | "system-light" | "system-dark")
            | ("vector_project_graph_view", "branches" | "cards") => {}
            _ => return Err(Error::Invalid),
        }
        self.db()?.execute(
            "INSERT OR REPLACE INTO preferences (name, value) VALUES (?1, ?2)",
            [name, value],
        )?;
        Ok(())
    }
}

fn open_db(path: &Path) -> Result<Connection> {
    let mut db = Connection::open(path)?;
    db.pragma_update(None, "secure_delete", "ON")?;
    let version = db.pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))?;
    if version > SCHEMA_VERSION {
        return Err(Error::Schema);
    }
    if version < SCHEMA_VERSION {
        let tx = db.transaction()?;
        if version == 0 {
            tx.execute_batch(include_str!("../migrations/001_offline.sql"))?;
        }
        tx.execute_batch(include_str!("../migrations/002_preferences.sql"))?;
        tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
        tx.commit()?;
    }
    Ok(db)
}

fn allowed_path(path: &str) -> bool {
    path == ROUTE || (path.len() <= 180 && CACHE_PATH.is_match(path))
}

fn user_id(user: &Value) -> Option<u64> {
    user["id"]
        .as_u64()
        .filter(|id| *id > 0 && user["username"].is_string() && user["email"].is_string())
}

fn token_expiry(token: &str, id: u64) -> Result<u64> {
    if token.len() > 4096 {
        return Err(Error::Invalid);
    }
    let mut segments = token.split('.');
    let (Some(_), Some(claims), Some(signature), None) = (
        segments.next(),
        segments.next(),
        segments.next(),
        segments.next(),
    ) else {
        return Err(Error::Invalid);
    };
    let claims = URL_SAFE_NO_PAD.decode(claims).map_err(|_| Error::Invalid)?;
    let claims = serde_json::from_slice::<Value>(&claims).map_err(|_| Error::Invalid)?;
    let exp = claims["exp"].as_u64().ok_or(Error::Invalid)?;
    // The client has already validated this token via the backend. The claim only caps offline use.
    if signature.is_empty()
        || claims["id"].as_u64() != Some(id)
        || exp <= unix_time()
        || exp > unix_time() + 24 * 60 * 60
    {
        return Err(Error::Invalid);
    }
    Ok(exp)
}

fn unix_time() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn encrypt(key: &[u8], record: &str, value: &impl Serialize) -> Result<Vec<u8>> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| Error::Invalid)?;
    let plain = Zeroizing::new(serde_json::to_vec(value).map_err(|_| Error::Invalid)?);
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let encrypted = cipher
        .encrypt(
            &nonce,
            Payload {
                msg: &plain,
                aad: record.as_bytes(),
            },
        )
        .map_err(|_| Error::Invalid)?;
    Ok([nonce.as_slice(), &encrypted].concat())
}

fn decrypt<T: serde::de::DeserializeOwned>(key: &[u8], record: &str, sealed: &[u8]) -> Result<T> {
    let (nonce, ciphertext) = sealed.split_at_checked(12).ok_or(Error::Invalid)?;
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| Error::Invalid)?;
    let plain = cipher
        .decrypt(
            Nonce::from_slice(nonce),
            Payload {
                msg: ciphertext,
                aad: record.as_bytes(),
            },
        )
        .map_err(|_| Error::Invalid)?;
    serde_json::from_slice(&Zeroizing::new(plain)).map_err(|_| Error::Invalid)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn store_at(path: PathBuf, id: &str, key: &[u8]) -> Store {
        let mut store = Store::new(path, "vector-tests".into(), "https://vector.invalid");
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
        db.execute_batch(include_str!("../migrations/001_offline.sql"))?;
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
}
