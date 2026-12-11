use crate::store::Error;
use zeroize::Zeroizing;

type Key = Zeroizing<Vec<u8>>;

#[cfg(all(test, desktop))]
#[path = "../tests/unit/vault_fixture.rs"]
mod fixture;

#[cfg(desktop)]
pub(crate) struct Vault {
    service: String,
    #[cfg(test)]
    test_entry: Option<keyring::Entry>,
}

#[cfg(desktop)]
impl Vault {
    pub fn new(service: String) -> Self {
        Self {
            service,
            #[cfg(test)]
            test_entry: None,
        }
    }

    fn with_entry<T>(
        &self,
        use_entry: impl FnOnce(&keyring::Entry) -> Result<T, Error>,
    ) -> Result<T, Error> {
        #[cfg(test)]
        if let Some(entry) = &self.test_entry {
            return use_entry(entry);
        }
        let entry =
            keyring::Entry::new(&self.service, "offline-session-key").map_err(|_| Error::Vault)?;
        use_entry(&entry)
    }

    pub fn read(&self) -> Result<Option<Key>, Error> {
        self.with_entry(|entry| match entry.get_secret() {
            Ok(key) => Ok(Some(Zeroizing::new(key))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(Error::Vault),
        })
    }

    pub fn write(&self, key: &[u8]) -> Result<(), Error> {
        self.with_entry(|entry| entry.set_secret(key).map_err(|_| Error::Vault))
    }

    pub fn clear(&self) -> Result<(), Error> {
        self.with_entry(|entry| match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(Error::Vault),
        })
    }
}

#[cfg(target_os = "android")]
mod android {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use serde::Deserialize;
    use serde_json::json;
    use tauri::{
        plugin::{Builder, PluginHandle, TauriPlugin},
        Manager, Wry,
    };

    #[derive(Clone)]
    pub(crate) struct Vault(PluginHandle<Wry>);

    #[derive(Deserialize)]
    struct KeyResponse {
        key: Option<String>,
    }

    impl Vault {
        pub fn read(&self) -> Result<Option<Key>, Error> {
            let response = self
                .0
                .run_mobile_plugin::<KeyResponse>("readKey", ())
                .map_err(|_| Error::Vault)?;
            response
                .key
                .map(|encoded| {
                    let encoded = Zeroizing::new(encoded);
                    STANDARD
                        .decode(encoded.as_bytes())
                        .map(Zeroizing::new)
                        .map_err(|_| Error::Vault)
                })
                .transpose()
        }

        pub fn write(&self, key: &[u8]) -> Result<(), Error> {
            self.0
                .run_mobile_plugin("writeKey", json!({ "key": STANDARD.encode(key) }))
                .map_err(|_| Error::Vault)
        }

        pub fn clear(&self) -> Result<(), Error> {
            self.0
                .run_mobile_plugin("clearKey", ())
                .map_err(|_| Error::Vault)
        }
    }

    pub(crate) fn init() -> TauriPlugin<Wry> {
        Builder::new("vector-vault")
            .setup(|app, api| {
                let handle =
                    api.register_android_plugin("io.github.nep1er.vector", "VectorVault")?;
                app.manage(Vault(handle));
                Ok(())
            })
            .build()
    }
}

#[cfg(target_os = "android")]
pub(crate) use android::{init, Vault};
