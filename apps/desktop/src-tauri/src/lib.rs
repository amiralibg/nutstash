//! Wisp on the desktop: the web canvas in a window, a quick-capture window on a global
//! hotkey, and a menu bar / tray icon that shows the one thing and how many things are due.
//! The server address lives in a small prefs file; the device token in the OS keychain.

use std::{fs, path::PathBuf, sync::Mutex};

use serde::{Deserialize, Serialize};
#[cfg(target_os = "macos")]
use tauri::RunEvent;
use tauri::{
    image::Image,
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, Runtime, WindowEvent, Wry,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const KEYCHAIN_SERVICE: &str = "app.wisp.desktop";
/// ⌃⌥Space on macOS, Ctrl+Alt+Space elsewhere.
const DEFAULT_HOTKEY: &str = "Control+Alt+Space";
const TRAY_ID: &str = "wisp";

#[derive(Default, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase", default)]
struct Prefs {
    /// The paired server, e.g. "https://wisp.example.com". Its token is in the keychain.
    origin: Option<String>,
    hotkey: Option<String>,
    /// "Open Wisp at login?" is asked once, after the first capture.
    autostart_offered: bool,
}

#[derive(Default)]
struct AppState {
    prefs: Mutex<Prefs>,
    autostart_item: Mutex<Option<CheckMenuItem<Wry>>>,
}

#[derive(Serialize)]
struct Connection {
    origin: String,
    token: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AutostartState {
    enabled: bool,
    offered: bool,
}

fn prefs_path<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("prefs.json"))
}

fn load_prefs<R: Runtime>(app: &AppHandle<R>) -> Prefs {
    prefs_path(app)
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_prefs<R: Runtime>(app: &AppHandle<R>, prefs: &Prefs) -> Result<(), String> {
    let path = prefs_path(app).ok_or("no config directory")?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(prefs).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

fn keychain(origin: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, origin).map_err(|e| e.to_string())
}

// ---- connection (server + device token) ----

#[tauri::command]
fn get_connection(state: tauri::State<AppState>) -> Option<Connection> {
    let origin = state.prefs.lock().ok()?.origin.clone()?;
    let token = keychain(&origin).ok().and_then(|e| e.get_password().ok());
    Some(Connection { origin, token })
}

#[tauri::command]
fn save_connection(
    app: AppHandle,
    state: tauri::State<AppState>,
    origin: String,
    token: String,
) -> Result<(), String> {
    keychain(&origin)?
        .set_password(&token)
        .map_err(|e| e.to_string())?;
    let mut prefs = state.prefs.lock().map_err(|e| e.to_string())?;
    prefs.origin = Some(origin);
    save_prefs(&app, &prefs)
}

#[tauri::command]
fn clear_connection(app: AppHandle, state: tauri::State<AppState>) -> Result<(), String> {
    let mut prefs = state.prefs.lock().map_err(|e| e.to_string())?;
    if let Some(origin) = prefs.origin.take() {
        if let Ok(entry) = keychain(&origin) {
            let _ = entry.delete_credential();
        }
    }
    save_prefs(&app, &prefs)
}

// ---- menu bar / tray ----

fn truncate(s: &str, max: usize) -> String {
    let s = s.trim();
    if s.chars().count() <= max {
        return s.to_string();
    }
    let cut: String = s.chars().take(max - 1).collect();
    format!("{}…", cut.trim_end())
}

/// Shows the one thing and the Now count: as the menu bar title on macOS, as the tooltip
/// everywhere.
#[tauri::command]
fn set_tray_status(app: AppHandle, one_thing: Option<String>, now_count: u32) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let one = one_thing.filter(|s| !s.trim().is_empty());
    let mut parts: Vec<String> = Vec::new();
    if let Some(one) = &one {
        parts.push(truncate(one, 28));
    }
    if now_count > 0 {
        parts.push(format!("{now_count} now"));
    }
    let tooltip = if parts.is_empty() {
        "Wisp".to_string()
    } else {
        format!("Wisp · {}", parts.join(" · "))
    };
    let _ = tray.set_tooltip(Some(&tooltip));
    #[cfg(target_os = "macos")]
    {
        let title = (!parts.is_empty()).then(|| parts.join(" · "));
        let _ = tray.set_title(title.as_deref());
    }
}

