use crate::verifier::{
    generate_fresh_groth16_fixture, halo2_benchmark_comparison, load_attester_signing_key,
    signing_key_to_point_json, BenchmarkComparison, HeaderProofRequest, PairingVerifierBackend,
    Secp256k1PointJson, VerificationOutcome,
};
use axum::{
    extract::State,
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AttesterKeyResponse {
    attester_public_key: Secp256k1PointJson,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GenerateProofRequest {
    block_number: u64,
    state_root: String,
    sync_committee_slot: Option<u64>,
    bls12_381_sync_committee_root: Option<String>,
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/api/attester-key", get(get_attester_key))
        .route("/api/generate-header-proof", post(generate_header_proof))
        .route("/api/verify-pairing", post(verify_pairing))
        .route("/api/benchmarks", get(get_benchmarks))
        .with_state(state)
        .layer(CorsLayer::permissive())
}

async fn health() -> impl IntoResponse {
    Json(serde_json::json!({
        "status": "ok",
        "service": "knight-bridge-prover-service",
        "backend": "knight-halo2-ecc-pairing-verifier"
    }))
}

async fn get_attester_key() -> Result<Json<AttesterKeyResponse>, (StatusCode, Json<ErrorBody>)> {
    let sk = load_attester_signing_key().map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorBody {
                error: e.to_string(),
            }),
        )
    })?;
    Ok(Json(AttesterKeyResponse {
        attester_public_key: signing_key_to_point_json(&sk),
    }))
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

async fn generate_header_proof(
    Json(req): Json<GenerateProofRequest>,
) -> Result<Json<HeaderProofRequest>, (StatusCode, Json<ErrorBody>)> {
    match generate_fresh_groth16_fixture(
        req.block_number,
        &req.state_root,
        req.sync_committee_slot,
        req.bls12_381_sync_committee_root,
    ) {
        Ok(payload) => Ok(Json(payload)),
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
