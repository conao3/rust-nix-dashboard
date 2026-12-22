use tonic::{Request, Response, Status};

use super::proto::nix_dashboard_server::{NixDashboard, NixDashboardServer};
use super::proto::*;
use crate::nix::{config, process::NixError, profile, search, store};

pub(crate) fn nix_status(error: NixError) -> Status {
    match error {
        NixError::InvalidArgument(message) => Status::invalid_argument(message),
        NixError::Command(message) => Status::internal(message),
    }
}

async fn run_blocking<F, T>(task: F) -> Result<T, Status>
where
    F: FnOnce() -> Result<T, NixError> + Send + 'static,
    T: Send + 'static,
{
    tokio::task::spawn_blocking(task)
        .await
        .map_err(|error| Status::internal(format!("Task join error: {error}")))?
        .map_err(nix_status)
}

#[derive(Debug, Default)]
pub struct NixDashboardService {}

#[tonic::async_trait]
impl NixDashboard for NixDashboardService {
    async fn search(
        &self,
        request: Request<SearchRequest>,
    ) -> Result<Response<SearchResponse>, Status> {
        let req = request.into_inner();
        let json_result =
            run_blocking(move || search::nix_search_sync(&req.query, &req.system)).await?;
        Ok(Response::new(SearchResponse { json_result }))
    }

    async fn get_package_detail(
        &self,
        request: Request<PackageDetailRequest>,
    ) -> Result<Response<PackageDetailResponse>, Status> {
        let req = request.into_inner();
        let json_result =
            run_blocking(move || search::nix_package_detail_sync(&req.package_key)).await?;
        Ok(Response::new(PackageDetailResponse { json_result }))
    }

    async fn get_package_dependencies(
        &self,
        request: Request<PackageDependenciesRequest>,
    ) -> Result<Response<PackageDependenciesResponse>, Status> {
        let req = request.into_inner();
        let json_result =
            run_blocking(move || search::nix_package_dependencies_sync(&req.package_key)).await?;
        Ok(Response::new(PackageDependenciesResponse { json_result }))
    }

    async fn profile_list(
        &self,
        _request: Request<ProfileListRequest>,
    ) -> Result<Response<ProfileListResponse>, Status> {
        let json_result = run_blocking(profile::nix_profile_list_sync).await?;
        Ok(Response::new(ProfileListResponse { json_result }))
    }

    async fn profile_remove(
        &self,
        request: Request<ProfileRemoveRequest>,
    ) -> Result<Response<ProfileRemoveResponse>, Status> {
        let req = request.into_inner();
        let message = run_blocking(move || profile::nix_profile_remove_sync(req.index)).await?;
        Ok(Response::new(ProfileRemoveResponse { message }))
    }

    async fn profile_upgrade(
        &self,
        request: Request<ProfileUpgradeRequest>,
    ) -> Result<Response<ProfileUpgradeResponse>, Status> {
        let req = request.into_inner();
        let message = run_blocking(move || profile::nix_profile_upgrade_sync(req.index)).await?;
        Ok(Response::new(ProfileUpgradeResponse { message }))
    }

    async fn profile_history(
        &self,
        _request: Request<ProfileHistoryRequest>,
    ) -> Result<Response<ProfileHistoryResponse>, Status> {
        let result = run_blocking(profile::nix_profile_history_sync).await?;
        Ok(Response::new(ProfileHistoryResponse { result }))
    }

    async fn profile_rollback(
        &self,
        _request: Request<ProfileRollbackRequest>,
    ) -> Result<Response<ProfileRollbackResponse>, Status> {
        let message = run_blocking(profile::nix_profile_rollback_sync).await?;
        Ok(Response::new(ProfileRollbackResponse { message }))
    }

    async fn store_gc(
        &self,
        request: Request<StoreGcRequest>,
    ) -> Result<Response<StoreGcResponse>, Status> {
        let req = request.into_inner();
        let result = run_blocking(move || store::nix_store_gc_sync(req.dry_run)).await?;
        Ok(Response::new(StoreGcResponse { result }))
    }

    async fn store_optimise(
        &self,
        _request: Request<StoreOptimiseRequest>,
    ) -> Result<Response<StoreOptimiseResponse>, Status> {
        let result = run_blocking(store::nix_store_optimise_sync).await?;
        Ok(Response::new(StoreOptimiseResponse { result }))
    }

