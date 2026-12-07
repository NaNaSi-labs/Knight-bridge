# knight-bridge

Ethereum Beacon Chain -> Midnight Network Preprod (Ledger 9) privacy-preserving state bridge powered by witness-assisted Halo2 BN254 pairing verification and Midnight Compact smart contracts.

## Architecture

1. **`prover-service/`** (Rust, Axum + Tokio + Clap)
   - Exposes `PairingVerifierBackend` (`src/verifier.rs`) ready to drop in modified `halo2-ecc` (`ProvingFixedPairingChip` / `ProvingPairingChip`) verification inside `verify_with_hints()`.
   - CLI: `cargo run -- verify-eth-header --input sample.json`
   - HTTP API: `cargo run -- serve --addr 127.0.0.1:3001` (`POST /api/verify-pairing`, `GET /api/benchmarks`, `GET /health`)
   - Outputs deterministic attestation commitments `sha256(blockNumber || stateRoot || vkHash)`.

2. **`contract/`** (Midnight Compact `0.37.0` / Ledger 9)
   - `src/eth_bridge.compact` exports:
     - `updateEthHeader(blockNumber, stateRoot, attestationDigest)`
     - `claimPrivateCredential(blockNumber, merkleProofWitness, secretSaltWitness)`
     - `isNullifierSpent(nullifier)`
   - Includes depth-4 Compact `persistentHash` Merkle utilities (`src/merkle.ts`), local Ledger 9 simulator (`src/simulator.ts`), Vitest suite (`test/eth_bridge.test.ts`), and `scripts/deploy-preprod.ts`.

3. **`relayer-and-ui/`** (Express DUST Sponsor Relayer + React/Vite/Tailwind UI)
   - Sponsored relay endpoints (`POST /api/relay/header`, `POST /api/relay/claim`, `GET /api/ledger/state`) supporting live Midnight Preprod (`SPONSOR_SEED` + `CONTRACT_ADDRESS` + proof server `http://localhost:6300`) and local Compact simulator fallback.
   - Dark-mode UI with Tab 1 ("Relay Eth Consensus") and Tab 2 ("Private Credential Claim" + Public Verify inspector).

## Halo2 Pairing Benchmarks (`88x3` limbs, `lookup_bits = 14`)

| Strategy | Advice Cells | Lookup Cells | Total Cells | SHPLONK Prove | Verify | Proof Size |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Witness-Assisted Fixed-G2 ($k=16$) | 831,918 | 164,453 | 996,371 | 28.92s | 12.86ms | 6,240 B |
| Witness-Assisted Dynamic-G2 ($k=17$) | 2,252,058 | 413,741 | 2,665,799 | 86.11s | 11.39ms | 7,392 B |
| Naive Standard `PairingChip` ($k=17$) | 5,030,394 | 685,708 | 5,716,102 | 164.05s | 20.74ms | 15,264 B |

## Quickstart

```bash
# 1. Rust prover-service
cd prover-service && cargo test && cargo run -- verify-eth-header --input sample.json

# 2. Compact contract
cd ../contract && npm install && npm run compile && npm test

# 3. Relayer + UI
cd ../relayer-and-ui && npm install && npm test && npm run build:ui
```
