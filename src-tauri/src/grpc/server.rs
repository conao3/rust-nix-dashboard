use std::{
    future::Future,
    io,
    net::{Ipv4Addr, Ipv6Addr, SocketAddr},
    sync::Arc,
    time::Duration,
};

use ::nix::errno::Errno;
use tokio::sync::Semaphore;
use tonic::{
    transport::{server::TcpIncoming, Server},
    Request, Response, Status,
};

use super::proto::nix_dashboard_server::{NixDashboard, NixDashboardServer};
use super::proto::*;
use crate::nix::{
    config,
    process::NixError,
    profile::{self, UpgradeTarget},
    search, store,
};

const PORT: u16 = 50051;
const MAX_CONCURRENT_OPERATIONS: usize = 4;
const MAX_CONNECTION_STREAMS: u32 = 16;
const MAX_REQUEST_BYTES: usize = 256 * 1024;
const KEEPALIVE_INTERVAL: Duration = Duration::from_secs(30);

pub(crate) fn nix_status(error: NixError) -> Status {
    match error {
        NixError::InvalidArgument(message) => Status::invalid_argument(message),
        NixError::Command(message) => Status::internal(message),
        NixError::Timeout(message) => Status::deadline_exceeded(message),
        NixError::OutputLimit(message) => Status::resource_exhausted(message),
    }
}

fn upgrade_target(
    target: Option<profile_upgrade_request::Target>,
) -> Result<UpgradeTarget, NixError> {
    use profile_upgrade_request::Target;

    match target {
        Some(Target::Element(element)) => Ok(UpgradeTarget::Element(element)),
        Some(Target::All(true)) => Ok(UpgradeTarget::All),
        Some(Target::All(false)) | None => Err(NixError::invalid_argument(
            "Set element to one profile element, or all to true.",
        )),
    }
}

#[derive(Debug)]
pub struct NixDashboardService {
    operations: Arc<Semaphore>,
}

impl Default for NixDashboardService {
    fn default() -> Self {
        Self {
            operations: Arc::new(Semaphore::new(MAX_CONCURRENT_OPERATIONS)),
        }
    }
}

impl NixDashboardService {
    /// Runs one operation, or rejects it at once while the server is busy.
    async fn limited<T>(
        &self,
        operation: impl Future<Output = Result<T, NixError>>,
    ) -> Result<T, Status> {
        let _permit = self.operations.try_acquire().map_err(|_| {
            Status::resource_exhausted(format!(
                "The server already runs {MAX_CONCURRENT_OPERATIONS} operations. Try again later."
            ))
        })?;
        operation.await.map_err(nix_status)
    }
}

#[tonic::async_trait]
impl NixDashboard for NixDashboardService {
    async fn search(
        &self,
        request: Request<SearchRequest>,
    ) -> Result<Response<SearchResponse>, Status> {
        let req = request.into_inner();
        let json_result = self
            .limited(search::nix_search(&req.query, &req.system))
            .await?;
        Ok(Response::new(SearchResponse { json_result }))
    }

    async fn get_package_detail(
        &self,
        request: Request<PackageDetailRequest>,
    ) -> Result<Response<PackageDetailResponse>, Status> {
        let req = request.into_inner();
        let json_result = self
            .limited(search::nix_package_detail(&req.package_key))
            .await?;
        Ok(Response::new(PackageDetailResponse { json_result }))
    }

    async fn get_package_dependencies(
        &self,
        request: Request<PackageDependenciesRequest>,
    ) -> Result<Response<PackageDependenciesResponse>, Status> {
        let req = request.into_inner();
        let json_result = self
            .limited(search::nix_package_dependencies(&req.package_key))
            .await?;
        Ok(Response::new(PackageDependenciesResponse { json_result }))
    }

    async fn profile_list(
        &self,
        _request: Request<ProfileListRequest>,
    ) -> Result<Response<ProfileListResponse>, Status> {
        let json_result = self.limited(profile::nix_profile_list()).await?;
        Ok(Response::new(ProfileListResponse { json_result }))
    }

