#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

mod commands;

use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;
use tauri::Emitter;
use tauri::Manager;

struct PendingFiles(Mutex<Vec<String>>);

fn collect_file_args(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-') && Path::new(arg).exists())
        .cloned()
        .collect()
}

fn handle_file_open(app: &tauri::AppHandle, path: String) {
    let _ = app.emit("file-open", path);
}

/// 将主窗口从最小化或隐藏状态恢复，并置前聚焦。
fn restore_main_window(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };

    let was_minimized = window.is_minimized().unwrap_or(false);
    let was_visible = window.is_visible().unwrap_or(true);

    if was_minimized {
        let _ = window.unminimize();
    }
    let _ = window.show();
    let _ = window.set_focus();

    // Windows 下窗口状态更新是异步派发的，恢复后立即调用的 set_focus 可能因
    // 窗口仍被标记为最小化/不可见而被忽略，这里延迟再聚焦一次兜底。
    if was_minimized || !was_visible {
        let window = window.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(100));
            let _ = window.show();
            let _ = window.set_focus();
        });
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let initial_files = collect_file_args(&args);

    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
            }
            Ok(())
        })
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            for path in collect_file_args(&args) {
                handle_file_open(app, path);
            }
            restore_main_window(app);
        }))
        .manage(PendingFiles(Mutex::new(initial_files)))
        .invoke_handler(tauri::generate_handler![
            commands::read_directory,
            commands::get_file_info,
            commands::get_pending_files,
            commands::clear_pending_files,
            commands::open_in_new_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
