//! Spotlight (C15): issues and pages show up in macOS search, and choosing one
//! opens it in Hermione. The page decides what to index (`spotlightItems` in
//! packages/core); this file hands it to CoreSpotlight, whose index stays on
//! this Mac. It uses objc2, objc2-foundation and block2, which Tauri already
//! builds, and the system's CoreSpotlight framework.

use serde::Deserialize;
use specta::Type;

#[derive(Deserialize, Type)]
pub struct SpotItem {
    /// The app path it opens, e.g. /w/hermione/issues/HER-3.
    pub id: String,
    pub title: String,
    pub description: String,
}

/// Paths a Spotlight result may open: an issue or a page in a workspace.
pub fn is_app_path(path: &str) -> bool {
    let parts: Vec<&str> = path.split('/').collect();
    let plain = |part: &str, upper: bool| !part.is_empty() && part.len() <= 120 && part.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || (upper && b.is_ascii_uppercase()));
    parts.len() == 5 && parts[0].is_empty() && parts[1] == "w" && plain(parts[2], false) && matches!(parts[3], "issues" | "pages") && plain(parts[4], true)
}

/// Put these items in Spotlight, replacing what this run put there before.
/// Returns how many were indexed.
#[tauri::command]
#[specta::specta]
pub fn spotlight_index(items: Vec<SpotItem>) -> Result<u32, String> {
    let items: Vec<SpotItem> = items.into_iter().filter(|item| is_app_path(&item.id)).take(5000).collect();
    #[cfg(target_os = "macos")]
    return mac::index(&items);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = items;
        Ok(0)
    }
}

/// Take everything Hermione put in Spotlight out again (the setting turned off).
#[tauri::command]
#[specta::specta]
pub fn spotlight_clear() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    mac::clear();
    Ok(())
}