    async fn profile_remove(
        &self,
        request: Request<ProfileRemoveRequest>,
    ) -> Result<Response<ProfileRemoveResponse>, Status> {
        let req = request.into_inner();
        let message = self
            .limited(profile::nix_profile_remove(&req.element))
            .await?;
        Ok(Response::new(ProfileRemoveResponse { message }))
    }

    async fn profile_upgrade(
        &self,
        request: Request<ProfileUpgradeRequest>,
    ) -> Result<Response<ProfileUpgradeResponse>, Status> {
        let req = request.into_inner();
        let target = upgrade_target(req.target).map_err(nix_status)?;
        let message = self.limited(profile::nix_profile_upgrade(&target)).await?;
        Ok(Response::new(ProfileUpgradeResponse { message }))
    }

    async fn profile_history(
        &self,
        _request: Request<ProfileHistoryRequest>,
    ) -> Result<Response<ProfileHistoryResponse>, Status> {
        let result = self.limited(profile::nix_profile_history()).await?;
        Ok(Response::new(ProfileHistoryResponse { result }))
    }

    async fn profile_rollback(
        &self,
        _request: Request<ProfileRollbackRequest>,
    ) -> Result<Response<ProfileRollbackResponse>, Status> {
        let message = self.limited(profile::nix_profile_rollback()).await?;
        Ok(Response::new(ProfileRollbackResponse { message }))
    }

    async fn store_gc(
        &self,
        request: Request<StoreGcRequest>,
    ) -> Result<Response<StoreGcResponse>, Status> {
        let req = request.into_inner();
        let result = self.limited(store::nix_store_gc(req.dry_run)).await?;
        Ok(Response::new(StoreGcResponse { result }))
    }

    async fn store_optimise(
        &self,
        _request: Request<StoreOptimiseRequest>,
    ) -> Result<Response<StoreOptimiseResponse>, Status> {
        let result = self.limited(store::nix_store_optimise()).await?;
        Ok(Response::new(StoreOptimiseResponse { result }))
    }

    async fn store_info(
        &self,
        _request: Request<StoreInfoRequest>,
    ) -> Result<Response<StoreInfoResponse>, Status> {
        let result = self.limited(store::nix_store_info()).await?;
        Ok(Response::new(StoreInfoResponse { result }))
    }

    async fn store_stats(
        &self,
        _request: Request<StoreStatsRequest>,
    ) -> Result<Response<StoreStatsResponse>, Status> {
        let json_result = self.limited(store::nix_store_stats()).await?;
        Ok(Response::new(StoreStatsResponse { json_result }))
    }

    async fn store_gc_roots(
        &self,
        _request: Request<StoreGcRootsRequest>,
    ) -> Result<Response<StoreGcRootsResponse>, Status> {
        let json_result = self.limited(store::nix_store_gc_roots()).await?;
        Ok(Response::new(StoreGcRootsResponse { json_result }))
    }

    async fn load_config(
        &self,
        _request: Request<LoadConfigRequest>,
    ) -> Result<Response<LoadConfigResponse>, Status> {
        let json_result = self.limited(config::load_config()).await?;
        Ok(Response::new(LoadConfigResponse { json_result }))
    }

    async fn save_config(
        &self,
        request: Request<SaveConfigRequest>,
    ) -> Result<Response<SaveConfigResponse>, Status> {
        let req = request.into_inner();
        let message = self.limited(config::save_config(req.config_json)).await?;
        Ok(Response::new(SaveConfigResponse { message }))
    }
}

/// Binds the IPv6 loopback, or the IPv4 one on hosts without IPv6. Any other
/// failure, such as a port already in use, is reported instead of moving the
/// server to an address that clients do not expect.
fn bind_loopback(port: u16) -> io::Result<TcpIncoming> {
    let ipv6 = SocketAddr::from((Ipv6Addr::LOCALHOST, port));
    let ipv4 = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    match TcpIncoming::bind(ipv6) {
        Err(error) if ipv6_unavailable(&error) => {
            TcpIncoming::bind(ipv4).map_err(|error| bind_error(ipv4, error))
        }
        result => result.map_err(|error| bind_error(ipv6, error)),
    }
}

