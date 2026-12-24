#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod grpc;
mod nix;

use std::{ffi::OsString, time::Duration};

use nix::commands;
use tokio::sync::oneshot;

const GRPC_FLAG: &str = "--grpc";
const SHUTDOWN_GRACE: Duration = Duration::from_secs(5);

fn grpc_requested(args: impl IntoIterator<Item = OsString>) -> bool {
    args.into_iter().skip(1).any(|arg| arg == GRPC_FLAG)
}

struct GrpcServer {
    stop: oneshot::Sender<()>,
    task: tauri::async_runtime::JoinHandle<()>,
}

impl GrpcServer {
    fn start() -> Self {
        let (stop, stopped) = oneshot::channel::<()>();
        let task = tauri::async_runtime::spawn(async {
            let shutdown = async {
                let _ = stopped.await;
            };
            if let Err(error) = grpc::server::start_grpc_server(shutdown).await {
                eprintln!("gRPC server stopped: {error}");
            }
        });
        Self { stop, task }
    }

    /// Stops accepting requests and gives the running ones a short time to end.
    fn shut_down(self) {
        let _ = self.stop.send(());
        tauri::async_runtime::block_on(async {
            let _ = tokio::time::timeout(SHUTDOWN_GRACE, self.task).await;
        });
    }
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::nix_search,
            commands::nix_package_detail,
            commands::nix_package_dependencies,
            commands::nix_profile_list,
            commands::nix_profile_remove,
            commands::nix_profile_upgrade,
            commands::nix_profile_history,
            commands::nix_profile_rollback,
            commands::nix_store_gc,
            commands::nix_store_optimise,
            commands::nix_store_info,
            commands::nix_store_stats,
            commands::nix_store_gc_roots,
            commands::load_config,
            commands::save_config
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");
    let mut grpc_server = grpc_requested(std::env::args_os()).then(GrpcServer::start);
    app.run(move |_app, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(server) = grpc_server.take() {
                server.shut_down();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grpc_server_requires_the_exact_flag() {
        let requested = |args: &[&str]| grpc_requested(args.iter().map(OsString::from));
        assert!(requested(&["nix-dashboard", "--grpc"]));
        assert!(!requested(&["nix-dashboard"]));
        assert!(!requested(&["--grpc"]));
        assert!(!requested(&["nix-dashboard", "--grpc=false"]));
    }
}
