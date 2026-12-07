use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use prover_service::{
    api::{build_router, AppState},
    verifier::{HeaderProofRequest, PairingVerifierBackend, WitnessAssistedSampleBackend},
};
use std::{fs, net::SocketAddr, path::PathBuf, sync::Arc};
use tracing_subscriber::EnvFilter;

#[derive(Parser)]
#[command(
    name = "prover-service",
    version,
    about = "knight-bridge witness-assisted BN254 pairing verifier CLI and HTTP service"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Verify an Ethereum Beacon header proof fixture and emit attestation commitment
    VerifyEthHeader {
        /// Path to JSON HeaderProofRequest fixture
        #[arg(long, default_value = "sample.json")]
        input: PathBuf,
    },
    /// Run the Axum HTTP API server (`POST /api/verify-pairing`, `GET /api/benchmarks`)
    Serve {
        #[arg(long, default_value = "127.0.0.1:3001")]
        addr: SocketAddr,
    },
}

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env().add_directive("info".parse()?))
        .init();

    let cli = Cli::parse();
    let backend: Arc<dyn PairingVerifierBackend> = Arc::new(WitnessAssistedSampleBackend);

    match cli.command {
        Commands::VerifyEthHeader { input } => {
            let raw = fs::read_to_string(&input)
                .with_context(|| format!("failed to read {}", input.display()))?;
            let req: HeaderProofRequest =
                serde_json::from_str(&raw).context("failed to parse HeaderProofRequest JSON")?;
            let outcome = backend.verify_with_hints(&req)?;
            println!("{}", serde_json::to_string_pretty(&outcome)?);
        }
        Commands::Serve { addr } => {
            let app = build_router(AppState { backend });
            tracing::info!("knight-bridge prover-service listening on http://{}", addr);
            let listener = tokio::net::TcpListener::bind(addr).await?;
            axum::serve(listener, app).await?;
        }
    }

    Ok(())
}