fn bind_error(address: SocketAddr, error: io::Error) -> io::Error {
    io::Error::new(error.kind(), format!("failed to bind {address}: {error}"))
}

fn ipv6_unavailable(error: &io::Error) -> bool {
    error.kind() == io::ErrorKind::AddrNotAvailable
        || error.raw_os_error() == Some(Errno::EAFNOSUPPORT as i32)
}

async fn serve(
    incoming: TcpIncoming,
    shutdown: impl Future<Output = ()>,
) -> Result<(), tonic::transport::Error> {
    let service = NixDashboardServer::new(NixDashboardService::default())
        .max_decoding_message_size(MAX_REQUEST_BYTES);
    Server::builder()
        .max_concurrent_streams(MAX_CONNECTION_STREAMS)
        .http2_keepalive_interval(Some(KEEPALIVE_INTERVAL))
        .add_service(service)
        .serve_with_incoming_shutdown(incoming.with_nodelay(Some(true)), shutdown)
        .await
}

/// Serves until `shutdown` completes, then waits for the running requests.
pub async fn start_grpc_server(
    shutdown: impl Future<Output = ()>,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let incoming = bind_loopback(PORT)?;
    eprintln!("gRPC server listening on {}", incoming.local_addr()?);
    serve(incoming, shutdown).await?;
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

        let timeout = nix_status(NixError::Timeout("too slow".to_owned()));
        assert_eq!(timeout.code(), Code::DeadlineExceeded);
        let oversized = nix_status(NixError::OutputLimit("too long".to_owned()));
        assert_eq!(oversized.code(), Code::ResourceExhausted);
    }

    #[test]
    fn rpcs_return_invalid_argument_for_malformed_requests() {
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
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

            let err = service
                .profile_remove(Request::new(ProfileRemoveRequest::default()))
                .await
                .unwrap_err();
            assert_eq!(err.code(), Code::InvalidArgument);

            for target in [
                None,
                Some(profile_upgrade_request::Target::All(false)),
                Some(profile_upgrade_request::Target::Element(String::new())),
            ] {
                let err = service
                    .profile_upgrade(Request::new(ProfileUpgradeRequest { target }))
                    .await
                    .unwrap_err();
                assert_eq!(err.code(), Code::InvalidArgument);
            }
        });
    }

    #[tokio::test]
    async fn rejects_operations_beyond_the_concurrency_limit() {
        let service = NixDashboardService::default();
        let running = service
            .operations
            .acquire_many(MAX_CONCURRENT_OPERATIONS as u32)
            .await
            .unwrap();
        let err = service.limited(async { Ok(()) }).await.unwrap_err();
        assert_eq!(err.code(), Code::ResourceExhausted);

        drop(running);
        assert!(service.limited(async { Ok(()) }).await.is_ok());
    }

    #[tokio::test]
    async fn serves_on_loopback_until_shutdown() {
        let incoming = bind_loopback(0).unwrap();
        let address = incoming.local_addr().unwrap();
        assert!(address.ip().is_loopback());

        let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
        let server = tokio::spawn(serve(incoming, async {
            let _ = stopped.await;
        }));
        assert!(std::net::TcpStream::connect(address).is_ok());
        let occupied = bind_loopback(address.port()).unwrap_err();
        assert_eq!(occupied.kind(), io::ErrorKind::AddrInUse);

        stop.send(()).unwrap();
        tokio::time::timeout(Duration::from_secs(30), server)
            .await
            .expect("server did not stop")
            .unwrap()
            .unwrap();
    }

    #[test]
    fn only_a_missing_ipv6_loopback_falls_back_to_ipv4() {
        assert!(ipv6_unavailable(&io::ErrorKind::AddrNotAvailable.into()));
        assert!(ipv6_unavailable(&io::Error::from_raw_os_error(
            Errno::EAFNOSUPPORT as i32
        )));
        assert!(!ipv6_unavailable(&io::ErrorKind::AddrInUse.into()));
        assert!(!ipv6_unavailable(&io::ErrorKind::PermissionDenied.into()));
    }
}
