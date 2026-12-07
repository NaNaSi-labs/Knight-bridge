#![allow(non_snake_case)]

use anyhow::{bail, Result};
use halo2_base::{
    gates::{
        flex_gate::{threads::MultiPhaseCoreManager, FlexGateConfigParams},
        range::RangeConfig,
        RangeChip,
    },
    halo2_proofs::{
        circuit::{Layouter, Region, SimpleFloorPlanner, Value},
        dev::MockProver,
        halo2curves::{
            bn256::{
                multi_miller_loop, Bn256, Fq, Fq12, Fr, G1Affine, G2Affine, G2Prepared, Gt,
                FROBENIUS_COEFF_FQ12_C1, SIX_U_PLUS_2_NAF,
            },
            pairing::MillerLoopResult,
        },
        plonk::{
            create_proof, keygen_pk, keygen_vk, verify_proof, Advice, Challenge, Circuit, Column,
            ConstraintSystem, Error, FirstPhase, SecondPhase, Selector,
        },
        poly::{
            commitment::ParamsProver,
            kzg::{
                commitment::{KZGCommitmentScheme, ParamsKZG},
                multiopen::{ProverSHPLONK, VerifierSHPLONK},
                strategy::SingleStrategy,
            },
            Rotation,
        },
        transcript::{
            Blake2bRead, Blake2bWrite, Challenge255, TranscriptReadBuffer, TranscriptWriterBuffer,
        },
    },
    utils::fs::gen_srs,
    virtual_region::{lookups::LookupAnyManager, manager::VirtualRegionManager},
    AssignedValue, Context,
};
use halo2_ecc::{
    bn254::{
        challenge::ChallengeConversionChip,
        pairing::{
            neg_twisted_frobenius, sparse_line_function_equal, sparse_line_function_unequal,
            twisted_frobenius, PairingChip,
        },
        polynomial::{poly_div_by_M_vec, poly_mul_vec, Poly10, Poly11},
        proving_fixed_pairing::{
            compute_c_from_f_bn254, fq12_frobenius_map_native, fq12_to_poly11,
            precompute_lines_bn254, precomputed_line_to_fq12, Bn254CubicParams, FusedStepWitness,
            ProvingFixedPairingChip,
        },
        proving_pairing::{
            assert_g1_on_curve, assert_g2_on_curve_and_subgroup, DynamicSparseLine,
            ProvingPairingChip,
        },
        Fp2Chip, FpChip, FpPoint, FqPoint,
    },
    ecc::{EcPoint, EccChip},
    fields::FieldChip,
};
use serde::{Deserialize, Serialize};
use std::{
    sync::{Arc, Mutex},
    time::Instant,
};

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Halo2CircuitStats {
    pub degree_k: u32,
    pub phase0_advice_cells: usize,
    pub phase1_advice_cells: usize,
    pub phase0_lookup_cells: usize,
    pub phase1_lookup_cells: usize,
    pub total_advice_cells: usize,
    pub total_lookup_cells: usize,
    pub total_cells: usize,
    pub circuit_verify_ms: f64,
    pub mode: String,
    pub shplonk_proof_bytes: Option<usize>,
}

/// Complete offline witness for the optimized single-step Groth16 BN254 pairing check
/// with ONE shared final exponentiation and precomputed constant `f_ab = miller(-alpha_g1, beta_g2)`:
///   f_ab * e_miller(pi_a, pi_b) * e_miller(-vk_x, gamma_g2) * e_miller(-pi_c, delta_g2) * w = c^{lambda_s}
/// Every Miller double and add step fuses all 5 polynomials into ONE `assert_poly_mul_identity_zero`.
#[derive(Clone, Debug)]
pub struct KnightGroth16Witness {
    pub alpha_beta_miller_poly: Poly11,
    pub c_poly: Poly11,
    pub cinv_poly: Poly11,
    pub q_inv_poly: Poly10,
    pub w_poly: Poly11,
    /// Single fused step per Miller doubling (`acc^2 * l0 * l1 * l2` mod `M(z)`)
    pub double_steps: Vec<FusedStepWitness>,
    /// Single fused step per non-zero NAF Miller addition (`acc * c^{+-1} * l0 * l1 * l2` mod `M(z)`)
    pub add_steps: Vec<FusedStepWitness>,
    /// Single-step Frobenius line 1 (`acc * l0 * l1 * l2`)
    pub frob_line1_step: FusedStepWitness,
    /// Single-step Frobenius line 2 (`acc * l0 * l1 * l2`)
    pub frob_line2_step: FusedStepWitness,
    /// Tail step 1 folds precomputed constant `alpha_beta_miller * pi1(c_inv)` into `acc`
    pub tail1_step: FusedStepWitness,
    /// Tail step 2 finishes `acc * pi2(c) * pi3(c_inv) * w == 1`
    pub tail2_step: FusedStepWitness,
}

fn fuse_poly_step(factors: &[Poly11]) -> FusedStepWitness {
    let mut prod = vec![Fq::one()];
    for f in factors {
        prod = poly_mul_vec(&prod, f);
    }
    let (q_poly, out_poly) = poly_div_by_M_vec(&prod);
    FusedStepWitness { q_poly, out_poly }
}

/// Evaluates up to 66 polynomial coefficients safely using `ProvingFixedPairingChip::dot_eval_poly`
/// (`<= 33` terms per chunk so CRT limb bounds remain strictly within the Lean-verified `<= 33` cap).
fn dot_eval_poly_safe<F: halo2_base::utils::BigPrimeField>(
    fixed_chip: &ProvingFixedPairingChip<F>,
    fp_chip: &FpChip<F>,
    ctx: &mut Context<F>,
    coeffs: &[FpPoint<F>],
    z_powers: &[FpPoint<F>],
) -> FpPoint<F> {
    if coeffs.len() <= 33 {
        return fixed_chip.dot_eval_poly(ctx, coeffs, z_powers);
    }
    let split = 33usize;
    let lo = fixed_chip.dot_eval_poly(ctx, &coeffs[..split], &z_powers[..split]);
    let hi = fixed_chip.dot_eval_poly(ctx, &coeffs[split..], &z_powers[split..coeffs.len()]);
    let sum = fp_chip.add_no_carry(ctx, &lo, &hi);
    fp_chip.carry_mod(ctx, sum)
}

