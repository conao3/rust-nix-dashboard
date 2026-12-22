use super::config;
use super::process::NixError;
use super::profile;
use super::search;
use super::store;

async fn run_blocking<F>(task: F) -> Result<String, String>
where
    F: FnOnce() -> Result<String, NixError> + Send + 'static,
{
    tokio::task::spawn_blocking(task)
        .await
        .map_err(|error| format!("Task join error: {error}"))?
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn nix_search(query: String, system: String) -> Result<String, String> {
    run_blocking(move || search::nix_search_sync(&query, &system)).await
}

#[tauri::command]
pub async fn nix_package_detail(package_key: String) -> Result<String, String> {
    run_blocking(move || search::nix_package_detail_sync(&package_key)).await
}

#[tauri::command]
pub async fn nix_package_dependencies(package_key: String) -> Result<String, String> {
    run_blocking(move || search::nix_package_dependencies_sync(&package_key)).await
}

#[tauri::command]
pub async fn nix_profile_list() -> Result<String, String> {
    run_blocking(profile::nix_profile_list_sync).await
}

#[tauri::command]
pub async fn nix_profile_remove(index: u32) -> Result<String, String> {
    run_blocking(move || profile::nix_profile_remove_sync(index)).await
}

#[tauri::command]
pub async fn nix_profile_upgrade(index: Option<u32>) -> Result<String, String> {
    run_blocking(move || profile::nix_profile_upgrade_sync(index)).await
}

#[tauri::command]
pub async fn nix_profile_history() -> Result<String, String> {
    run_blocking(profile::nix_profile_history_sync).await
}

#[tauri::command]
pub async fn nix_profile_rollback() -> Result<String, String> {
    run_blocking(profile::nix_profile_rollback_sync).await
}

#[tauri::command]
pub async fn nix_store_gc(dry_run: bool) -> Result<String, String> {
    run_blocking(move || store::nix_store_gc_sync(dry_run)).await
}

#[tauri::command]
pub async fn nix_store_optimise() -> Result<String, String> {
    run_blocking(store::nix_store_optimise_sync).await
}

#[tauri::command]
pub async fn nix_store_info() -> Result<String, String> {
    run_blocking(store::nix_store_info_sync).await
}

#[tauri::command]
pub async fn nix_store_stats() -> Result<String, String> {
    run_blocking(store::nix_store_stats_sync).await
}

#[tauri::command]
pub async fn nix_store_gc_roots() -> Result<String, String> {
    run_blocking(store::nix_store_gc_roots_sync).await
}

#[tauri::command]
pub async fn load_config() -> Result<String, String> {
    run_blocking(config::load_config_sync).await
}

#[tauri::command]
pub async fn save_config(config_json: String) -> Result<String, String> {
    run_blocking(move || config::save_config_sync(&config_json)).await
}