/// Open results chosen in Spotlight. Call once, from setup.
pub fn install(app: &tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    mac::install(app);
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

#[cfg(target_os = "macos")]
mod mac {
    use std::collections::HashSet;
    use std::sync::{Mutex, OnceLock};

    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
    use objc2::{ffi, msg_send, sel};
    use objc2_foundation::{NSArray, NSDate, NSDictionary, NSString};
    use tauri::Manager;

    #[link(name = "CoreSpotlight", kind = "framework")]
    unsafe extern "C" {}

    const DOMAIN: &str = "com.ansarbuilds.hermione.items";
    /// CSSearchableItemActionType and CSSearchableItemActivityIdentifier.
    const ACTIVITY: &str = "com.apple.corespotlightitem";
    const IDENTIFIER: &str = "kCSSearchableItemActivityIdentifier";
    /// Items expire unless indexed again, so ones from a deleted workspace don't linger.
    const KEEP_SECONDS: f64 = 30.0 * 86_400.0;

    static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
    static ORIGINAL: OnceLock<usize> = OnceLock::new();
    static INDEXED: Mutex<Option<HashSet<String>>> = Mutex::new(None);

    fn index_object() -> Option<Retained<AnyObject>> {
        let class = AnyClass::get(c"CSSearchableIndex")?;
        unsafe { msg_send![class, defaultSearchableIndex] }
    }

    fn no_reply() -> Option<&'static block2::DynBlock<dyn Fn(*mut AnyObject)>> {
        None
    }

    pub fn index(items: &[super::SpotItem]) -> Result<u32, String> {
        let index = index_object().ok_or("Spotlight isn't available on this Mac.")?;
        let (Some(set_class), Some(item_class)) = (AnyClass::get(c"CSSearchableItemAttributeSet"), AnyClass::get(c"CSSearchableItem")) else {
            return Err("Spotlight isn't available on this Mac.".into());
        };
        let domain = NSString::from_str(DOMAIN);
        let kind = NSString::from_str("public.text");
        let mut built: Vec<Retained<AnyObject>> = Vec::with_capacity(items.len());
        for item in items {
            unsafe {
                let attributes: Retained<AnyObject> = msg_send![msg_send![set_class, alloc], initWithItemContentType: &*kind];
                let title = NSString::from_str(&item.title.chars().take(300).collect::<String>());
                let about = NSString::from_str(&item.description.chars().take(600).collect::<String>());
                let _: () = msg_send![&*attributes, setTitle: &*title];
                let _: () = msg_send![&*attributes, setContentDescription: &*about];
                let id = NSString::from_str(&item.id);
                let searchable: Retained<AnyObject> = msg_send![msg_send![item_class, alloc], initWithUniqueIdentifier: &*id, domainIdentifier: &*domain, attributeSet: &*attributes];
                let until = NSDate::dateWithTimeIntervalSinceNow(KEEP_SECONDS);
                let _: () = msg_send![&*searchable, setExpirationDate: &*until];
                built.push(searchable);
            }
        }
        let now: HashSet<String> = items.iter().map(|item| item.id.clone()).collect();
        let mut indexed = INDEXED.lock().map_err(|_| "Spotlight is busy.")?;
        unsafe {
            match indexed.as_ref() {
                // Take out what was indexed earlier in this run and has gone since.
                Some(before) => {
                    let gone: Vec<Retained<NSString>> = before.difference(&now).map(|id| NSString::from_str(id)).collect();
                    if !gone.is_empty() {
                        let gone = NSArray::from_retained_slice(&gone);
                        let _: () = msg_send![&*index, deleteSearchableItemsWithIdentifiers: &*gone, completionHandler: no_reply()];
                    }
                }
                // The first time, start from a clean slate.
                None => {
                    let domains = NSArray::from_retained_slice(&[domain.clone()]);
                    let _: () = msg_send![&*index, deleteSearchableItemsWithDomainIdentifiers: &*domains, completionHandler: no_reply()];
                }
            }
            if !built.is_empty() {
                let all = NSArray::from_retained_slice(&built);
                let _: () = msg_send![&*index, indexSearchableItems: &*all, completionHandler: no_reply()];
            }
        }
        *indexed = Some(now);
        Ok(items.len() as u32)
    }

    pub fn clear() {
        let Some(index) = index_object() else { return };
        let domains = NSArray::from_retained_slice(&[NSString::from_str(DOMAIN)]);
        unsafe {
            let _: () = msg_send![&*index, deleteSearchableItemsWithDomainIdentifiers: &*domains, completionHandler: no_reply()];
        }
        if let Ok(mut indexed) = INDEXED.lock() {
            *indexed = Some(HashSet::new());
        }
    }

    type Continue = unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject, *mut AnyObject, *mut AnyObject) -> Bool;

    /// The path a Spotlight activity asks for, when it's one of ours.
    unsafe fn chosen(activity: *mut AnyObject) -> Option<String> {
        let activity = unsafe { activity.as_ref()? };
        let kind: Option<Retained<NSString>> = unsafe { msg_send![activity, activityType] };
        if kind?.to_string() != ACTIVITY {
            return None;
        }
        let info: Option<Retained<NSDictionary<AnyObject, AnyObject>>> = unsafe { msg_send![activity, userInfo] };
        let key = NSString::from_str(IDENTIFIER);
        let value: Option<Retained<AnyObject>> = unsafe { msg_send![&*info?, objectForKey: &*key] };
        let path = value?.downcast::<NSString>().ok()?.to_string();
        super::is_app_path(&path).then_some(path)
    }

    unsafe extern "C-unwind" fn continue_activity(this: *mut AnyObject, cmd: Sel, application: *mut AnyObject, activity: *mut AnyObject, restore: *mut AnyObject) -> Bool {
        if let Some(path) = unsafe { chosen(activity) } {
            if let Some(app) = APP.get() {
                open(app, &path);
            }
            return Bool::YES;
        }
        match ORIGINAL.get() {
            Some(&original) => {
                let original: Continue = unsafe { std::mem::transmute(original) };
                unsafe { original(this, cmd, application, activity, restore) }
            }
            None => Bool::NO,
        }
    }

    /// Show the main window at `path`, waiting for the page if Hermione is just starting.
    fn open(app: &tauri::AppHandle, path: &str) {
        let Some(window) = app.get_webview_window("main") else { return };
        let command = serde_json::to_string(&format!("open:{path}")).unwrap_or_default();
        let _ = window.eval(&format!("(function go(n){{if(window.hermione)window.hermione.run({command});else if(n>0)setTimeout(function(){{go(n-1)}},500)}})(40)"));
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }

    /// tao answers only web-page activities, so ours go through this first.
    pub fn install(app: &tauri::AppHandle) {
        let _ = APP.set(app.clone());
        unsafe {
            let Some(application) = AnyClass::get(c"NSApplication") else { return };
            let shared: Option<Retained<AnyObject>> = msg_send![application, sharedApplication];
            let Some(shared) = shared else { return };
            let delegate: Option<Retained<AnyObject>> = msg_send![&*shared, delegate];
            let Some(delegate) = delegate else { return };
            let class = delegate.class();
            let method = ffi::class_getInstanceMethod(class, sel!(application:continueUserActivity:restorationHandler:));
            if method.is_null() {
                return;
            }
            let ours: Continue = continue_activity;
            if let Some(original) = ffi::method_setImplementation(method as *mut _, std::mem::transmute::<Continue, Imp>(ours)) {
                let _ = ORIGINAL.set(original as usize);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_issue_and_page_paths_open() {
        for good in ["/w/hermione/issues/HER-3", "/w/my-team/pages/getting-started"] {
            assert!(super::is_app_path(good), "{good}");
        }
        for bad in ["/w/hermione/settings", "/w/../issues/X", "https://x.test/w/a/issues/B", "/w/Hermione/issues/HER-1", "/w/a/issues/", "/w/a/issues/B/c", "javascript:alert(1)", "/w/a/pages/x%2F..", ""] {
            assert!(!super::is_app_path(bad), "{bad}");
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn indexing_runs_on_this_mac() {
        // Without an app bundle macOS may refuse to index, but the calls must not crash.
        let items = vec![super::SpotItem { id: "/w/test/issues/T-1".into(), title: "T-1 Spotlight check".into(), description: "Test".into() }];
        assert_eq!(super::spotlight_index(items), Ok(1), "CoreSpotlight's classes load and the calls are accepted");
        assert_eq!(super::spotlight_index(Vec::new()), Ok(0), "a second call takes out what's gone");
        assert_eq!(super::spotlight_clear(), Ok(()));
    }
}