/// Offline precomputation of the unnormalized BN254 Miller loop `f(-alpha_g1, beta_g2)`
/// for the constant Verifying Key pairing term in Groth16.
pub fn precompute_miller_1pair(p: &G1Affine, q: &G2Affine) -> Fq12 {
    let lines = precompute_lines_bn254(q);
    let mut f = Fq12::one();
    let mut idx = 0usize;
    for &naf in SIX_U_PLUS_2_NAF[..64].iter().rev() {
        f = f.square() * precomputed_line_to_fq12(&lines[idx], p);
        idx += 1;
        if naf != 0 {
            f = f * precomputed_line_to_fq12(&lines[idx], p);
            idx += 1;
        }
    }
    f = f * precomputed_line_to_fq12(&lines[idx], p);
    idx += 1;
    f = f * precomputed_line_to_fq12(&lines[idx], p);
    idx += 1;
    assert_eq!(idx, 91);
    f
}

/// Checks the exact 4-pair BN254 Groth16 equation natively via `multi_miller_loop`.
pub fn verify_groth16_native_pairing(
    pi_a: G1Affine,
    pi_b: G2Affine,
    neg_alpha: G1Affine,
    beta: G2Affine,
    neg_vk_x: G1Affine,
    gamma: G2Affine,
    neg_pi_c: G1Affine,
    delta: G2Affine,
) -> Result<()> {
    let beta_p = G2Prepared::from(beta);
    let gamma_p = G2Prepared::from(gamma);
    let delta_p = G2Prepared::from(delta);
    let pi_b_p = G2Prepared::from(pi_b);

    let res = multi_miller_loop(&[
        (&pi_a, &pi_b_p),
        (&neg_alpha, &beta_p),
        (&neg_vk_x, &gamma_p),
        (&neg_pi_c, &delta_p),
    ])
    .final_exponentiation();

    if res != Gt::identity() {
        bail!("Groth16 BN254 4-pairing equation failed: e(pi_a, pi_b) != e(alpha, beta) * e(vk_x, gamma) * e(pi_c, delta)");
    }
    Ok(())
}

/// Generates all prover witnesses (`c`, `c_inv`, `Q_inv`, `w` in `F_{p^6}`, precomputed constant
/// `f(-alpha_g1, beta_g2)`, and single-identity 3-pair fused Miller loop steps + 1 shared Frobenius tail).
pub fn generate_groth16_pairing_witness(
    pi_a: G1Affine,
    pi_b: G2Affine,
    neg_alpha: G1Affine,
    beta: G2Affine,
    neg_vk_x: G1Affine,
    gamma: G2Affine,
    neg_pi_c: G1Affine,
    delta: G2Affine,
) -> Result<KnightGroth16Witness> {
    let f_alpha_beta = precompute_miller_1pair(&neg_alpha, &beta);
    let alpha_beta_miller_poly = fq12_to_poly11(&f_alpha_beta);

    let lines0 = precompute_lines_bn254(&pi_b);
    let lines1 = precompute_lines_bn254(&gamma);
    let lines2 = precompute_lines_bn254(&delta);

    let eval_step_3_fq12 = |idx: usize| -> Fq12 {
        precomputed_line_to_fq12(&lines0[idx], &pi_a)
            * precomputed_line_to_fq12(&lines1[idx], &neg_vk_x)
            * precomputed_line_to_fq12(&lines2[idx], &neg_pi_c)
    };

    let mut f = Fq12::one();
    let mut idx = 0usize;
    for &naf in SIX_U_PLUS_2_NAF[..64].iter().rev() {
        f = f.square() * eval_step_3_fq12(idx);
        idx += 1;
        if naf != 0 {
            f = f * eval_step_3_fq12(idx);
            idx += 1;
        }
    }
    f = f * eval_step_3_fq12(idx);
    idx += 1;
    f = f * eval_step_3_fq12(idx);
    idx += 1;
    assert_eq!(idx, 91);

    // Fold precomputed constant VK Miller loop f(-alpha, beta) once before computing shared root c
    f = f * f_alpha_beta;

    let params = Bn254CubicParams::new();
    let (c, w) = compute_c_from_f_bn254(&f, &params);
    let c_inv = match Option::<Fq12>::from(c.invert()) {
        Some(v) => v,
        None => bail!("witness root c is not invertible"),
    };

    let c_poly = fq12_to_poly11(&c);
    let cinv_poly = fq12_to_poly11(&c_inv);
    let w_poly = fq12_to_poly11(&w);
    for &odd_idx in &[1, 3, 5, 7, 9, 11] {
        if w_poly[odd_idx] != Fq::zero() {
            bail!("scaling witness w must lie strictly in F_{{p^6}}");
        }
    }

    let mut inv_diff = poly_mul_vec(&c_poly, &cinv_poly);
    inv_diff[0] -= Fq::one();
    let (q_inv_vec, inv_rem) = poly_div_by_M_vec(&inv_diff);
    if !inv_rem.iter().all(|&x| x == Fq::zero()) {
        bail!("invertibility witness remainder non-zero");
    }
    let mut q_inv_poly = [Fq::zero(); 11];
    q_inv_poly[..q_inv_vec.len()].copy_from_slice(&q_inv_vec);

    let line_poly = |step_idx: usize| -> [Poly11; 3] {
        [
            fq12_to_poly11(&precomputed_line_to_fq12(&lines0[step_idx], &pi_a)),
            fq12_to_poly11(&precomputed_line_to_fq12(&lines1[step_idx], &neg_vk_x)),
            fq12_to_poly11(&precomputed_line_to_fq12(&lines2[step_idx], &neg_pi_c)),
        ]
    };

    let mut acc = cinv_poly;
    let mut line_idx = 0usize;
    let mut double_steps = Vec::with_capacity(64);
    let mut add_steps = Vec::with_capacity(25);

    for &naf in SIX_U_PLUS_2_NAF[..64].iter().rev() {
        let [l0, l1, l2] = line_poly(line_idx);
        line_idx += 1;
        let dbl = fuse_poly_step(&[acc, acc, l0, l1, l2]);
        acc = dbl.out_poly;
        double_steps.push(dbl);

        if naf != 0 {
            let c_fac = if naf == 1 { cinv_poly } else { c_poly };
            let [l0, l1, l2] = line_poly(line_idx);
            line_idx += 1;
            let add = fuse_poly_step(&[acc, c_fac, l0, l1, l2]);
            acc = add.out_poly;
            add_steps.push(add);
        }
    }
    assert_eq!(line_idx, 89);

    let [l0, l1, l2] = line_poly(89);
    let frob_line1_step = fuse_poly_step(&[acc, l0, l1, l2]);
    acc = frob_line1_step.out_poly;

    let [l0, l1, l2] = line_poly(90);
    let frob_line2_step = fuse_poly_step(&[acc, l0, l1, l2]);
    acc = frob_line2_step.out_poly;

    let pi1_cinv = fq12_to_poly11(&fq12_frobenius_map_native(&c_inv, 1));
    let pi2_c = fq12_to_poly11(&fq12_frobenius_map_native(&c, 2));
    let pi3_cinv = fq12_to_poly11(&fq12_frobenius_map_native(&c_inv, 3));

    // Fold precomputed VK constant f(-alpha, beta) into the single shared Frobenius tail
    let tail1_step = fuse_poly_step(&[acc, alpha_beta_miller_poly, pi1_cinv]);
    acc = tail1_step.out_poly;

    let tail2_step = fuse_poly_step(&[acc, pi2_c, pi3_cinv, w_poly]);
    let mut expected_one = [Fq::zero(); 12];
    expected_one[0] = Fq::one();
    if tail2_step.out_poly != expected_one {
        bail!("Groth16 pairing product failed inside fused Miller+Frobenius accumulator");
    }

    Ok(KnightGroth16Witness {
        alpha_beta_miller_poly,
        c_poly,
        cinv_poly,
        q_inv_poly,
        w_poly,
        double_steps,
        add_steps,
        frob_line1_step,
        frob_line2_step,
        tail1_step,
        tail2_step,
    })
}

