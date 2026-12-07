# knight-bridge

Ethereum Beacon Chain -> Midnight Network Preprod (Ledger 9) privacy-preserving state bridge powered by witness-assisted Halo2 BN254 pairing verification (`halo2-ecc`) and Midnight Compact `0.37.0` smart contracts.

## Architecture

1. **`prover-service/`** (Rust, Axum + Tokio + Clap + `halo2-base` / `halo2-ecc` + `k256`)
   - Implements `KnightHalo2PairingBackend` (`src/verifier.rs` & `src/halo2_pairing.rs`) on top of `PairingVerifierBackend`.
   - Executes a real 2-phase witness-assisted 4-pair BN254 Groth16 pairing circuit (`KnightGroth16PairingCircuit`, combining dynamic `pi_b` with `G2[r]` subgroup checks and precomputed Fixed-G2 VK lines `beta, gamma, delta`), checks native 4-pairing validity, computes `attestationCommitment = sha256(blockNumber || stateRoot || vkHash)`, and signs `keccak256(HeaderAttestationMessage)` with a secp256k1 attester key (`PROVER_ATTESTER_SK`).
   - CLI:
     - `cargo run -- generate-sample --output sample.json`
     - `cargo run -- verify-eth-header --input sample.json` (add `--shplonk` for full KZG SHPLONK `create_proof` + `verify_proof`)
   - HTTP API: `cargo run -- serve --addr 127.0.0.1:3001` (`POST /api/verify-pairing`, `GET /api/benchmarks`, `GET /api/attester-key`, `GET /health`)

2. **`contract/`** (Midnight Compact `0.37.0` / Ledger 9)
   - `src/eth_bridge.compact` anchors `sealed ledger proverAttesterPublicKey: Secp256k1Point` in its constructor and exports:
     - `updateEthHeader(blockNumber, stateRoot, attestationDigest, attesterSignature)` — rejects stale, duplicate, or any header not signed by `proverAttesterPublicKey` (`secp256k1EcdsaVerify` over `keccak256(HeaderAttestationMessage)`).
     - `claimPrivateCredential(blockNumber, merkleProofWitness, secretSaltWitness)` — private depth-4 `persistentHash` Merkle inclusion proof + unlinkable nullifier.
     - `isNullifierSpent(nullifier)` — read-only nullifier check.
   - Includes `src/merkle.ts`, Ledger 9 simulator (`src/simulator.ts`), Vitest suite (`test/eth_bridge.test.ts`), and `scripts/deploy-preprod.ts`.

3. **`relayer-and-ui/`** (Express DUST Sponsor Relayer + React/Vite/Tailwind UI)
   - Sponsored relay endpoints (`POST /api/relay/header`, `POST /api/relay/claim`, `GET /api/ledger/state`) supporting live Midnight Preprod (`SPONSOR_SEED` + `CONTRACT_ADDRESS` + proof server `http://localhost:6300`) and local Compact simulator fallback.
   - Dark-mode 2-tab UI showing live Halo2 circuit cells, secp256k1 attester signature verification, DUST-sponsored submission, and Public Verify ledger inspection.

## Halo2 Pairing Benchmarks (`88x3` limbs, `lookup_bits = 14`)

| Strategy | Advice Cells | Lookup Cells | Total Cells | SHPLONK / Circuit Time |
| :--- | :--- | :--- | :--- | :--- |
| Witness-Assisted Fixed-G2 2-Pair ($k=16$) | 831,918 | 164,453 | 996,371 | 28.92s SHPLONK prove (12.86ms verify, 6,240 B) |
| Witness-Assisted 4-Pair Groth16 Single-Step ($k=17$) | 1,797,412 | 339,305 | 2,136,717 | 4.08x fewer cells than regular 4-pair `PairingChip` (1.98x faster MockProver) |
| Regular 4-Pair Groth16 `PairingChip` ($k=18$) | 7,633,192 | 1,089,244 | 8,722,436 | Apples-to-apples 4-pair baseline (`28.86s` MockProver) |
| Witness-Assisted Dynamic-G2 2-Pair ($k=17$) | 2,252,058 | 413,741 | 2,665,799 | 86.11s SHPLONK prove (11.39ms verify, 7,392 B) |
| Naive Standard `PairingChip` 2-Pair ($k=17$) | 5,030,394 | 685,708 | 5,716,102 | 164.05s SHPLONK prove (20.74ms verify, 15,264 B) |

## Honest Limits & Roadmap

- **Trust Boundary Today (Cryptographic Attestation vs. On-Chain Recursion):** `prover-service` executes the BN254 Groth16 pairing inside our modified `halo2-ecc` circuit (`KnightHalo2PairingBackend`) off-chain and signs the `keccak256(HeaderAttestationMessage)` payload with a dedicated secp256k1 attester key. `eth_bridge.compact` pins that attester public key as `sealed ledger proverAttesterPublicKey` at deployment and verifies the ECDSA signature in-circuit via `secp256k1EcdsaVerify` so unauthorized relayers cannot forge `stateRoot` updates. However, Midnight Compact itself does not yet verify the outer BN254 Halo2 SHPLONK proof directly on-chain.
- **Q1 2027 Milestone:** Native in-circuit recursive Halo2 / BN254 verification inside Midnight Compact (eliminating the secp256k1 attester key assumption completely).
- **Beacon Sync Committee Scope:** `prover-service` accepts a Groth16 BN254 proof bound to `sha256(blockNumber || stateRoot)` and provides a valid BN254 Groth16 generator fixture (`sample.json`); wiring live Ethereum Beacon BLS12-381 sync-committee outer aggregation proofs from an Ethereum RPC node is left for live mainnet/sepolia prover integration.

## Preprod Deployment Checklist (Ledger 9)

```bash
# 1. Start local Midnight proof server
docker run -d -p 6300:6300 midnightntwrk/proof-server:9.0.2

# 2. Deploy contract with sealed attester public key
export SPONSOR_SEED="<your-funded-preprod-64-hex-seed>"
export PROVER_ATTESTER_SK="<your-attester-64-hex-key>"
cd contract && npx tsx scripts/deploy-preprod.ts

# 3. Record live Preprod artifacts after deploy + test relay
# - Preprod Contract Address: <pending live deploy>
# - Header Update Tx (preprod.midnightexplorer.com): <pending live deploy>
# - Private Credential Claim Tx (preprod.midnightexplorer.com): <pending live deploy>
```

## Quickstart

```bash
# 1. Rust prover-service (real halo2-ecc 4-pair pairing + secp256k1 signing)
cd prover-service && cargo test --offline && cargo run --offline -- verify-eth-header --input sample.json

# 2. Compact contract + simulator
cd ../contract && npm install && npm test && npx tsc --noEmit

# 3. Relayer + UI
cd ../relayer-and-ui && npm install && npm test && npm run typecheck && npm run build:ui
```
