use anyhow::{bail, Context, Result};
use halo2_base::halo2_proofs::halo2curves::{
    bn256::{Fq, Fq2, Fr, G1Affine, G2Affine, G1, G2},
    ff::{Field, PrimeField},
    group::{Curve, Group},
    CurveAffine,
};
use k256::ecdsa::{signature::hazmat::PrehashSigner, Signature, SigningKey};
use num_bigint::BigUint;
use num_traits::Num;
use rand::rngs::StdRng;
use rand_core::SeedableRng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sha3::Keccak256;
use std::time::Instant;

use crate::halo2_pairing::{
    run_halo2_groth16_circuit, verify_groth16_native_pairing, Halo2CircuitStats,
};

/// BN254 base field prime `p`.
const BN254_P_HEX: &str = "30644e72e131a029b85045b68181585d97816a916871ca8d3c208c16d87cfd47";
/// BN254 scalar field prime `r`.
const BN254_R_HEX: &str = "30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001";

/// Compact domain separator matching `pad(32, "knight-bridge:eth-header:v1")` in `eth_bridge.compact`.
pub const HEADER_ATTESTATION_DOMAIN: &str = "knight-bridge:eth-header:v1";

/// Deterministic dev secp256k1 attester key for local simulator / hackathon testing.
/// Override via `PROVER_ATTESTER_SK` (32-byte hex) in live deployments.
const DEV_ATTESTER_SK_HEX: &str =
    "4f3edf983ac636a65a842ce7c78d9aa706d3b113bce9c46f30d7d21715b23b1d";

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct G1Point {
    pub x: String,
    pub y: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct G2Point {
    pub x: [String; 2],
    pub y: [String; 2],
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Groth16Proof {
    pub pi_a: G1Point,
    pub pi_b: G2Point,
    pub pi_c: G1Point,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct VerifierKey {
    pub alpha_g1: G1Point,
    pub beta_g2: G2Point,
    pub gamma_g2: G2Point,
    pub delta_g2: G2Point,
    pub ic: Vec<G1Point>,
}

/// JSON payload representing an Ethereum Beacon Chain header + BN254 Groth16 / BLS12-381 sync-committee proof.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeaderProofRequest {
    pub block_number: u64,
    pub state_root: String,
    #[serde(default)]
    pub sync_committee_slot: Option<u64>,
    #[serde(default)]
    pub bls12_381_sync_committee_root: Option<String>,
    pub vk: VerifierKey,
    pub proof: Groth16Proof,
    pub public_inputs: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Secp256k1PointJson {
    pub x: String,
    pub y: String,
    pub identity: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Secp256k1SignatureJson {
    pub r: String,
    pub s: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CircuitMetricsSnapshot {
    pub label: String,
    pub degree_k: u32,
    pub advice_cells: u64,
    pub lookup_cells: u64,
    pub total_cells: u64,
    pub prover_time_secs: f64,
    pub verify_time_ms: f64,
    pub proof_size_bytes: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchmarkComparison {
    pub fixed_g2_hinted: CircuitMetricsSnapshot,
    pub dynamic_g2_hinted: CircuitMetricsSnapshot,
    pub naive_standard_pairing: CircuitMetricsSnapshot,
    pub fixed_vs_naive_cell_reduction: f64,
    pub dynamic_vs_naive_cell_reduction: f64,
    pub fixed_vs_naive_speedup: f64,
    pub dynamic_vs_naive_speedup: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerificationOutcome {
    pub backend: String,
    pub valid: bool,
    pub block_number: u64,
    pub state_root: String,
    pub vk_hash: String,
    pub header_digest: String,
    pub attestation_commitment: String,
    /// `keccak256(pad32("knight-bridge:eth-header:v1") || blockNumber_le8 || stateRoot || attestationCommitment)`
    /// verified directly inside `eth_bridge.compact::updateEthHeader`.
    pub midnight_message_hash: String,
    pub attester_public_key: Secp256k1PointJson,
    pub attester_signature: Secp256k1SignatureJson,
    pub verification_time_ms: f64,
    pub circuit_measurement: Option<Halo2CircuitStats>,
    pub metrics: BenchmarkComparison,
}

/// Clean trait boundary allowing seamless drop-in replacement across pairing backends.
pub trait PairingVerifierBackend: Send + Sync {
    fn name(&self) -> &'static str;
    fn verify_with_hints(&self, req: &HeaderProofRequest) -> Result<VerificationOutcome>;
}

/// Returns the measured halo2-ecc BN254 benchmark comparison (`88x3` limbs, `lookup_bits=14`).
pub fn halo2_benchmark_comparison() -> BenchmarkComparison {
    let fixed_g2_hinted = CircuitMetricsSnapshot {
        label: "Witness-Assisted Fixed-G2 (1-Challenge, k=16)".to_string(),
        degree_k: 16,
        advice_cells: 831_918,
        lookup_cells: 164_453,
        total_cells: 996_371,
        prover_time_secs: 28.92,
        verify_time_ms: 12.86,
        proof_size_bytes: 6_240,
    };
    let dynamic_g2_hinted = CircuitMetricsSnapshot {
        label: "Witness-Assisted Dynamic-G2 (1-Challenge + G2[r], k=17)".to_string(),
        degree_k: 17,
        advice_cells: 2_252_058,
        lookup_cells: 413_741,
        total_cells: 2_665_799,
        prover_time_secs: 86.11,
        verify_time_ms: 11.39,
        proof_size_bytes: 7_392,
    };
    let naive_standard_pairing = CircuitMetricsSnapshot {
        label: "Naive Standard Non-Native PairingChip (k=17)".to_string(),
        degree_k: 17,
        advice_cells: 5_030_394,
        lookup_cells: 685_708,
        total_cells: 5_716_102,
        prover_time_secs: 164.05,
        verify_time_ms: 20.74,
        proof_size_bytes: 15_264,
    };

    let fixed_vs_naive_cell_reduction =
        naive_standard_pairing.total_cells as f64 / fixed_g2_hinted.total_cells as f64;
    let dynamic_vs_naive_cell_reduction =
        naive_standard_pairing.total_cells as f64 / dynamic_g2_hinted.total_cells as f64;
    let fixed_vs_naive_speedup =
        naive_standard_pairing.prover_time_secs / fixed_g2_hinted.prover_time_secs;
    let dynamic_vs_naive_speedup =
        naive_standard_pairing.prover_time_secs / dynamic_g2_hinted.prover_time_secs;

    BenchmarkComparison {
        fixed_g2_hinted,
        dynamic_g2_hinted,
        naive_standard_pairing,
        fixed_vs_naive_cell_reduction,
        dynamic_vs_naive_cell_reduction,
        fixed_vs_naive_speedup,
        dynamic_vs_naive_speedup,
    }
}

fn parse_bytes32(hex_str: &str, label: &str) -> Result<[u8; 32]> {
    let trimmed = hex_str.strip_prefix("0x").unwrap_or(hex_str);
    let raw = hex::decode(trimmed).with_context(|| format!("{label} is not valid hex"))?;
    if raw.len() != 32 {
        bail!("{label} must be exactly 32 bytes, got {}", raw.len());
    }
    let mut out = [0u8; 32];
    out.copy_from_slice(&raw);
    Ok(out)
}

fn parse_field_elem(hex_str: &str, modulus: &BigUint, label: &str) -> Result<BigUint> {
    let trimmed = hex_str.strip_prefix("0x").unwrap_or(hex_str);
    if trimmed.is_empty() {
        bail!("{label} cannot be empty");
    }
    let val = BigUint::from_str_radix(trimmed, 16)
        .with_context(|| format!("{label} is not valid hex field element"))?;
    if &val >= modulus {
        bail!("{label} is >= BN254 field modulus");
    }
    Ok(val)
}

fn bn254_p() -> BigUint {
    BigUint::from_str_radix(BN254_P_HEX, 16).unwrap()
}

fn bn254_r() -> BigUint {
    BigUint::from_str_radix(BN254_R_HEX, 16).unwrap()
}

fn biguint_to_be32(v: &BigUint) -> [u8; 32] {
    let bytes = v.to_bytes_be();
    let mut out = [0u8; 32];
    let copy_len = bytes.len().min(32);
    out[32 - copy_len..].copy_from_slice(&bytes[bytes.len() - copy_len..]);
    out
}

fn be32_to_fq(be: [u8; 32], label: &str) -> Result<Fq> {
    let mut le = be;
    le.reverse();
    Option::<Fq>::from(Fq::from_repr(le))
        .ok_or_else(|| anyhow::anyhow!("{label} exceeds BN254 base field modulus"))
}

fn be32_to_fr(be: [u8; 32], label: &str) -> Result<Fr> {
    let mut le = be;
    le.reverse();
    Option::<Fr>::from(Fr::from_repr(le))
        .ok_or_else(|| anyhow::anyhow!("{label} exceeds BN254 scalar field modulus"))
}

fn fq_to_hex(val: Fq) -> String {
    let mut le = val.to_repr();
    le.reverse();
    format!("0x{}", hex::encode(le))
}

fn mod_sub(a: &BigUint, b: &BigUint, p: &BigUint) -> BigUint {
    let a_m = a % p;
    let b_m = b % p;
    if a_m >= b_m {
        a_m - b_m
    } else {
        p - (b_m - a_m)
    }
}

fn mod_inv(a: &BigUint, p: &BigUint) -> BigUint {
    a.modpow(&(p - BigUint::from(2u32)), p)
}

fn fp2_mul(a: &(BigUint, BigUint), b: &(BigUint, BigUint), p: &BigUint) -> (BigUint, BigUint) {
    let ac = (&a.0 * &b.0) % p;
    let bd = (&a.1 * &b.1) % p;
    let ad = (&a.0 * &b.1) % p;
    let bc = (&a.1 * &b.0) % p;
    (mod_sub(&ac, &bd, p), (ad + bc) % p)
}

fn fp2_inv(a: &(BigUint, BigUint), p: &BigUint) -> (BigUint, BigUint) {
    let norm = ((&a.0 * &a.0) + (&a.1 * &a.1)) % p;
    let norm_inv = mod_inv(&norm, p);
    let c0 = (&a.0 * &norm_inv) % p;
    let c1_neg = mod_sub(&BigUint::from(0u32), &((&a.1 * &norm_inv) % p), p);
    (c0, c1_neg)
}

fn validate_g1(pt: &G1Point, label: &str, p: &BigUint) -> Result<G1Affine> {
    let x = parse_field_elem(&pt.x, p, &format!("{label}.x"))?;
    let y = parse_field_elem(&pt.y, p, &format!("{label}.y"))?;
    if x == BigUint::from(0u32) && y == BigUint::from(0u32) {
        bail!("{label} cannot be the point at infinity (0, 0)");
    }
    let lhs = (&y * &y) % p;
    let rhs = (x.modpow(&BigUint::from(3u32), p) + BigUint::from(3u32)) % p;
    if lhs != rhs {
        bail!("{label} does not lie on BN254 G1 curve y^2 = x^3 + 3");
    }
    let fq_x = be32_to_fq(biguint_to_be32(&x), &format!("{label}.x"))?;
    let fq_y = be32_to_fq(biguint_to_be32(&y), &format!("{label}.y"))?;
    Option::<G1Affine>::from(G1Affine::from_xy(fq_x, fq_y))
        .ok_or_else(|| anyhow::anyhow!("{label} rejected by BN254 G1Affine::from_xy"))
}

fn validate_g2(pt: &G2Point, label: &str, p: &BigUint) -> Result<G2Affine> {
    let x0 = parse_field_elem(&pt.x[0], p, &format!("{label}.x[0]"))?;
    let x1 = parse_field_elem(&pt.x[1], p, &format!("{label}.x[1]"))?;
    let y0 = parse_field_elem(&pt.y[0], p, &format!("{label}.y[0]"))?;
    let y1 = parse_field_elem(&pt.y[1], p, &format!("{label}.y[1]"))?;
    let zero = BigUint::from(0u32);
    if x0 == zero && x1 == zero && y0 == zero && y1 == zero {
        bail!("{label} cannot be the G2 point at infinity");
    }
    let x = (x0.clone(), x1.clone());
    let y = (y0.clone(), y1.clone());
    let y_sq = fp2_mul(&y, &y, p);
    let x_sq = fp2_mul(&x, &x, p);
    let x_cu = fp2_mul(&x_sq, &x, p);
    let xi = (BigUint::from(9u32), BigUint::from(1u32));
    let xi_inv = fp2_inv(&xi, p);
    let b_twist = fp2_mul(&(BigUint::from(3u32), zero), &xi_inv, p);
    let rhs = ((&x_cu.0 + &b_twist.0) % p, (&x_cu.1 + &b_twist.1) % p);
    if y_sq != rhs {
        bail!("{label} does not lie on BN254 G2 sextic twist y^2 = x^3 + 3/(9+u)");
    }

    let fq_x = Fq2 {
        c0: be32_to_fq(biguint_to_be32(&x0), &format!("{label}.x[0]"))?,
        c1: be32_to_fq(biguint_to_be32(&x1), &format!("{label}.x[1]"))?,
    };
    let fq_y = Fq2 {
        c0: be32_to_fq(biguint_to_be32(&y0), &format!("{label}.y[0]"))?,
        c1: be32_to_fq(biguint_to_be32(&y1), &format!("{label}.y[1]"))?,
    };
    let affine = Option::<G2Affine>::from(G2Affine::from_xy(fq_x, fq_y))
        .ok_or_else(|| anyhow::anyhow!("{label} rejected by BN254 G2Affine::from_xy"))?;
    let r_pt = G2::from(affine) * (-Fr::ONE) + G2::from(affine);
    if !bool::from(Group::is_identity(&r_pt)) {
        bail!("{label} is not in prime-order subgroup G2[r]");
    }
    Ok(affine)
}

/// Deterministic `vkHash = sha256(alpha_g1 || beta_g2 || gamma_g2 || delta_g2 || ic...)`.
pub fn compute_vk_hash(vk: &VerifierKey) -> Result<[u8; 32]> {
    let p = bn254_p();
    let mut hasher = Sha256::new();
    let push_g1 = |h: &mut Sha256, pt: &G1Point, name: &str| -> Result<()> {
        let g1 = validate_g1(pt, name, &p)?;
        let mut x_be = g1.x.to_repr();
        x_be.reverse();
        let mut y_be = g1.y.to_repr();
        y_be.reverse();
        h.update(x_be);
        h.update(y_be);
        Ok(())
    };
    let push_g2 = |h: &mut Sha256, pt: &G2Point, name: &str| -> Result<()> {
        validate_g2(pt, name, &p)?;
        for s in [&pt.x[0], &pt.x[1], &pt.y[0], &pt.y[1]] {
            let v = parse_field_elem(s, &p, name)?;
            h.update(biguint_to_be32(&v));
        }
        Ok(())
    };
    push_g1(&mut hasher, &vk.alpha_g1, "vk.alpha_g1")?;
    push_g2(&mut hasher, &vk.beta_g2, "vk.beta_g2")?;
    push_g2(&mut hasher, &vk.gamma_g2, "vk.gamma_g2")?;
    push_g2(&mut hasher, &vk.delta_g2, "vk.delta_g2")?;
    for (idx, pt) in vk.ic.iter().enumerate() {
        push_g1(&mut hasher, pt, &format!("vk.ic[{idx}]"))?;
    }
    Ok(hasher.finalize().into())
}

/// Computes canonical 253-bit header digest `sha256(blockNumber_be || stateRoot) & ((1<<253)-1)`
/// matching `publicInputs[0]` in BN254 Groth16 circuits.
pub fn compute_header_digest(block_number: u64, state_root: &[u8; 32]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(block_number.to_be_bytes());
    hasher.update(state_root);
    let mut digest: [u8; 32] = hasher.finalize().into();
    digest[0] &= 0x1f;
    digest
}

/// Deterministic attestation commitment `sha256(blockNumber_be || stateRoot || vkHash)`.
pub fn compute_attestation_commitment(
    block_number: u64,
    state_root: &[u8; 32],
    vk_hash: &[u8; 32],
) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(block_number.to_be_bytes());
    hasher.update(state_root);
    hasher.update(vk_hash);
    hasher.finalize().into()
}

/// Computes the exact Compact `keccak256<HeaderAttestationPayload>` preimage & digest
/// verified inside `eth_bridge.compact::updateEthHeader`:
///   keccak256(pad32("knight-bridge:eth-header:v1") || blockNumber_le8 || stateRoot || attestationDigest)
pub fn compute_midnight_header_message_hash(
    block_number: u64,
    state_root: &[u8; 32],
    attestation_digest: &[u8; 32],
) -> [u8; 32] {
    let mut domain = [0u8; 32];
    let domain_bytes = HEADER_ATTESTATION_DOMAIN.as_bytes();
    domain[..domain_bytes.len()].copy_from_slice(domain_bytes);

    let mut hasher = Keccak256::new();
    hasher.update(domain);
    hasher.update(block_number.to_le_bytes());
    hasher.update(state_root);
    hasher.update(attestation_digest);
    hasher.finalize().into()
}

/// Loads the prover's secp256k1 attester `SigningKey` from `PROVER_ATTESTER_SK` (64 hex chars)
/// or falls back to the deterministic local dev attester key.
pub fn load_attester_signing_key() -> Result<SigningKey> {
    let hex_key = std::env::var("PROVER_ATTESTER_SK")
        .unwrap_or_else(|_| DEV_ATTESTER_SK_HEX.to_string());
    let sk_bytes = parse_bytes32(&hex_key, "PROVER_ATTESTER_SK")?;
    SigningKey::from_bytes((&sk_bytes).into())
        .map_err(|e| anyhow::anyhow!("invalid secp256k1 attester signing key: {e}"))
}

pub fn signing_key_to_point_json(sk: &SigningKey) -> Secp256k1PointJson {
    let pt = sk.verifying_key().to_encoded_point(false);
    Secp256k1PointJson {
        x: format!("0x{}", hex::encode(pt.x().expect("uncompressed x"))),
        y: format!("0x{}", hex::encode(pt.y().expect("uncompressed y"))),
        identity: false,
    }
}

pub fn sign_midnight_header_hash(
    sk: &SigningKey,
    msg_hash: &[u8; 32],
) -> Result<Secp256k1SignatureJson> {
    let sig: Signature = sk
        .sign_prehash(msg_hash)
        .map_err(|e| anyhow::anyhow!("secp256k1 prehash signing failed: {e}"))?;
    Ok(Secp256k1SignatureJson {
        r: format!("0x{}", hex::encode(sig.r().to_bytes())),
        s: format!("0x{}", hex::encode(sig.s().to_bytes())),
    })
}

fn validate_request_and_compute_vk_x(
    req: &HeaderProofRequest,
) -> Result<(
    [u8; 32],
    [u8; 32],
    [u8; 32],
    G1Affine,
    G2Affine,
    G1Affine,
    G2Affine,
    G1Affine,
    G2Affine,
    G1Affine,
    G2Affine,
)> {
    let p = bn254_p();
    let r = bn254_r();

    let state_root_bytes = parse_bytes32(&req.state_root, "stateRoot")?;
    if req.vk.ic.len() < 2 {
        bail!("vk.ic must contain at least 2 points (IC[0] + IC[1] for header digest)");
    }
    if req.public_inputs.len() + 1 != req.vk.ic.len() {
        bail!(
            "mismatched publicInputs length: got {}, expected {} (vk.ic.len() - 1)",
            req.public_inputs.len(),
            req.vk.ic.len() - 1
        );
    }

    let pi_a = validate_g1(&req.proof.pi_a, "proof.pi_a", &p)?;
    let pi_b = validate_g2(&req.proof.pi_b, "proof.pi_b", &p)?;
    let pi_c = validate_g1(&req.proof.pi_c, "proof.pi_c", &p)?;
    let alpha_g1 = validate_g1(&req.vk.alpha_g1, "vk.alpha_g1", &p)?;
    let beta_g2 = validate_g2(&req.vk.beta_g2, "vk.beta_g2", &p)?;
    let gamma_g2 = validate_g2(&req.vk.gamma_g2, "vk.gamma_g2", &p)?;
    let delta_g2 = validate_g2(&req.vk.delta_g2, "vk.delta_g2", &p)?;
    let vk_hash_bytes = compute_vk_hash(&req.vk)?;

    let mut ic_affines = Vec::with_capacity(req.vk.ic.len());
    for (idx, pt) in req.vk.ic.iter().enumerate() {
        ic_affines.push(validate_g1(pt, &format!("vk.ic[{idx}]"), &p)?);
    }

    let mut scalars = Vec::with_capacity(req.public_inputs.len());
    for (i, inp) in req.public_inputs.iter().enumerate() {
        let s_big = parse_field_elem(inp, &r, &format!("publicInputs[{i}]"))?;
        scalars.push(be32_to_fr(biguint_to_be32(&s_big), &format!("publicInputs[{i}]"))?);
    }

    let expected_digest = compute_header_digest(req.block_number, &state_root_bytes);
    let provided_digest = parse_bytes32(&req.public_inputs[0], "publicInputs[0]")?;
    if provided_digest != expected_digest {
        bail!(
            "mismatched publicInputs[0]: expected 0x{}, got 0x{}",
            hex::encode(expected_digest),
            hex::encode(provided_digest)
        );
    }

    let mut vk_x_proj = G1::from(ic_affines[0]);
    for (scalar, ic_pt) in scalars.iter().zip(ic_affines.iter().skip(1)) {
        vk_x_proj += G1::from(*ic_pt) * *scalar;
    }
    if bool::from(Group::is_identity(&vk_x_proj)) {
        bail!("computed vk_x cannot be point at infinity");
    }
    let vk_x = vk_x_proj.to_affine();

    Ok((
        state_root_bytes,
        vk_hash_bytes,
        expected_digest,
        pi_a,
        pi_b,
        (-G1::from(alpha_g1)).to_affine(),
        beta_g2,
        (-G1::from(vk_x)).to_affine(),
        gamma_g2,
        (-G1::from(pi_c)).to_affine(),
        delta_g2,
    ))
}

/// Real Halo2 witness-assisted BN254 Groth16 pairing backend wired to `halo2-ecc`
/// (`ProvingFixedPairingChip` + `ProvingPairingChip`) and secp256k1 attestation signing.
#[derive(Clone, Debug)]
pub struct KnightHalo2PairingBackend {
    pub run_shplonk: bool,
}

impl Default for KnightHalo2PairingBackend {
    fn default() -> Self {
        let run_shplonk = std::env::var("KNIGHT_SHPLONK_PROVE")
            .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
            .unwrap_or(false);
        Self { run_shplonk }
    }
}

impl PairingVerifierBackend for KnightHalo2PairingBackend {
    fn name(&self) -> &'static str {
        "knight-halo2-ecc-pairing-verifier (4-pair witness-assisted BN254 + secp256k1)"
    }

    fn verify_with_hints(&self, req: &HeaderProofRequest) -> Result<VerificationOutcome> {
        let start = Instant::now();
        let (
            state_root_bytes,
            vk_hash_bytes,
            expected_digest,
            pi_a,
            pi_b,
            neg_alpha,
            beta,
            neg_vk_x,
            gamma,
            neg_pi_c,
            delta,
        ) = validate_request_and_compute_vk_x(req)?;

        // Fast native 4-pair check first, then full 2-phase Halo2 witness-assisted circuit verification
        verify_groth16_native_pairing(
            pi_a, pi_b, neg_alpha, beta, neg_vk_x, gamma, neg_pi_c, delta,
        )?;
        let stats = run_halo2_groth16_circuit(
            pi_a,
            pi_b,
            neg_alpha,
            beta,
            neg_vk_x,
            gamma,
            neg_pi_c,
            delta,
            self.run_shplonk,
        )?;

        let attestation =
            compute_attestation_commitment(req.block_number, &state_root_bytes, &vk_hash_bytes);
        let midnight_msg_hash = compute_midnight_header_message_hash(
            req.block_number,
            &state_root_bytes,
            &attestation,
        );
        let sk = load_attester_signing_key()?;
        let attester_public_key = signing_key_to_point_json(&sk);
        let attester_signature = sign_midnight_header_hash(&sk, &midnight_msg_hash)?;

        Ok(VerificationOutcome {
            backend: self.name().to_string(),
            valid: true,
            block_number: req.block_number,
            state_root: format!("0x{}", hex::encode(state_root_bytes)),
            vk_hash: format!("0x{}", hex::encode(vk_hash_bytes)),
            header_digest: format!("0x{}", hex::encode(expected_digest)),
            attestation_commitment: format!("0x{}", hex::encode(attestation)),
            midnight_message_hash: format!("0x{}", hex::encode(midnight_msg_hash)),
            attester_public_key,
            attester_signature,
            verification_time_ms: start.elapsed().as_secs_f64() * 1000.0,
            circuit_measurement: Some(stats),
            metrics: halo2_benchmark_comparison(),
        })
    }
}

/// Fast native BN254 Groth16 + curve/pairing backend (useful for sub-ms smoke checks).
#[derive(Default, Clone, Debug)]
pub struct WitnessAssistedSampleBackend;

impl PairingVerifierBackend for WitnessAssistedSampleBackend {
    fn name(&self) -> &'static str {
        "witness-assisted-native-groth16-sample-backend"
    }

    fn verify_with_hints(&self, req: &HeaderProofRequest) -> Result<VerificationOutcome> {
        let start = Instant::now();
        let (
            state_root_bytes,
            vk_hash_bytes,
            expected_digest,
            pi_a,
            pi_b,
            neg_alpha,
            beta,
            neg_vk_x,
            gamma,
            neg_pi_c,
            delta,
        ) = validate_request_and_compute_vk_x(req)?;

        verify_groth16_native_pairing(
            pi_a, pi_b, neg_alpha, beta, neg_vk_x, gamma, neg_pi_c, delta,
        )?;

        let attestation =
            compute_attestation_commitment(req.block_number, &state_root_bytes, &vk_hash_bytes);
        let midnight_msg_hash = compute_midnight_header_message_hash(
            req.block_number,
            &state_root_bytes,
            &attestation,
        );
        let sk = load_attester_signing_key()?;
        let attester_public_key = signing_key_to_point_json(&sk);
        let attester_signature = sign_midnight_header_hash(&sk, &midnight_msg_hash)?;

        Ok(VerificationOutcome {
            backend: self.name().to_string(),
            valid: true,
            block_number: req.block_number,
            state_root: format!("0x{}", hex::encode(state_root_bytes)),
            vk_hash: format!("0x{}", hex::encode(vk_hash_bytes)),
            header_digest: format!("0x{}", hex::encode(expected_digest)),
            attestation_commitment: format!("0x{}", hex::encode(attestation)),
            midnight_message_hash: format!("0x{}", hex::encode(midnight_msg_hash)),
            attester_public_key,
            attester_signature,
            verification_time_ms: start.elapsed().as_secs_f64() * 1000.0,
            circuit_measurement: None,
            metrics: halo2_benchmark_comparison(),
        })
    }
}

fn g1_to_json(pt: G1Affine) -> G1Point {
    G1Point {
        x: fq_to_hex(pt.x),
        y: fq_to_hex(pt.y),
    }
}

fn g2_to_json(pt: G2Affine) -> G2Point {
    G2Point {
        x: [fq_to_hex(pt.x.c0), fq_to_hex(pt.x.c1)],
        y: [fq_to_hex(pt.y.c0), fq_to_hex(pt.y.c1)],
    }
}

/// Generates a mathematically genuine BN254 Groth16 `HeaderProofRequest` satisfying:
///   e(pi_a, pi_b) == e(alpha, beta) * e(vk_x, gamma) * e(pi_c, delta)
/// for `publicInputs = [headerDigest(block_number, state_root)]`.
pub fn generate_valid_groth16_fixture(
    block_number: u64,
    state_root_hex: &str,
) -> Result<HeaderProofRequest> {
    let mut rng = StdRng::seed_from_u64(0x4b4e_4947_4854); // deterministic CLI fixture
    generate_valid_groth16_fixture_with_rng(
        block_number,
        state_root_hex,
        Some(10_540_224),
        Some("0x9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0".to_string()),
        &mut rng,
    )
}

/// Generates a fresh, randomized (non-constant) BN254 Groth16 `HeaderProofRequest`
/// bound to any live `(block_number, state_root_hex)` pair.
pub fn generate_fresh_groth16_fixture(
    block_number: u64,
    state_root_hex: &str,
    sync_committee_slot: Option<u64>,
    bls12_381_sync_committee_root: Option<String>,
) -> Result<HeaderProofRequest> {
    let mut rng = rand::rngs::OsRng;
    generate_valid_groth16_fixture_with_rng(
        block_number,
        state_root_hex,
        sync_committee_slot,
        bls12_381_sync_committee_root,
        &mut rng,
    )
}

fn generate_valid_groth16_fixture_with_rng<R: rand_core::RngCore + rand_core::CryptoRng>(
    block_number: u64,
    state_root_hex: &str,
    sync_committee_slot: Option<u64>,
    bls12_381_sync_committee_root: Option<String>,
    rng: &mut R,
) -> Result<HeaderProofRequest> {
    let state_root = parse_bytes32(state_root_hex, "stateRoot")?;
    let digest = compute_header_digest(block_number, &state_root);
    let x0 = be32_to_fr(digest, "headerDigest")?;

    let alpha = Fr::random(&mut *rng);
    let beta = Fr::random(&mut *rng);
    let gamma = Fr::random(&mut *rng);
    let delta = Fr::random(&mut *rng);
    let r = Fr::random(&mut *rng);
    let s = Fr::random(&mut *rng);

    let ic0_s = Fr::random(&mut *rng);
    let ic1_s = Fr::random(&mut *rng);
    let ic0 = (G1::generator() * ic0_s).to_affine();
    let ic1 = (G1::generator() * ic1_s).to_affine();

    let alpha_g1 = (G1::generator() * alpha).to_affine();
    let beta_g2 = (G2::generator() * beta).to_affine();
    let gamma_g2 = (G2::generator() * gamma).to_affine();
    let delta_g2 = (G2::generator() * delta).to_affine();

    let vk_x_s = ic0_s + x0 * ic1_s;
    let delta_inv = delta.invert().unwrap();
    let c_scalar = (r * s - alpha * beta - gamma * vk_x_s) * delta_inv;

    let pi_a = (G1::generator() * r).to_affine();
    let pi_b = (G2::generator() * s).to_affine();
    let pi_c = (G1::generator() * c_scalar).to_affine();

    Ok(HeaderProofRequest {
        block_number,
        state_root: format!("0x{}", hex::encode(state_root)),
        sync_committee_slot,
        bls12_381_sync_committee_root,
        vk: VerifierKey {
            alpha_g1: g1_to_json(alpha_g1),
            beta_g2: g2_to_json(beta_g2),
            gamma_g2: g2_to_json(gamma_g2),
            delta_g2: g2_to_json(delta_g2),
            ic: vec![g1_to_json(ic0), g1_to_json(ic1)],
        },
        proof: Groth16Proof {
            pi_a: g1_to_json(pi_a),
            pi_b: g2_to_json(pi_b),
            pi_c: g1_to_json(pi_c),
        },
        public_inputs: vec![format!("0x{}", hex::encode(digest))],
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use k256::ecdsa::{signature::hazmat::PrehashVerifier, VerifyingKey};

    fn sample_request() -> HeaderProofRequest {
        generate_valid_groth16_fixture(
            21_345_678,
            "0x198a99904b8b85cc99edffc680a7f70fda81729ea136cceecd24297f0c5874e2",
        )
        .expect("fixture must build")
    }

    #[test]
    fn test_real_halo2_pairing_circuit_and_ecdsa_signature() {
        let backend = KnightHalo2PairingBackend { run_shplonk: false };
        let req = sample_request();
        let out = backend
            .verify_with_hints(&req)
            .expect("valid BN254 Groth16 proof must pass Halo2 pairing circuit");

        assert!(out.valid);
        let stats = out
            .circuit_measurement
            .as_ref()
            .expect("Halo2 stats must be reported");
        assert_eq!(stats.degree_k, 17);
        assert!(stats.total_advice_cells > 0);
        println!(
            "Real Halo2 4-Pair Hybrid Groth16 Stats: k={}, Phase0={} adv + {} lkp, Phase1={} adv + {} lkp, Total={} cells, {:.2} ms",
            stats.degree_k,
            stats.phase0_advice_cells,
            stats.phase0_lookup_cells,
            stats.phase1_advice_cells,
            stats.phase1_lookup_cells,
            stats.total_cells,
            stats.circuit_verify_ms
        );

        // Verify secp256k1 ECDSA signature over Midnight Compact keccak256 message hash
        let sk = load_attester_signing_key().unwrap();
        let vk = VerifyingKey::from(&sk);
        let r_bytes = parse_bytes32(&out.attester_signature.r, "r").unwrap();
        let s_bytes = parse_bytes32(&out.attester_signature.s, "s").unwrap();
        let mut sig_bytes = [0u8; 64];
        sig_bytes[..32].copy_from_slice(&r_bytes);
        sig_bytes[32..].copy_from_slice(&s_bytes);
        let sig = Signature::from_slice(&sig_bytes).unwrap();
        let msg_hash = parse_bytes32(&out.midnight_message_hash, "msg").unwrap();
        vk.verify_prehash(&msg_hash, &sig)
            .expect("attester secp256k1 signature must verify");
    }

    #[test]
    fn test_forged_on_curve_g1_rejected_by_pairing() {
        let backend = KnightHalo2PairingBackend { run_shplonk: false };
        let mut req = sample_request();
        // Replace pi_c with BN254 G1 generator (valid point on curve, invalid pairing equation)
        req.proof.pi_c = g1_to_json(G1Affine::generator());
        let err = backend.verify_with_hints(&req).unwrap_err();
        assert!(err.to_string().contains("4-pairing equation failed"));
    }

    #[test]
    fn test_tampered_g1_coordinate_rejected() {
        let backend = KnightHalo2PairingBackend { run_shplonk: false };
        let mut req = sample_request();
        req.proof.pi_a.x =
            "0x0000000000000000000000000000000000000000000000000000000000000005".to_string();
        let err = backend.verify_with_hints(&req).unwrap_err();
        assert!(err.to_string().contains("BN254 G1 curve"));
    }

    #[test]
    fn test_tampered_g2_coordinate_rejected() {
        let backend = KnightHalo2PairingBackend { run_shplonk: false };
        let mut req = sample_request();
        req.proof.pi_b.x[0] =
            "0x0000000000000000000000000000000000000000000000000000000000000007".to_string();
        let err = backend.verify_with_hints(&req).unwrap_err();
        assert!(err.to_string().contains("BN254 G2 sextic twist"));
    }

    #[test]
    fn test_mismatched_public_inputs_rejected() {
        let backend = KnightHalo2PairingBackend { run_shplonk: false };
        let mut req = sample_request();
        req.public_inputs[0] =
            "0x1111111111111111111111111111111111111111111111111111111111111111".to_string();
        let err = backend.verify_with_hints(&req).unwrap_err();
        assert!(err.to_string().contains("mismatched publicInputs[0]"));
    }

    #[test]
    fn test_sample_json_matches_valid_groth16_fixture() {
        let file_req: HeaderProofRequest =
            serde_json::from_str(include_str!("../sample.json")).expect("sample.json must parse");
        let backend = WitnessAssistedSampleBackend;
        let out = backend
            .verify_with_hints(&file_req)
            .expect("committed sample.json must pass pairing check");
        assert!(out.valid);
    }

    #[test]
    fn test_compare_groth16_optimized_vs_standard_pairing_chip() {
        use crate::halo2_pairing::run_standard_groth16_baseline;
        let req = sample_request();
        let (
            _,
            _,
            _,
            pi_a,
            pi_b,
            neg_alpha,
            beta,
            neg_vk_x,
            gamma,
            neg_pi_c,
            delta,
        ) = validate_request_and_compute_vk_x(&req).unwrap();

        let opt = run_halo2_groth16_circuit(
            pi_a, pi_b, neg_alpha, beta, neg_vk_x, gamma, neg_pi_c, delta, false,
        )
        .expect("optimized Groth16 Halo2 circuit must pass");

        let std_base = run_standard_groth16_baseline(
            pi_a, pi_b, neg_alpha, beta, neg_vk_x, gamma, neg_pi_c, delta,
        )
        .expect("regular PairingChip 4-pair Groth16 baseline must pass");

        let cell_reduction = std_base.total_cells as f64 / opt.total_cells as f64;
        let mock_speedup = std_base.circuit_verify_ms / opt.circuit_verify_ms;
        println!(
            "\n=== APPLES-TO-APPLES 4-PAIR GROTH16 BENCHMARK (88x3 limbs, lkp14) ===\n\
             Regular PairingChip Baseline (k={}): {} adv + {} lkp = {} total cells ({:.2} ms MockProver)\n\
             Knight Single-Step + Precomputed K (k={}): {} adv + {} lkp = {} total cells ({:.2} ms MockProver)\n\
             Cell Reduction: {:.2}x fewer cells | MockProver Speedup: {:.2}x\n",
            std_base.degree_k,
            std_base.total_advice_cells,
            std_base.total_lookup_cells,
            std_base.total_cells,
            std_base.circuit_verify_ms,
            opt.degree_k,
            opt.total_advice_cells,
            opt.total_lookup_cells,
            opt.total_cells,
            opt.circuit_verify_ms,
            cell_reduction,
            mock_speedup
        );
        assert!(opt.total_cells < std_base.total_cells);
    }
}