struct LoadedFusedStep<F: halo2_base::utils::BigPrimeField> {
    q: Vec<FpPoint<F>>,
    out: Vec<FpPoint<F>>,
}

struct LoadedGroth16Witness<F: halo2_base::utils::BigPrimeField> {
    alpha_beta_miller_pts: Vec<FpPoint<F>>,
    c_pts: Vec<FpPoint<F>>,
    cinv_pts: Vec<FpPoint<F>>,
    q_inv_pts: Vec<FpPoint<F>>,
    w_pts: Vec<FpPoint<F>>,
    pi1_cinv_pts: Vec<FpPoint<F>>,
    pi2_c_pts: Vec<FpPoint<F>>,
    pi3_cinv_pts: Vec<FpPoint<F>>,
    double_steps: Vec<LoadedFusedStep<F>>,
    add_steps: Vec<LoadedFusedStep<F>>,
    frob_line1_step: LoadedFusedStep<F>,
    frob_line2_step: LoadedFusedStep<F>,
    tail1_q: Vec<FpPoint<F>>,
    tail1_out: Vec<FpPoint<F>>,
    tail2_q: Vec<FpPoint<F>>,
}

#[derive(Clone, Debug)]
pub struct KnightGroth16Config {
    pub range_config: RangeConfig<Fr>,
    pub challenge: Challenge,
    pub ch_advice: Column<Advice>,
    pub q_challenge: Selector,
}

/// Single-Step-Per-Iteration Witness-Assisted BN254 Groth16 Pairing Circuit built on `halo2-ecc`:
/// - Uses ONE shared final exponentiation (`c_inv` + Frobenius tail) across all Groth16 pairings.
/// - Precomputes constant `f(-alpha_g1, beta_g2)` offline (`load_constant`).
/// - Collapses every Miller doubling & addition step across `(pi_b, gamma, delta)` into a single
///   `assert_poly_mul_identity_zero` mod `M(z)` (eliminating 89 intermediate sub-step witnesses).
#[derive(Clone)]
pub struct KnightGroth16PairingCircuit {
    pub k: usize,
    pub pi_a: G1Affine,
    pub pi_b: G2Affine,
    pub neg_vk_x: G1Affine,
    pub gamma: G2Affine,
    pub neg_pi_c: G1Affine,
    pub delta: G2Affine,
    pub witness: KnightGroth16Witness,
    pub stats_out: Arc<Mutex<Option<Halo2CircuitStats>>>,
}

fn eval_dynamic_line_double_pub<F: halo2_base::utils::BigPrimeField>(
    fp2_chip: &Fp2Chip<F>,
    ctx: &mut Context<F>,
    r: &EcPoint<F, FqPoint<F>>,
    p: &EcPoint<F, FpPoint<F>>,
) -> DynamicSparseLine<F> {
    let mut line = sparse_line_function_equal(fp2_chip, ctx, r, p);
    DynamicSparseLine::Double {
        out0: line[0].take().unwrap(),
        out3: line[3].take().unwrap(),
        out4: line[4].take().unwrap(),
    }
}

fn eval_dynamic_line_add_pub<F: halo2_base::utils::BigPrimeField>(
    fp2_chip: &Fp2Chip<F>,
    ctx: &mut Context<F>,
    r: &EcPoint<F, FqPoint<F>>,
    q: &EcPoint<F, FqPoint<F>>,
    p: &EcPoint<F, FpPoint<F>>,
) -> DynamicSparseLine<F> {
    let mut line = sparse_line_function_unequal(fp2_chip, ctx, (r, q), p);
    DynamicSparseLine::Add {
        out2: line[2].take().unwrap(),
        out3: line[3].take().unwrap(),
        out5: line[5].take().unwrap(),
    }
}