fn build_tray(app: &AppHandle, autostart_on: bool) -> tauri::Result<TrayIcon> {
    let open = MenuItem::with_id(app, "open", "Open Wisp", true, None::<&str>)?;
    let capture = MenuItem::with_id(app, "capture", "Quick capture", true, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(
        app,
        "autostart",
        "Open at login",
        true,
        autostart_on,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Quit Wisp", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &open,
            &capture,
            &PredefinedMenuItem::separator(app)?,
            &autostart,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    if let Ok(mut slot) = app.state::<AppState>().autostart_item.lock() {
        *slot = Some(autostart);
    }

    #[cfg(target_os = "macos")]
    let icon = Image::from_bytes(include_bytes!(
        "../../../../brand/out/menubar/iconTemplate@2x.png"
    ))?;
    #[cfg(not(target_os = "macos"))]
    let icon = Image::from_bytes(include_bytes!(
        "../../../../brand/out/tray/tray-light-32.png"
    ))?;

    let builder = TrayIconBuilder::with_id(TRAY_ID);
    // The menu bar icon is a template, so macOS tints it for light and dark bars.
    #[cfg(target_os = "macos")]
    let builder = builder.icon_templated(icon);
    #[cfg(not(target_os = "macos"))]
    let builder = builder.icon(icon);

    builder
        .tooltip("Wisp")
        .menu(&menu)
        // macOS opens menu bar menus on a click; Windows and Linux open the app instead.
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "capture" => toggle_capture(app),
            "autostart" => {
                let on = app.autolaunch().is_enabled().unwrap_or(false);
                let _ = apply_autostart(app, !on);
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if !cfg!(target_os = "macos") {
                    show_main(tray.app_handle());
                }
            }
        })
        .build(app)
}

// ---- windows ----

fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// The hotkey: opens the capture window, or closes it when it is already in front.
fn toggle_capture<R: Runtime>(app: &AppHandle<R>) {
    let Some(w) = app.get_webview_window("capture") else {
        return;
    };
    if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
        let _ = w.hide();
        return;
    }
    let _ = w.center();
    let _ = w.show();
    let _ = w.set_focus();
    let _ = w.emit("capture-open", ());
}

#[tauri::command]
fn hide_capture(app: AppHandle) {
    if let Some(w) = app.get_webview_window("capture") {
        let _ = w.hide();
    }
}

#[tauri::command]
fn open_main(app: AppHandle) {
    show_main(&app);
}

// ---- hotkey ----

#[tauri::command]
fn get_hotkey(state: tauri::State<AppState>) -> String {
    state
        .prefs
        .lock()
        .ok()
        .and_then(|p| p.hotkey.clone())
        .unwrap_or_else(|| DEFAULT_HOTKEY.to_string())
}

/// Swaps the capture hotkey, e.g. "Control+Alt+Space" or "CommandOrControl+Shift+K".
#[tauri::command]
fn set_hotkey(app: AppHandle, state: tauri::State<AppState>, hotkey: String) -> Result<(), String> {
    let next: Shortcut = hotkey.parse().map_err(|_| format!("Can't use {hotkey}"))?;
    let shortcuts = app.global_shortcut();
    shortcuts.unregister_all().map_err(|e| e.to_string())?;
    if let Err(e) = shortcuts.register(next) {
        // Put the old one back so capture keeps working.
        let _ = shortcuts.register(get_hotkey(state.clone()).as_str());
        return Err(format!("{hotkey} is taken: {e}"));
    }
    let mut prefs = state.prefs.lock().map_err(|e| e.to_string())?;
    prefs.hotkey = Some(hotkey);
    save_prefs(&app, &prefs)
}

// ---- launch at login ----

