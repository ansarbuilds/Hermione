//! Sync secrets in the system keychain (docs/decisions/004-sync.md, section 4):
//! this device's signing and box keys, and each vault's keys. Never in the
//! data folder, so a copied or backed-up folder carries no keys.
//!
//! On a Mac these are generic passwords in the login keychain, which stays on
//! this Mac (it isn't iCloud Keychain). Windows (Credential Manager) comes
//! with the Windows build. Sync is not switched on yet (E13), so nothing calls
//! this outside its test.
#![cfg_attr(not(test), allow(dead_code))]

/// The keychain service every item is filed under. `HERMIONE_KEYCHAIN_SERVICE`
/// overrides it, so tests and a second data folder don't touch the real keys.
fn service() -> String {
    std::env::var("HERMIONE_KEYCHAIN_SERVICE").ok().filter(|name| !name.is_empty()).unwrap_or_else(|| "com.ansarbuilds.hermione.sync".into())
}

/// Item names: `device`, `box`, and `vault-keys/<vault id>`.
pub fn vault_keys(vault_hex: &str) -> String {
    format!("vault-keys/{vault_hex}")
}

#[cfg(target_os = "macos")]
mod imp {
    use security_framework::passwords::{delete_generic_password, get_generic_password, set_generic_password};

    /// Apple's "the item could not be found".
    const NOT_FOUND: i32 = -25300;

    pub fn save(service: &str, account: &str, secret: &[u8]) -> Result<(), String> {
        set_generic_password(service, account, secret).map_err(|error| format!("Couldn't save to the keychain: {error}"))
    }

    pub fn load(service: &str, account: &str) -> Result<Option<Vec<u8>>, String> {
        match get_generic_password(service, account) {
            Ok(secret) => Ok(Some(secret)),
            Err(error) if error.code() == NOT_FOUND => Ok(None),
            Err(error) => Err(format!("Couldn't read the keychain: {error}")),
        }
    }

    pub fn remove(service: &str, account: &str) -> Result<(), String> {
        match delete_generic_password(service, account) {
            Err(error) if error.code() != NOT_FOUND => Err(format!("Couldn't remove from the keychain: {error}")),
            _ => Ok(()),
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    const UNSUPPORTED: &str = "Keeping sync keys isn't supported on this system yet.";

    pub fn save(_: &str, _: &str, _: &[u8]) -> Result<(), String> {
        Err(UNSUPPORTED.into())
    }

    pub fn load(_: &str, _: &str) -> Result<Option<Vec<u8>>, String> {
        Err(UNSUPPORTED.into())
    }

    pub fn remove(_: &str, _: &str) -> Result<(), String> {
        Err(UNSUPPORTED.into())
    }
}

/// Keep `secret` under `account`, replacing what was there.
pub fn save(account: &str, secret: &[u8]) -> Result<(), String> {
    imp::save(&service(), account, secret)
}

/// The secret under `account`, or `None` if there isn't one.
pub fn load(account: &str) -> Result<Option<Vec<u8>>, String> {
    imp::load(&service(), account)
}

/// Forget `account`. Forgetting something that isn't there is fine.
pub fn remove(account: &str) -> Result<(), String> {
    imp::remove(&service(), account)
}

#[cfg(test)]
mod tests {
    /// Writes to the real login keychain under a test service, then cleans up.
    /// Run with `cargo test keychain -- --ignored`.
    #[test]
    #[ignore = "uses the real keychain"]
    fn keeps_replaces_and_forgets_a_secret() {
        std::env::set_var("HERMIONE_KEYCHAIN_SERVICE", "com.ansarbuilds.hermione.sync.test");
        let account = super::vault_keys("00112233445566778899aabbccddeeff");
        super::remove(&account).unwrap();
        assert_eq!(super::load(&account).unwrap(), None);
        super::save(&account, &[1, 2, 3]).unwrap();
        super::save(&account, &[4, 5, 6]).unwrap();
        assert_eq!(super::load(&account).unwrap(), Some(vec![4, 5, 6]));
        super::remove(&account).unwrap();
        super::remove(&account).unwrap();
        assert_eq!(super::load(&account).unwrap(), None);
    }
}