fn assign_phase_lookups(
    range_config: &RangeConfig<Fr>,
    lookup_manager: &LookupAnyManager<Fr, 1>,
    core: &MultiPhaseCoreManager<Fr>,
    region: &mut Region<Fr>,
    phase: usize,
) {
    if lookup_manager.total_rows() == 0 {
        return;
    }
    if let Some(q_lookup) = range_config.q_lookup.get(phase).and_then(|q| *q) {
        assert_eq!(range_config.gate.basic_gates[phase].len(), 1);
        let cells_to_lookup = lookup_manager.cells_to_lookup.lock().unwrap();
        let copy_manager = core.copy_manager.lock().unwrap();
        for advice in cells_to_lookup.iter().flat_map(|(_, advices)| advices) {
            let cell = advice[0].cell.as_ref().unwrap();
            let acell = copy_manager.assigned_advices[cell];
            assert!(acell.row_offset < range_config.gate.max_rows);
            q_lookup.enable(region, acell.row_offset).unwrap();
        }
    } else {
        let lookup_cols: Vec<[Column<Advice>; 1]> = range_config
            .lookup_advice
            .get(phase)
            .expect("No special lookup advice columns")
            .iter()
            .map(|c| [*c])
            .collect();
        assert!(!lookup_cols.is_empty(), "range lookups require lookup advice columns");
        let lookup_rows = lookup_manager.total_rows();
        let assigned_rows = lookup_rows.div_ceil(lookup_cols.len());
        assert!(
            assigned_rows <= range_config.gate.max_rows,
            "range lookups ({assigned_rows} rows) exceed max_rows ({}) in phase {phase}",
            range_config.gate.max_rows
        );
        lookup_manager.assign_raw(&lookup_cols, region);
    }
}

impl Circuit<Fr> for KnightGroth16PairingCircuit {
    type Config = KnightGroth16Config;
    type FloorPlanner = SimpleFloorPlanner;
    type Params = ();

    fn without_witnesses(&self) -> Self {
        let zero_step = |q_len: usize| FusedStepWitness {
            q_poly: vec![Fq::zero(); q_len],
            out_poly: [Fq::zero(); 12],
        };
        Self {
            k: self.k,
            pi_a: G1Affine::generator(),
            pi_b: G2Affine::generator(),
            neg_vk_x: G1Affine::generator(),
            gamma: self.gamma,
            neg_pi_c: G1Affine::generator(),
            delta: self.delta,
            witness: KnightGroth16Witness {
                alpha_beta_miller_poly: self.witness.alpha_beta_miller_poly,
                c_poly: [Fq::zero(); 12],
                cinv_poly: [Fq::zero(); 12],
                q_inv_poly: [Fq::zero(); 11],
                w_poly: [Fq::zero(); 12],
                double_steps: self
                    .witness
                    .double_steps
                    .iter()
                    .map(|s| zero_step(s.q_poly.len()))
                    .collect(),
                add_steps: self
                    .witness
                    .add_steps
                    .iter()
                    .map(|s| zero_step(s.q_poly.len()))
                    .collect(),
                frob_line1_step: zero_step(self.witness.frob_line1_step.q_poly.len()),
                frob_line2_step: zero_step(self.witness.frob_line2_step.q_poly.len()),
                tail1_step: zero_step(self.witness.tail1_step.q_poly.len()),
                tail2_step: zero_step(self.witness.tail2_step.q_poly.len()),
            },
            stats_out: Arc::new(Mutex::new(None)),
        }
    }

    fn configure(meta: &mut ConstraintSystem<Fr>) -> Self::Config {
        let gate_params = FlexGateConfigParams {
            k: 17,
            num_advice_per_phase: vec![12, 6],
            num_fixed: 1,
        };
        let range_config = RangeConfig::configure(meta, gate_params, &[3, 2], 14);
        let challenge = meta.challenge_usable_after(FirstPhase);
        let ch_advice = meta.advice_column_in(SecondPhase);
        meta.enable_equality(ch_advice);
        let q_challenge = meta.selector();

        meta.create_gate("bind_knight_groth16_challenge", |meta| {
            let s = meta.query_selector(q_challenge);
            let a = meta.query_advice(ch_advice, Rotation::cur());
            let c = meta.query_challenge(challenge);
            vec![s * (a - c)]
        });

        KnightGroth16Config {
            range_config,
            challenge,
            ch_advice,
            q_challenge,
        }
    }