    async fn store_info(
        &self,
        _request: Request<StoreInfoRequest>,
    ) -> Result<Response<StoreInfoResponse>, Status> {
        let result = run_blocking(store::nix_store_info_sync).await?;
        Ok(Response::new(StoreInfoResponse { result }))
    }

    async fn store_stats(
        &self,
        _request: Request<StoreStatsRequest>,
    ) -> Result<Response<StoreStatsResponse>, Status> {
        let json_result = run_blocking(store::nix_store_stats_sync).await?;
        Ok(Response::new(StoreStatsResponse { json_result }))
    }

    async fn store_gc_roots(
        &self,
        _request: Request<StoreGcRootsRequest>,
    ) -> Result<Response<StoreGcRootsResponse>, Status> {
        let json_result = run_blocking(store::nix_store_gc_roots_sync).await?;
        Ok(Response::new(StoreGcRootsResponse { json_result }))
    }

    async fn load_config(
        &self,
        _request: Request<LoadConfigRequest>,
    ) -> Result<Response<LoadConfigResponse>, Status> {
        let json_result = run_blocking(config::load_config_sync).await?;
        Ok(Response::new(LoadConfigResponse { json_result }))
    }

    async fn save_config(
        &self,
        request: Request<SaveConfigRequest>,
    ) -> Result<Response<SaveConfigResponse>, Status> {
        let req = request.into_inner();
        let message = run_blocking(move || config::save_config_sync(&req.config_json)).await?;
        Ok(Response::new(SaveConfigResponse { message }))
    }
}

pub async fn start_grpc_server() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let addr = "[::1]:50051".parse()?;
    let incoming = tonic::transport::server::TcpIncoming::bind(addr)
        .map_err(|e| format!("failed to bind {}: {}", addr, e))?
        .with_nodelay(Some(true));
    let service = NixDashboardService::default();

    tonic::transport::Server::builder()
        .add_service(NixDashboardServer::new(service))
        .serve_with_incoming(incoming)
        .await?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tonic::Code;

    #[test]
    fn maps_nix_errors_to_expected_grpc_codes() {
        let invalid = nix_status(NixError::invalid_argument("bad field"));
        assert_eq!(invalid.code(), Code::InvalidArgument);
        assert_eq!(invalid.message(), "bad field");

        let internal = nix_status(NixError::Command("process crashed".to_owned()));
        assert_eq!(internal.code(), Code::Internal);
        assert_eq!(internal.message(), "process crashed");
    }

    #[test]
    fn rpcs_return_invalid_argument_for_malformed_requests() {
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .build()
            .unwrap();
        runtime.block_on(async {
            let service = NixDashboardService::default();

            for bad_config in [
                "{malformed-json",
                r#"{"unknownKey": 1}"#,
                "{\"systemArchitecture\": \"x86_64\\u0000\"}",
            ] {
                let err = service
                    .save_config(Request::new(SaveConfigRequest {
                        config_json: bad_config.to_owned(),
                    }))
                    .await
                    .unwrap_err();
                assert_eq!(err.code(), Code::InvalidArgument, "{bad_config}");
            }

            let err = service
                .search(Request::new(SearchRequest {
                    query: "   ".to_owned(),
                    system: "x86_64-linux".to_owned(),
                }))
                .await
                .unwrap_err();
            assert_eq!(err.code(), Code::InvalidArgument);

            let err = service
                .search(Request::new(SearchRequest {
                    query: "hello".to_owned(),
                    system: "invalid system".to_owned(),
                }))
                .await
                .unwrap_err();
            assert_eq!(err.code(), Code::InvalidArgument);

            let err = service
                .get_package_detail(Request::new(PackageDetailRequest {
                    package_key: "packages.x86_64-linux".to_owned(),
                }))
                .await
                .unwrap_err();
            assert_eq!(err.code(), Code::InvalidArgument);

            let err = service
                .get_package_dependencies(Request::new(PackageDependenciesRequest {
                    package_key: "packages.unknown.hello".to_owned(),
                }))
                .await
                .unwrap_err();
            assert_eq!(err.code(), Code::InvalidArgument);
        });
    }
}
