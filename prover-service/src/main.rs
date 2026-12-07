use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use prover_service::{
    api::{build_router, AppState},
    verifier::{
        generate_valid_groth16_fixture, HeaderProofRequest, KnightHalo2PairingBackend,
        PairingVerifierBackend,
    },
};
use std::{fs, net::SocketAddr, path::PathBuf, sync::Arc};
use tracing_subscriber::EnvFilter;

#[derive(Parser)]
#[command(
    name = "prover-service",
    version,
    about = "knight-bridge witness-assisted BN254 Halo2 pairing verifier CLI and HTTP service"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Verify an Ethereum Beacon header Groth16 proof via halo2-ecc and sign Midnight attestation
    VerifyEthHeader {
        /// Path to JSON HeaderProofRequest fixture
        #[arg(long, default_value = "sample.json")]
        input: PathBuf,
        /// Also execute full KZG SHPLONK keygen + create_proof + verify_proof
        #[arg(long, default_value_t = false)]
        shplonk: bool,
    },
    /// Generate a mathematically valid BN254 Groth16 HeaderProofRequest JSON fixture
    GenerateSample {
        #[arg(long, default_value_t = 21_345_678)]
        block_number: u64,
        #[arg(
            long,
            default_value = "0x198a99904b8b85cc99edffc680a7f70fda81729ea136cceecd24297f0c5874e2"
        )]
        state_root: String,
        #[arg(long, default_value = "sample.json")]
        output: PathBuf,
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

    match cli.command {
        Commands::VerifyEthHeader { input, shplonk } => {
            let backend: Arc<dyn PairingVerifierBackend> =
                Arc::new(KnightHalo2PairingBackend { run_shplonk: shplonk });
            let raw = fs::read_to_string(&input)
                .with_context(|| format!("failed to read {}", input.display()))?;
            let req: HeaderProofRequest =
                serde_json::from_str(&raw).context("failed to parse HeaderProofRequest JSON")?;
            let outcome = backend.verify_with_hints(&req)?;
            println!("{}", serde_json::to_string_pretty(&outcome)?);
        }
        Commands::GenerateSample {
            block_number,
            state_root,
            output,
        } => {
            let req = generate_valid_groth16_fixture(block_number, &state_root)?;
            fs::write(&output, serde_json::to_string_pretty(&req)?)
                .with_context(|| format!("failed to write {}", output.display()))?;
            println!("Wrote valid BN254 Groth16 HeaderProofRequest to {}", output.display());
        }
        Commands::Serve { addr } => {
            let backend: Arc<dyn PairingVerifierBackend> =
                Arc::new(KnightHalo2PairingBackend::default());
            let app = build_router(AppState { backend });
            tracing::info!("knight-bridge prover-service listening on http://{}", addr);
            let listener = tokio::net::TcpListener::bind(addr).await?;
            axum::serve(listener, app).await?;
        }
    }

    Ok(())
}
