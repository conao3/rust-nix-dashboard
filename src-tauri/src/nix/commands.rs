use super::{config, process::NixError, profile, search, store};

fn message(error: NixError) -> String {
    error.to_string()
}

#[tauri::command]
pub async fn nix_search(query: String, system: String) -> Result<String, String> {
    search::nix_search(&query, &system).await.map_err(message)
}

#[tauri::command]
pub async fn nix_package_detail(package_key: String) -> Result<String, String> {
    search::nix_package_detail(&package_key)
        .await
        .map_err(message)
}

#[tauri::command]
pub async fn nix_package_dependencies(package_key: String) -> Result<String, String> {
    search::nix_package_dependencies(&package_key)
        .await
        .map_err(message)
}

#[tauri::command]
pub async fn nix_profile_list() -> Result<String, String> {
    profile::nix_profile_list().await.map_err(message)
}

#[tauri::command]
pub async fn nix_profile_remove(element: String) -> Result<String, String> {
    profile::nix_profile_remove(&element).await.map_err(message)
}

/// Upgrades one element, or every element when `element` is null.
#[tauri::command]
pub async fn nix_profile_upgrade(element: Option<String>) -> Result<String, String> {
    let target = element.map_or(profile::UpgradeTarget::All, profile::UpgradeTarget::Element);
    profile::nix_profile_upgrade(&target).await.map_err(message)
}

#[tauri::command]
pub async fn nix_profile_history() -> Result<String, String> {
    profile::nix_profile_history().await.map_err(message)
}

#[tauri::command]
pub async fn nix_profile_rollback() -> Result<String, String> {
    profile::nix_profile_rollback().await.map_err(message)
}

#[tauri::command]
pub async fn nix_store_gc(dry_run: bool) -> Result<String, String> {
    store::nix_store_gc(dry_run).await.map_err(message)
}

#[tauri::command]
pub async fn nix_store_optimise() -> Result<String, String> {
    store::nix_store_optimise().await.map_err(message)
}

#[tauri::command]
pub async fn nix_store_info() -> Result<String, String> {
    store::nix_store_info().await.map_err(message)
}

#[tauri::command]
pub async fn nix_store_stats() -> Result<String, String> {
    store::nix_store_stats().await.map_err(message)
}

#[tauri::command]
pub async fn nix_store_gc_roots() -> Result<String, String> {
    store::nix_store_gc_roots().await.map_err(message)
}

#[tauri::command]
pub async fn load_config() -> Result<String, String> {
    config::load_config().await.map_err(message)
}

#[tauri::command]
pub async fn save_config(config_json: String) -> Result<String, String> {
    config::save_config(config_json).await.map_err(message)
}