    fn synthesize(&self, config: Self::Config, mut layouter: impl Layouter<Fr>) -> Result<(), Error> {
        let range_config = &config.range_config;
        range_config.load_lookup_table(&mut layouter)?;

        let mut core = MultiPhaseCoreManager::new(false);
        let lookup_manager = [(); 3].map(|_| LookupAnyManager::new(false, core.copy_manager.clone()));
        let range_chip = RangeChip::new(range_config.lookup_bits(), lookup_manager.clone());

        let lines_gamma = precompute_lines_bn254(&self.gamma);
        let lines_delta = precompute_lines_bn254(&self.delta);

        // --- PHASE 0: Enforce G1/G2 curve + G2[r] subgroup on pi_b, 91 dynamic lines, load single-step witnesses ---
        let (p1_pt, p2_pt, lines0_dyn, loaded) = {
            let ctx = core.main(0);
            let fp_chip = FpChip::<Fr>::new(&range_chip, 88, 3);
            let g1_chip = EccChip::new(&fp_chip);

            let p0_pt = g1_chip.load_private_unchecked(ctx, (self.pi_a.x, self.pi_a.y));
            assert_g1_on_curve(&fp_chip, ctx, &p0_pt);
            let p1_pt = g1_chip.load_private_unchecked(ctx, (self.neg_vk_x.x, self.neg_vk_x.y));
            assert_g1_on_curve(&fp_chip, ctx, &p1_pt);
            let p2_pt = g1_chip.load_private_unchecked(ctx, (self.neg_pi_c.x, self.neg_pi_c.y));
            assert_g1_on_curve(&fp_chip, ctx, &p2_pt);

            let fp2_chip = Fp2Chip::new(&fp_chip);
            let g2_chip = EccChip::new(&fp2_chip);
            let q0_pt = g2_chip.load_private_unchecked(ctx, (self.pi_b.x, self.pi_b.y));
            assert_g2_on_curve_and_subgroup(&fp2_chip, ctx, &q0_pt);

            let neg_q0 = g2_chip.negate(ctx, q0_pt.clone());
            let mut r0 = q0_pt.clone();
            let mut lines0 = Vec::with_capacity(91);

            for &naf in SIX_U_PLUS_2_NAF[..64].iter().rev() {
                lines0.push(eval_dynamic_line_double_pub(&fp2_chip, ctx, &r0, &p0_pt));
                r0 = g2_chip.double(ctx, r0);
                if naf != 0 {
                    let sign_q = if naf == 1 { &q0_pt } else { &neg_q0 };
                    lines0.push(eval_dynamic_line_add_pub(&fp2_chip, ctx, &r0, sign_q, &p0_pt));
                    r0 = g2_chip.add_unequal(ctx, r0, sign_q.clone(), false);
                }
            }

            let c2_const = FROBENIUS_COEFF_FQ12_C1[1] * FROBENIUS_COEFF_FQ12_C1[1];
            let c3_const = c2_const * FROBENIUS_COEFF_FQ12_C1[1];
            let c2 = fp2_chip.load_constant(ctx, c2_const);
            let c3 = fp2_chip.load_constant(ctx, c3_const);
            let q0_frob1 = twisted_frobenius(&g2_chip, ctx, q0_pt, &c2, &c3);
            let q0_neg_frob2 = neg_twisted_frobenius(&g2_chip, ctx, q0_frob1.clone(), &c2, &c3);
            lines0.push(eval_dynamic_line_add_pub(&fp2_chip, ctx, &r0, &q0_frob1, &p0_pt));
            r0 = g2_chip.add_unequal(ctx, r0, q0_frob1, false);
            lines0.push(eval_dynamic_line_add_pub(&fp2_chip, ctx, &r0, &q0_neg_frob2, &p0_pt));
            assert_eq!(lines0.len(), 91);

            let fixed_chip = ProvingFixedPairingChip::new(&fp_chip);
            let load_poly = |ctx: &mut Context<Fr>, vals: &[Fq]| -> Vec<FpPoint<Fr>> {
                vals.iter().map(|&v| fp_chip.load_private(ctx, v)).collect()
            };
            let load_const_poly = |ctx: &mut Context<Fr>, vals: &[Fq]| -> Vec<FpPoint<Fr>> {
                vals.iter().map(|&v| fp_chip.load_constant(ctx, v)).collect()
            };
            let load_step = |ctx: &mut Context<Fr>, s: &FusedStepWitness| LoadedFusedStep {
                q: load_poly(ctx, &s.q_poly),
                out: load_poly(ctx, &s.out_poly),
            };

            let alpha_beta_miller_pts =
                load_const_poly(ctx, &self.witness.alpha_beta_miller_poly);
            let c_pts = load_poly(ctx, &self.witness.c_poly);
            let cinv_pts = load_poly(ctx, &self.witness.cinv_poly);
            let q_inv_pts = load_poly(ctx, &self.witness.q_inv_poly);
            let zero = fp_chip.load_constant(ctx, Fq::zero());
            let w_pts = (0..12)
                .map(|i| {
                    if i % 2 == 0 {
                        fp_chip.load_private(ctx, self.witness.w_poly[i])
                    } else {
                        zero.clone()
                    }
                })
                .collect();

            let pi1_cinv_pts = fixed_chip.frobenius_map_poly11(ctx, &cinv_pts, 1);
            let pi2_c_pts = fixed_chip.frobenius_map_poly11(ctx, &c_pts, 2);
            let pi3_cinv_pts = fixed_chip.frobenius_map_poly11(ctx, &cinv_pts, 3);

            let loaded = LoadedGroth16Witness {
                alpha_beta_miller_pts,
                c_pts,
                cinv_pts,
                q_inv_pts,
                w_pts,
                pi1_cinv_pts,
                pi2_c_pts,
                pi3_cinv_pts,
                double_steps: self
                    .witness
                    .double_steps
                    .iter()
                    .map(|s| load_step(ctx, s))
                    .collect(),
                add_steps: self
                    .witness
                    .add_steps
                    .iter()
                    .map(|s| load_step(ctx, s))
                    .collect(),
                frob_line1_step: load_step(ctx, &self.witness.frob_line1_step),
                frob_line2_step: load_step(ctx, &self.witness.frob_line2_step),
                tail1_q: load_poly(ctx, &self.witness.tail1_step.q_poly),
                tail1_out: load_poly(ctx, &self.witness.tail1_step.out_poly),
                tail2_q: load_poly(ctx, &self.witness.tail2_step.q_poly),
            };

            (p1_pt, p2_pt, lines0, loaded)
        };

        layouter.assign_region(
            || "Knight-Bridge Single-Step Groth16 Pairing Check",
            |mut region| {
                let usable_rows = range_config.gate.max_rows;
                core.phase_manager[0].assign_raw(
                    &(range_config.gate.basic_gates[0].clone(), usable_rows),
                    &mut region,
                );
                assign_phase_lookups(range_config, &lookup_manager[0], &core, &mut region, 0);

                region.next_phase();

                config.q_challenge.enable(&mut region, 0)?;
                let ch_val: Value<Fr> = region.get_challenge(config.challenge);
                let ch_assigned = region.assign_advice(config.ch_advice, 0, ch_val);
                let ch_virt: AssignedValue<Fr> = core
                    .copy_manager
                    .lock()
                    .unwrap()
                    .load_external_assigned(ch_assigned);

                {
                    let ctx = core.main(1);
                    let fp_chip = FpChip::<Fr>::new(&range_chip, 88, 3);
                    let conv_chip = ChallengeConversionChip::new(&range_chip, &fp_chip);
                    let z_pt = conv_chip.process_challenge_bound(ctx, ch_virt);

                    let fixed_chip = ProvingFixedPairingChip::new(&fp_chip);
                    let dyn_chip = ProvingPairingChip::new(&fp_chip);

                    let (z_powers, z6_minus_9) = fixed_chip.compute_z_powers_up_to(ctx, &z_pt, 43);
                    let m_z = fixed_chip.eval_M(ctx, &z_powers[6]);
                    let pre_dyn = dyn_chip.precompute_dynamic_line_eval(ctx, &z_powers, &z6_minus_9);
                    let pre_1 = fixed_chip.precompute_pair_eval(ctx, &p1_pt, &z_powers, &z6_minus_9);
                    let pre_2 = fixed_chip.precompute_pair_eval(ctx, &p2_pt, &z_powers, &z6_minus_9);

                    let c_z = fixed_chip.dot_eval_poly(ctx, &loaded.c_pts, &z_powers);
                    let cinv_z = fixed_chip.dot_eval_poly(ctx, &loaded.cinv_pts, &z_powers);
                    let q_inv_z = fixed_chip.dot_eval_poly(ctx, &loaded.q_inv_pts, &z_powers);
                    fixed_chip.assert_invertibility(ctx, &c_z, &cinv_z, &q_inv_z, &m_z);

                    let mut acc_z = cinv_z.clone();
                    let mut line_idx = 0usize;
                    let mut dbl_idx = 0usize;
                    let mut add_idx = 0usize;

                    let eval_3_lines = |ctx: &mut Context<Fr>, l_idx: usize| {
                        let l0 = dyn_chip.eval_dynamic_line_fast(ctx, &lines0_dyn[l_idx], &pre_dyn);
                        let l1 = fixed_chip.eval_precomputed_line_fast(ctx, &lines_gamma[l_idx], &pre_1);
                        let l2 = fixed_chip.eval_precomputed_line_fast(ctx, &lines_delta[l_idx], &pre_2);
                        (l0, l1, l2)
                    };

                    for &naf in SIX_U_PLUS_2_NAF[..64].iter().rev() {
                        let (l0, l1, l2) = eval_3_lines(ctx, line_idx);
                        line_idx += 1;
                        let step = &loaded.double_steps[dbl_idx];
                        dbl_idx += 1;
                        let q_z = dot_eval_poly_safe(&fixed_chip, &fp_chip, ctx, &step.q, &z_powers);
                        let out_z = fixed_chip.dot_eval_poly(ctx, &step.out, &z_powers);
                        fixed_chip.assert_poly_mul_identity_zero(
                            ctx,
                            &[&acc_z, &acc_z, &l0, &l1, &l2],
                            &out_z,
                            &q_z,
                            &m_z,
                        );
                        acc_z = out_z;

                        if naf != 0 {
                            let c_fac_z = if naf == 1 { &cinv_z } else { &c_z };
                            let (l0, l1, l2) = eval_3_lines(ctx, line_idx);
                            line_idx += 1;
                            let step = &loaded.add_steps[add_idx];
                            add_idx += 1;
                            let q_z =
                                dot_eval_poly_safe(&fixed_chip, &fp_chip, ctx, &step.q, &z_powers);
                            let out_z = fixed_chip.dot_eval_poly(ctx, &step.out, &z_powers);
                            fixed_chip.assert_poly_mul_identity_zero(
                                ctx,
                                &[&acc_z, c_fac_z, &l0, &l1, &l2],
                                &out_z,
                                &q_z,
                                &m_z,
                            );
                            acc_z = out_z;
                        }
                    }
                    assert_eq!(line_idx, 89);

                    for (idx_line, step) in [
                        (89usize, &loaded.frob_line1_step),
                        (90usize, &loaded.frob_line2_step),
                    ] {
                        let (l0, l1, l2) = eval_3_lines(ctx, idx_line);
                        let q_z =
                            dot_eval_poly_safe(&fixed_chip, &fp_chip, ctx, &step.q, &z_powers);
                        let out_z = fixed_chip.dot_eval_poly(ctx, &step.out, &z_powers);
                        fixed_chip.assert_poly_mul_identity_zero(
                            ctx,
                            &[&acc_z, &l0, &l1, &l2],
                            &out_z,
                            &q_z,
                            &m_z,
                        );
                        acc_z = out_z;
                    }

                    let ab_z = fixed_chip.dot_eval_poly(ctx, &loaded.alpha_beta_miller_pts, &z_powers);
                    let pi1_z = fixed_chip.dot_eval_poly(ctx, &loaded.pi1_cinv_pts, &z_powers);
                    let pi2_z = fixed_chip.dot_eval_poly(ctx, &loaded.pi2_c_pts, &z_powers);
                    let pi3_z = fixed_chip.dot_eval_poly(ctx, &loaded.pi3_cinv_pts, &z_powers);
                    let w_z = fixed_chip.dot_eval_poly(ctx, &loaded.w_pts, &z_powers);

                    // One shared Frobenius tail folding precomputed f(-alpha, beta)
                    let q_t1 = fixed_chip.dot_eval_poly(ctx, &loaded.tail1_q, &z_powers);
                    let out_t1 = fixed_chip.dot_eval_poly(ctx, &loaded.tail1_out, &z_powers);
                    fixed_chip.assert_poly_mul_identity_zero(
                        ctx,
                        &[&acc_z, &ab_z, &pi1_z],
                        &out_t1,
                        &q_t1,
                        &m_z,
                    );
                    acc_z = out_t1;

                    let q_t2 = fixed_chip.dot_eval_poly(ctx, &loaded.tail2_q, &z_powers);
                    let one_z = fp_chip.load_constant(ctx, Fq::one());
                    fixed_chip.assert_poly_mul_identity_zero(
                        ctx,
                        &[&acc_z, &pi2_z, &pi3_z, &w_z],
                        &one_z,
                        &q_t2,
                        &m_z,
                    );
                }

                let p0_adv = core.phase_manager[0].total_advice();
                let p1_adv = core.phase_manager[1].total_advice();
                let p0_lkp = lookup_manager[0].total_rows();
                let p1_lkp = lookup_manager[1].total_rows();
                if let Ok(mut slot) = self.stats_out.lock() {
                    *slot = Some(Halo2CircuitStats {
                        degree_k: self.k as u32,
                        phase0_advice_cells: p0_adv,
                        phase1_advice_cells: p1_adv,
                        phase0_lookup_cells: p0_lkp,
                        phase1_lookup_cells: p1_lkp,
                        total_advice_cells: p0_adv + p1_adv,
                        total_lookup_cells: p0_lkp + p1_lkp,
                        total_cells: p0_adv + p1_adv + p0_lkp + p1_lkp,
                        circuit_verify_ms: 0.0,
                        mode: String::new(),
                        shplonk_proof_bytes: None,
                    });
                }

                core.phase_manager[1].assign_raw(
                    &(range_config.gate.basic_gates[1].clone(), usable_rows),
                    &mut region,
                );
                assign_phase_lookups(range_config, &lookup_manager[1], &core, &mut region, 1);
                core.copy_manager.assign_raw(&range_config.gate.constants, &mut region);
                Ok(())
            },
        )?;

        Ok(())
    }
}

