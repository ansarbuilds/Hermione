//! Native iOS/iPadOS bridges (Phase F5–F10 in docs/plan.md):
//! - F5/F7: Drain Share Extension & Siri App Intents queue (`shared-inbox.json`)
//! - F6: Push workspace snapshot (`widget-snapshot.json`) to WidgetKit
//! - F9: On-device Apple Foundation Models (`SystemLanguageModel`) completion
//! - F10: StoreKit 2 In-App Purchase status, purchase, and restore
//!
//! Swift registers its `@_cdecl` function pointers at launch via
//! `hermione_rust_register_ios_bridge` (`ios/App/HermioneBootstrap.m`), so the
//! Rust crate builds cleanly as `staticlib`, `cdylib`, and `rlib` with zero
//! unresolved linker symbols.

use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SharedCaptureItem {
    pub id: String,
    pub summary: String,
    pub notes: Option<String>,
    pub url: Option<String>,
    pub kind: String,
    pub created_at: String,
}

#[derive(Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WidgetDueEntry {
    pub key: String,
    pub summary: String,
    pub overdue: bool,
}

#[derive(Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WidgetSnapshotInput {
    pub project_name: String,
    pub due_today_count: u32,
    pub overdue_count: u32,
    pub due_items: Vec<WidgetDueEntry>,
    pub sprint_name: Option<String>,
    pub sprint_percent: u32,
    pub sprint_done_points: u32,
    pub sprint_total_points: u32,
    pub sprint_days_left: Option<i32>,
    pub updated_at: String,
}

#[derive(Clone, Serialize, Deserialize, Type, Default)]
#[serde(rename_all = "camelCase")]
pub struct FoundationModelResult {
    pub ok: bool,
    pub available: bool,
    pub reply: Option<String>,
    pub error: Option<String>,
}

#[derive(Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct IapProduct {
    pub id: String,
    pub display_name: String,
    pub display_price: String,
    pub period: String,
}

#[derive(Clone, Serialize, Deserialize, Type, Default)]
#[serde(rename_all = "camelCase")]
pub struct IapStatus {
    pub supported: bool,
    pub ok: bool,
    pub active: bool,
    pub active_product_id: Option<String>,
    pub expires_at: Option<String>,
    pub storefront_country: Option<String>,
    pub allow_external_link: bool,
    pub products: Vec<IapProduct>,
    pub error: Option<String>,
}

#[cfg(target_os = "ios")]
pub mod ffi {
    use std::ffi::{CStr, CString};
    use std::os::raw::c_char;
    use std::sync::OnceLock;

    struct Callbacks {
        free_str: unsafe extern "C" fn(*mut c_char),
        drain_inbox: unsafe extern "C" fn() -> *mut c_char,
        write_widgets: unsafe extern "C" fn(*const c_char) -> bool,
        foundation_status: unsafe extern "C" fn() -> *mut c_char,
        foundation_complete: unsafe extern "C" fn(*const c_char, *const c_char) -> *mut c_char,
        iap_status: unsafe extern "C" fn() -> *mut c_char,
        iap_purchase: unsafe extern "C" fn(*const c_char) -> *mut c_char,
        iap_restore: unsafe extern "C" fn() -> *mut c_char,
    }

    static BRIDGE: OnceLock<Callbacks> = OnceLock::new();

    #[no_mangle]
    pub extern "C" fn hermione_rust_register_ios_bridge(
        free_str: unsafe extern "C" fn(*mut c_char),
        drain_inbox: unsafe extern "C" fn() -> *mut c_char,
        write_widgets: unsafe extern "C" fn(*const c_char) -> bool,
        foundation_status: unsafe extern "C" fn() -> *mut c_char,
        foundation_complete: unsafe extern "C" fn(*const c_char, *const c_char) -> *mut c_char,
        iap_status: unsafe extern "C" fn() -> *mut c_char,
        iap_purchase: unsafe extern "C" fn(*const c_char) -> *mut c_char,
        iap_restore: unsafe extern "C" fn() -> *mut c_char,
    ) {
        let _ = BRIDGE.set(Callbacks {
            free_str,
            drain_inbox,
            write_widgets,
            foundation_status,
            foundation_complete,
            iap_status,
            iap_purchase,
            iap_restore,
        });
    }

    unsafe fn take_string(cb: &Callbacks, ptr: *mut c_char) -> Option<String> {
        if ptr.is_null() {
            return None;
        }
        let text = CStr::from_ptr(ptr).to_string_lossy().into_owned();
        (cb.free_str)(ptr);
        Some(text)
    }

    pub fn drain_inbox() -> Vec<super::SharedCaptureItem> {
        let Some(cb) = BRIDGE.get() else { return Vec::new() };
        let Some(raw) = (unsafe { take_string(cb, (cb.drain_inbox)()) }) else {
            return Vec::new();
        };
        serde_json::from_str(&raw).unwrap_or_default()
    }

    pub fn write_widget_snapshot(snapshot: &super::WidgetSnapshotInput) -> bool {
        let Some(cb) = BRIDGE.get() else { return false };
        let Ok(json) = serde_json::to_string(snapshot) else { return false };
        let Ok(cstr) = CString::new(json) else { return false };
        unsafe { (cb.write_widgets)(cstr.as_ptr()) }
    }

