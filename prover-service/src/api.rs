use crate::verifier::{
    halo2_benchmark_comparison, BenchmarkComparison, HeaderProofRequest, PairingVerifierBackend,
    VerificationOutcome,
};
use axum::{
    extract::State,
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Serialize;
use std::sync::Arc;
use tower_http::cors::CorsLayer;

#[derive(Clone)]
pub struct AppState {
    pub backend: Arc<dyn PairingVerifierBackend>,
}

#[derive(Serialize)]
struct ErrorBody {
    error: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BenchmarksResponse {
    comparison: BenchmarkComparison,
    sample_payload: HeaderProofRequest,
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/api/verify-pairing", post(verify_pairing))
        .route("/api/benchmarks", get(get_benchmarks))
        .with_state(state)
        .layer(CorsLayer::permissive())
}

async fn health() -> impl IntoResponse {
    Json(serde_json::json!({ "status": "ok", "service": "knight-bridge-prover-service" }))
}

async fn verify_pairing(
    State(state): State<AppState>,
    Json(req): Json<HeaderProofRequest>,
) -> Result<Json<VerificationOutcome>, (StatusCode, Json<ErrorBody>)> {
    match state.backend.verify_with_hints(&req) {
        Ok(outcome) => Ok(Json(outcome)),
        Err(err) => Err((
            StatusCode::BAD_REQUEST,
            Json(ErrorBody {
                error: err.to_string(),
            }),
        )),
    }
}

async fn get_benchmarks() -> Json<BenchmarksResponse> {
    let sample_payload: HeaderProofRequest =
        serde_json::from_str(include_str!("../sample.json")).expect("valid sample.json");
    Json(BenchmarksResponse {
        comparison: halo2_benchmark_comparison(),
        sample_payload,
    })
}