/// Apples-to-apples regular non-native `PairingChip` Groth16 baseline (`88x3` limbs, `lookup_bits=14`)
/// verifying the exact same 4-pair Groth16 equation via `multi_miller_loop` + `final_exp`.
#[derive(Clone)]
pub struct StandardGroth16BaselineCircuit {
    pub k: usize,
    pub pi_a: G1Affine,
    pub pi_b: G2Affine,
    pub neg_alpha: G1Affine,
    pub beta: G2Affine,
    pub neg_vk_x: G1Affine,
    pub gamma: G2Affine,
    pub neg_pi_c: G1Affine,
    pub delta: G2Affine,
    pub stats_out: Arc<Mutex<Option<Halo2CircuitStats>>>,
}

impl Circuit<Fr> for StandardGroth16BaselineCircuit {
    type Config = RangeConfig<Fr>;
    type FloorPlanner = SimpleFloorPlanner;
    type Params = ();

    fn without_witnesses(&self) -> Self {
        Self {
            k: self.k,
            pi_a: G1Affine::generator(),
            pi_b: G2Affine::generator(),
            neg_alpha: G1Affine::generator(),
            beta: self.beta,
            neg_vk_x: G1Affine::generator(),
            gamma: self.gamma,
            neg_pi_c: G1Affine::generator(),
            delta: self.delta,
            stats_out: Arc::new(Mutex::new(None)),
        }
    }