    pub fn foundation_status() -> super::FoundationModelResult {
        let Some(cb) = BRIDGE.get() else {
            return super::FoundationModelResult::default();
        };
        let Some(raw) = (unsafe { take_string(cb, (cb.foundation_status)()) }) else {
            return super::FoundationModelResult::default();
        };
        serde_json::from_str(&raw).unwrap_or_default()
    }

    pub fn foundation_complete(system: &str, prompt: &str) -> super::FoundationModelResult {
        let Some(cb) = BRIDGE.get() else {
            return super::FoundationModelResult::default();
        };
        let Ok(sys_c) = CString::new(system) else { return super::FoundationModelResult::default() };
        let Ok(prompt_c) = CString::new(prompt) else { return super::FoundationModelResult::default() };
        let Some(raw) = (unsafe { take_string(cb, (cb.foundation_complete)(sys_c.as_ptr(), prompt_c.as_ptr())) }) else {
            return super::FoundationModelResult::default();
        };
        serde_json::from_str(&raw).unwrap_or_default()
    }

    pub fn iap_status() -> super::IapStatus {
        let Some(cb) = BRIDGE.get() else {
            return super::IapStatus { supported: true, ..Default::default() };
        };
        let Some(raw) = (unsafe { take_string(cb, (cb.iap_status)()) }) else {
            return super::IapStatus { supported: true, ..Default::default() };
        };
        let mut parsed: super::IapStatus = serde_json::from_str(&raw).unwrap_or_default();
        parsed.supported = true;
        parsed
    }

    pub fn iap_purchase(product_id: &str) -> super::IapStatus {
        let Some(cb) = BRIDGE.get() else {
            return super::IapStatus { supported: true, ..Default::default() };
        };
        let Ok(pid_c) = CString::new(product_id) else {
            return super::IapStatus { supported: true, error: Some("Invalid product ID.".into()), ..Default::default() };
        };
        let Some(raw) = (unsafe { take_string(cb, (cb.iap_purchase)(pid_c.as_ptr())) }) else {
            return super::IapStatus { supported: true, ..Default::default() };
        };
        let mut parsed: super::IapStatus = serde_json::from_str(&raw).unwrap_or_default();
        parsed.supported = true;
        parsed
    }

    pub fn iap_restore() -> super::IapStatus {
        let Some(cb) = BRIDGE.get() else {
            return super::IapStatus { supported: true, ..Default::default() };
        };
        let Some(raw) = (unsafe { take_string(cb, (cb.iap_restore)()) }) else {
            return super::IapStatus { supported: true, ..Default::default() };
        };
        let mut parsed: super::IapStatus = serde_json::from_str(&raw).unwrap_or_default();
        parsed.supported = true;
        parsed
    }
}

#[tauri::command]
#[specta::specta]
pub fn ios_drain_shared_inbox() -> Vec<SharedCaptureItem> {
    #[cfg(target_os = "ios")]
    return ffi::drain_inbox();
    #[cfg(not(target_os = "ios"))]
    Vec::new()
}

#[tauri::command]
#[specta::specta]
pub fn ios_update_widgets(snapshot: WidgetSnapshotInput) -> bool {
    #[cfg(target_os = "ios")]
    return ffi::write_widget_snapshot(&snapshot);
    #[cfg(not(target_os = "ios"))]
    {
        let _ = snapshot;
        false
    }
}

#[tauri::command]
#[specta::specta]
pub async fn ios_foundation_status() -> Result<FoundationModelResult, String> {
    #[cfg(target_os = "ios")]
    {
        tauri::async_runtime::spawn_blocking(ffi::foundation_status)
            .await
            .map_err(|error| error.to_string())
    }
    #[cfg(not(target_os = "ios"))]
    Ok(FoundationModelResult::default())
}

#[tauri::command]
#[specta::specta]
pub async fn ios_foundation_complete(system: String, prompt: String) -> Result<FoundationModelResult, String> {
    #[cfg(target_os = "ios")]
    {
        tauri::async_runtime::spawn_blocking(move || ffi::foundation_complete(&system, &prompt))
            .await
            .map_err(|error| error.to_string())
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (system, prompt);
        Ok(FoundationModelResult::default())
    }
}

#[tauri::command]
#[specta::specta]
pub async fn ios_iap_status() -> Result<IapStatus, String> {
    #[cfg(target_os = "ios")]
    {
        tauri::async_runtime::spawn_blocking(ffi::iap_status)
            .await
            .map_err(|error| error.to_string())
    }
    #[cfg(not(target_os = "ios"))]
    Ok(IapStatus {
        supported: false,
        allow_external_link: true,
        ..Default::default()
    })
}

#[tauri::command]
#[specta::specta]
pub async fn ios_iap_purchase(product_id: String) -> Result<IapStatus, String> {
    #[cfg(target_os = "ios")]
    {
        tauri::async_runtime::spawn_blocking(move || ffi::iap_purchase(&product_id))
            .await
            .map_err(|error| error.to_string())
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = product_id;
        Err("In-app purchase is only used on iPad and iPhone.".into())
    }
}

#[tauri::command]
#[specta::specta]
pub async fn ios_iap_restore() -> Result<IapStatus, String> {
    #[cfg(target_os = "ios")]
    {
        tauri::async_runtime::spawn_blocking(ffi::iap_restore)
            .await
            .map_err(|error| error.to_string())
    }
    #[cfg(not(target_os = "ios"))]
    Err("In-app purchase restore is only used on iPad and iPhone.".into())
}
