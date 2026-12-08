// Windows 桌面应用不需要附带控制台窗口，调试和正式构建保持一致。
#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

use photo_sorter::{Photo, CopyResult};
use std::path::Path;
#[tauri::command]
async fn scan_source(path: String, recursive: bool) -> Result<Vec<Photo>, String> {
    tauri::async_runtime::spawn_blocking(move || photo_sorter::scan_with_options(Path::new(&path), recursive).map_err(|e| e.to_string()))
        .await.map_err(|e| e.to_string())?
}
#[tauri::command]
async fn prepare_category_targets(root: String, targets: Vec<photo_sorter::CategoryTarget>) -> Result<Vec<std::path::PathBuf>, String> {
    tauri::async_runtime::spawn_blocking(move || photo_sorter::prepare_targets(Path::new(&root), &targets).map_err(|e| e.to_string())).await.map_err(|e| e.to_string())?
}
#[tauri::command]
fn copy_group(photo: Photo, target: String) -> Result<CopyResult, String> {
    photo_sorter::copy_photo(&photo, Path::new(&target)).map_err(|e| e.to_string())
}
#[tauri::command]
async fn move_group(photo: Photo, targets: Vec<std::path::PathBuf>) -> Result<photo_sorter::MoveResult, String> {
    tauri::async_runtime::spawn_blocking(move || photo_sorter::move_photo(&photo, &targets).map_err(|e|e.to_string())).await.map_err(|e|e.to_string())?
}
#[tauri::command]
fn check_group(photo: Photo, target: String) -> Result<(), String> {
    photo_sorter::preflight(&photo, Path::new(&target)).map_err(|e| e.to_string())
}
#[tauri::command]
async fn preview_thumbnail(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || photo_sorter::thumbnail_preview(Path::new(&path))).await.map_err(|e| e.to_string())?
}
#[tauri::command]
async fn preview_raw(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || photo_sorter::raw_preview(Path::new(&path))).await.map_err(|e| e.to_string())?
}
#[cfg(target_os = "macos")]
mod mac_scroll {
    use std::sync::OnceLock;
    use tauri::{AppHandle, Emitter};
    #[derive(Clone, serde::Serialize)]
    struct Scroll { dx: f64, dy: f64, phase: u64, momentum: u64, control: bool }
    static APP: OnceLock<AppHandle> = OnceLock::new();
    unsafe extern "C" { fn install_scroll_monitor(callback: extern "C" fn(f64, f64, u64, u64, bool)); }
    extern "C" fn on_scroll(dx: f64, dy: f64, phase: u64, momentum: u64, control: bool) {
        if let Some(app) = APP.get() { let _ = app.emit("native-scroll", Scroll { dx, dy, phase, momentum, control }); }
    }
    pub fn install(app: AppHandle) -> Result<(), String> {
        let _ = APP.set(app.clone());
        app.run_on_main_thread(|| unsafe { install_scroll_monitor(on_scroll) }).map_err(|e| e.to_string())
    }
}
#[tauri::command]
fn start_native_scroll(app: tauri::AppHandle) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    { mac_scroll::install(app)?; Ok(true) }
    #[cfg(not(target_os = "macos"))]
    { let _ = app; Ok(false) }
}
fn main() {
    tauri::Builder::default().plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![scan_source, prepare_category_targets, copy_group, move_group, check_group, preview_raw, preview_thumbnail, start_native_scroll])
        .run(tauri::generate_context!()).expect("启动失败");
}