    fn configure(meta: &mut ConstraintSystem<Fr>) -> Self::Config {
        let gate_params = FlexGateConfigParams {
            k: 18,
            num_advice_per_phase: vec![40],
            num_fixed: 1,
        };
        RangeConfig::configure(meta, gate_params, &[8], 14)
    }

    fn synthesize(&self, range_config: Self::Config, mut layouter: impl Layouter<Fr>) -> Result<(), Error> {
        range_config.load_lookup_table(&mut layouter)?;
        let mut core = MultiPhaseCoreManager::new(false);
        let lookup_manager = [(); 3].map(|_| LookupAnyManager::new(false, core.copy_manager.clone()));
        let range_chip = RangeChip::new(range_config.lookup_bits(), lookup_manager.clone());

        {
            let ctx = core.main(0);
            let fp_chip = FpChip::<Fr>::new(&range_chip, 88, 3);
            let g1_chip = EccChip::new(&fp_chip);
            let p0 = g1_chip.load_private_unchecked(ctx, (self.pi_a.x, self.pi_a.y));
            assert_g1_on_curve(&fp_chip, ctx, &p0);
            let p1 = g1_chip.load_private_unchecked(ctx, (self.neg_alpha.x, self.neg_alpha.y));
            assert_g1_on_curve(&fp_chip, ctx, &p1);
            let p2 = g1_chip.load_private_unchecked(ctx, (self.neg_vk_x.x, self.neg_vk_x.y));
            assert_g1_on_curve(&fp_chip, ctx, &p2);
            let p3 = g1_chip.load_private_unchecked(ctx, (self.neg_pi_c.x, self.neg_pi_c.y));
            assert_g1_on_curve(&fp_chip, ctx, &p3);

            let fp2_chip = Fp2Chip::new(&fp_chip);
            let g2_chip = EccChip::new(&fp2_chip);
            let q0 = g2_chip.load_private_unchecked(ctx, (self.pi_b.x, self.pi_b.y));
            assert_g2_on_curve_and_subgroup(&fp2_chip, ctx, &q0);
            let q1 = g2_chip.load_private_unchecked(ctx, (self.beta.x, self.beta.y));
            assert_g2_on_curve_and_subgroup(&fp2_chip, ctx, &q1);
            let q2 = g2_chip.load_private_unchecked(ctx, (self.gamma.x, self.gamma.y));
            assert_g2_on_curve_and_subgroup(&fp2_chip, ctx, &q2);
            let q3 = g2_chip.load_private_unchecked(ctx, (self.delta.x, self.delta.y));
            assert_g2_on_curve_and_subgroup(&fp2_chip, ctx, &q3);

            let pairing_chip = PairingChip::new(&fp_chip);
            let f = pairing_chip.multi_miller_loop(ctx, vec![(&p0, &q0), (&p1, &q1), (&p2, &q2), (&p3, &q3)]);
            let out = pairing_chip.final_exp(ctx, f);

            let one = fp_chip.load_constant(ctx, Fq::one());
            let zero = fp_chip.load_constant(ctx, Fq::zero());
            fp_chip.assert_equal(ctx, &out.0[0], &one);
            for i in 1..12 {
                fp_chip.assert_equal(ctx, &out.0[i], &zero);
            }
        }

        let adv = core.phase_manager[0].total_advice();
        let lkp = lookup_manager[0].total_rows();
        if let Ok(mut slot) = self.stats_out.lock() {
            *slot = Some(Halo2CircuitStats {
                degree_k: self.k as u32,
                phase0_advice_cells: adv,
                phase1_advice_cells: 0,
                phase0_lookup_cells: lkp,
                phase1_lookup_cells: 0,
                total_advice_cells: adv,
                total_lookup_cells: lkp,
                total_cells: adv + lkp,
                circuit_verify_ms: 0.0,
                mode: "halo2-standard-pairing-baseline".to_string(),
                shplonk_proof_bytes: None,
            });
        }

        layouter.assign_region(
            || "Standard 4-Pair Groth16 Pairing Baseline",
            |mut region| {
                let usable_rows = range_config.gate.max_rows;
                core.phase_manager[0].assign_raw(
                    &(range_config.gate.basic_gates[0].clone(), usable_rows),
                    &mut region,
                );
                assign_phase_lookups(&range_config, &lookup_manager[0], &core, &mut region, 0);
                core.copy_manager.assign_raw(&range_config.gate.constants, &mut region);
                Ok(())
            },
        )?;
        Ok(())
    }
}