fn apply_autostart<R: Runtime>(app: &AppHandle<R>, enabled: bool) -> Result<(), String> {
    let state = app.state::<AppState>();
    // Asked once: whatever the answer (or an error below), don't ask again.
    if let Ok(mut prefs) = state.prefs.lock() {
        prefs.autostart_offered = true;
        save_prefs(app, &prefs)?;
    }
    let launcher = app.autolaunch();
    let currently = launcher.is_enabled().unwrap_or(false);
    if enabled && !currently {
        launcher.enable().map_err(|e| e.to_string())?;
    } else if !enabled && currently {
        launcher.disable().map_err(|e| e.to_string())?;
    }
    if let Ok(item) = state.autostart_item.lock() {
        if let Some(item) = item.as_ref() {
            let _ = item.set_checked(enabled);
        }
    }
    Ok(())
}

#[tauri::command]
fn autostart_state(app: AppHandle, state: tauri::State<AppState>) -> AutostartState {
    AutostartState {
        enabled: app.autolaunch().is_enabled().unwrap_or(false),
        offered: state
            .prefs
            .lock()
            .map(|p| p.autostart_offered)
            .unwrap_or(true),
    }
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    apply_autostart(&app, enabled)
}

// ---- macOS title bar ----

/// An empty unified toolbar, so AppKit draws the traffic lights centred in a 52px row (the
/// way Finder does). It has no items, so the page still owns every click in that strip.
#[cfg(target_os = "macos")]
fn install_title_toolbar<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSToolbar, NSWindow, NSWindowToolbarStyle};

    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let Ok(pointer) = window.ns_window() else {
        return;
    };
    // SAFETY: Tauri hands back the live NSWindow behind this window, and we are on the
    // main thread (checked above).
    let ns_window: &NSWindow = unsafe { &*(pointer as *const NSWindow) };
    if ns_window.toolbar().is_some() {
        return;
    }
    let toolbar = NSToolbar::new(mtm);
    ns_window.setToolbar(Some(&toolbar));
    ns_window.setToolbarStyle(NSWindowToolbarStyle::Unified);
}

pub fn run() {
    let app = tauri::Builder::default()
        // First: a second launch shows the running app instead.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app)
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_capture(app);
                    }
                })
                .build(),
        )
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            get_connection,
            save_connection,
            clear_connection,
            set_tray_status,
            hide_capture,
            open_main,
            get_hotkey,
            set_hotkey,
            autostart_state,
            set_autostart,
        ])
        .on_window_event(|window, event| match event {
            // Closing keeps Wisp in the menu bar / tray; Quit is in its menu.
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
            }
            // The capture window goes away when you click elsewhere.
            WindowEvent::Focused(false) if window.label() == "capture" => {
                let _ = window.hide();
            }
            _ => {}
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let prefs = load_prefs(&handle);
            let hotkey = prefs
                .hotkey
                .clone()
                .unwrap_or_else(|| DEFAULT_HOTKEY.to_string());
            if let Ok(mut slot) = app.state::<AppState>().prefs.lock() {
                *slot = prefs;
            }

            if let Err(e) = app.global_shortcut().register(hotkey.as_str()) {
                eprintln!("Couldn't register the capture hotkey {hotkey}: {e}");
            }

            let autostart_on = handle.autolaunch().is_enabled().unwrap_or(false);
            build_tray(&handle, autostart_on)?;

            let main = app.get_webview_window("main").expect("main window");
            #[cfg(target_os = "macos")]
            install_title_toolbar(&main);
            // Windows and Linux: no native frame; the page draws small glass controls.
            #[cfg(not(target_os = "macos"))]
            {
                let _ = main.set_decorations(false);
            }
            let _ = main.show();
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Wisp");

    app.run(|_app, _event| {
        // macOS: clicking the Dock icon brings the hidden window back. (Reopen is macOS-only.)
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { .. } = _event {
            show_main(_app);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::truncate;

    #[test]
    fn truncates_long_labels_on_a_character_boundary() {
        assert_eq!(truncate("  pay rent  ", 28), "pay rent");
        assert_eq!(truncate("éééééééééé", 5), "éééé…");
    }
}
