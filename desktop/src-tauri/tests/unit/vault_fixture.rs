use super::Vault;

impl Vault {
    pub fn from_mock() -> Self {
        let mut vault = Self::new("vector-tests".into());
        vault.test_entry = Some(keyring::Entry::new_with_credential(Box::new(
            keyring::mock::MockCredential::default(),
        )));
        vault
    }

    pub fn fail_next_operation(&self) {
        self.test_entry
            .as_ref()
            .unwrap()
            .get_credential()
            .downcast_ref::<keyring::mock::MockCredential>()
            .unwrap()
            .set_error(keyring::Error::NoStorageAccess("unavailable".into()));
    }
}