/// Runs the apples-to-apples regular `PairingChip` 4-pair Groth16 baseline (`MockProver`).
pub fn run_standard_groth16_baseline(
    pi_a: G1Affine,
    pi_b: G2Affine,
    neg_alpha: G1Affine,
    beta: G2Affine,
    neg_vk_x: G1Affine,
    gamma: G2Affine,
    neg_pi_c: G1Affine,
    delta: G2Affine,
) -> Result<Halo2CircuitStats> {
    let start = Instant::now();
    let stats_slot = Arc::new(Mutex::new(None));
    let k = 18usize;
    let circuit = StandardGroth16BaselineCircuit {
        k,
        pi_a,
        pi_b,
        neg_alpha,
        beta,
        neg_vk_x,
        gamma,
        neg_pi_c,
        delta,
        stats_out: Arc::clone(&stats_slot),
    };
    let prover = MockProver::run(k as u32, &circuit, vec![])
        .map_err(|e| anyhow::anyhow!("Standard MockProver::run failed: {e:?}"))?;
    prover
        .verify()
        .map_err(|errs| anyhow::anyhow!("Standard baseline circuit failure: {errs:?}"))?;
    let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;
    let mut stats = stats_slot
        .lock()
        .map_err(|_| anyhow::anyhow!("stats lock poisoned"))?
        .clone()
        .unwrap_or_default();
    stats.circuit_verify_ms = elapsed_ms;
    Ok(stats)
}

/// Executes the real 2-phase Halo2 witness-assisted Groth16 pairing circuit (`MockProver` by default,
/// or full KZG SHPLONK `create_proof` + `verify_proof` when `run_shplonk` is enabled).
pub fn run_halo2_groth16_circuit(
    pi_a: G1Affine,
    pi_b: G2Affine,
    neg_alpha: G1Affine,
    beta: G2Affine,
    neg_vk_x: G1Affine,
    gamma: G2Affine,
    neg_pi_c: G1Affine,
    delta: G2Affine,
    run_shplonk: bool,
) -> Result<Halo2CircuitStats> {
    let start = Instant::now();
    let witness = generate_groth16_pairing_witness(
        pi_a, pi_b, neg_alpha, beta, neg_vk_x, gamma, neg_pi_c, delta,
    )?;
    let stats_slot = Arc::new(Mutex::new(None));
    let k = 17usize;
    let circuit = KnightGroth16PairingCircuit {
        k,
        pi_a,
        pi_b,
        neg_vk_x,
        gamma,
        neg_pi_c,
        delta,
        witness,
        stats_out: Arc::clone(&stats_slot),
    };

    let mut proof_bytes: Option<usize> = None;
    let mode_label;

    if run_shplonk {
        let params: ParamsKZG<Bn256> = gen_srs(k as u32);
        let empty = circuit.without_witnesses();
        let vk = keygen_vk(&params, &empty).map_err(|e| anyhow::anyhow!("keygen_vk failed: {e:?}"))?;
        let pk = keygen_pk(&params, vk, &empty).map_err(|e| anyhow::anyhow!("keygen_pk failed: {e:?}"))?;

        let mut transcript = Blake2bWrite::<_, _, Challenge255<_>>::init(vec![]);
        let rng = rand::rngs::OsRng;
        create_proof::<
            KZGCommitmentScheme<Bn256>,
            ProverSHPLONK<'_, Bn256>,
            Challenge255<_>,
            _,
            Blake2bWrite<Vec<u8>, G1Affine, _>,
            _,
        >(&params, &pk, &[circuit], &[&[]], rng, &mut transcript)
        .map_err(|e| anyhow::anyhow!("SHPLONK create_proof failed: {e:?}"))?;
        let proof = transcript.finalize();
        proof_bytes = Some(proof.len());

        let mut v_transcript = Blake2bRead::<_, _, Challenge255<_>>::init(&proof[..]);
        let strategy = SingleStrategy::new(&params);
        verify_proof::<
            KZGCommitmentScheme<Bn256>,
            VerifierSHPLONK<'_, Bn256>,
            Challenge255<G1Affine>,
            Blake2bRead<&[u8], G1Affine, Challenge255<G1Affine>>,
            SingleStrategy<'_, Bn256>,
        >(params.verifier_params(), pk.get_vk(), strategy, &[&[]], &mut v_transcript)
        .map_err(|e| anyhow::anyhow!("SHPLONK verify_proof failed: {e:?}"))?;
        mode_label = "halo2-kzg-shplonk".to_string();
    } else {
        let prover = MockProver::run(k as u32, &circuit, vec![])
            .map_err(|e| anyhow::anyhow!("MockProver::run failed: {e:?}"))?;
        prover
            .verify()
            .map_err(|errs| anyhow::anyhow!("Halo2 circuit constraint failure: {errs:?}"))?;
        mode_label = "halo2-mock-prover".to_string();
    }

    let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;
    let mut stats = stats_slot
        .lock()
        .map_err(|_| anyhow::anyhow!("stats lock poisoned"))?
        .clone()
        .unwrap_or_default();
    stats.circuit_verify_ms = elapsed_ms;
    stats.mode = mode_label;
    stats.shplonk_proof_bytes = proof_bytes;
    Ok(stats)
}
