# Halo2-ECC Lean 4 Formal Verification (`halo2-ecc-lean`)

Zero-dependency **Lean 4 (`v4.36.0`)** formal verification suite for the BN254 hinted pairing check and canonical challenge conversion implemented in `halo2-ecc/src/bn254/`.

Every theorem in this package compiles cleanly with **zero `sorry` placeholders** and **zero custom `axiom` assumptions**, verified solely against Lean 4's trusted kernel.

---

## 1. Directory Structure & Rust Correspondence

| Lean Module | Rust Target | Proven Theorems |
|---|---|---|
| `Halo2EccLean/Algebra.lean` | Core field/ring traits | `CommRing`, `IntegralDomain`, `powRing_add`, `ofNatRing` homomorphisms |
| `Halo2EccLean/Constants.lean` | `challenge.rs`, `polynomial.rs` | `bn254_r_lt_p`, `bn254_r_reconstruct`, `bn254_r_limbs_no_overflow` ($r_i + 1 < 2^{88}$) |
| `Halo2EccLean/Challenge.lean` | `ChallengeConversionChip` | `borrowChain_iff_lt`, `bn254_enforce_less_than_r_correct`, `canonical_injection_unique` |
| `Halo2EccLean/Polynomial.lean` | `polynomial.rs`, `ProvingFixedPairingChip` | `hornerEval_eq_polyEval`, `polyEval_mul`, `polyDivByM_correct`, `polyDivByM_lengths` |
| `Halo2EccLean/TowerIso.lean` | `proving_fixed_pairing.rs` | `poly11ToFq12_fq12ToPoly11`, `fq12ToPoly11_poly11ToFq12`, `subfield_fp6_iff`, `evalPrecomputedLineAtZ_eq_evalFq12`, `evalFq12_mul_of_evalM_zero` |
| `Halo2EccLean/Soundness.lean` | 2-Phase Schwartz-Zippel protocol | `roots_card_lt_length`, `identity_schwartz_zippel_soundness` ($\le 22$ bad challenges), `FixedPairingSpec` |

---

## 2. How to Run & Inspect (For Rust Developers)

Lean 4 toolchain (`v4.36.0`) is installed via `elan` at `~/.elan`.

### CLI Build & Verification
```bash
cd halo2-lib/halo2-ecc-lean
~/.elan/bin/lake build
```
If `Build completed successfully (16 jobs)` prints with exit code 0, Lean's kernel has type-checked every single proof.

### Interactive Inspection in VS Code
1. Install the **Lean 4** extension (`leanprover.lean4`) in VS Code.
2. Open any `.lean` file in `halo2-lib/halo2-ecc-lean/Halo2EccLean/`.
3. Open the **Lean Infoview** panel (`Ctrl+Shift+Enter`). Placing your cursor on any line inside a `theorem ... := by ...` block shows the exact remaining proof obligations—analogous to reading compiler errors/types live with `rust-analyzer`.

---

## 3. Summary of Verified Guarantees

1. **No 88-Bit Overflow in `enforce_less_than_r` (`Constants.lean`)**:
   `bn254_r_limbs_no_overflow` kernel-checks via `decide` that for all three 88-bit limbs of `BN254_R`, $r_i + 1 < 2^{88}$, guaranteeing `RangeChip::is_less_than(z_limb, Constant(r_limb) + borrow, 88)` never wraps.
2. **Exact Borrow-Chain Equivalence (`Challenge.lean`)**:
   `bn254_enforce_less_than_r_correct` proves for all $z_0, z_1 < 2^{88}$ that the borrow chain outputs `1` **if and only if** $z_0 + z_1 2^{88} + z_2 2^{176} < r$.
3. **Alias-Free Challenge Injection (`Challenge.lean`)**:
   `canonical_injection_unique` proves that since $r < p$, distinct canonical challenges in $[0, r)$ never collide modulo $p$.
4. **Polynomial Division & Horner Correctness (`Polynomial.lean`)**:
   `polyDivByM_correct` proves `poly_div_by_M` satisfies $P(z) = Q(z)M(z) + R(z)$ universally for every degree-22 polynomial, and `hornerEval_eq_polyEval` proves Horner evaluation matches the power sum.
5. **BN254 Tower Isomorphism, Subfield Check, and Line Evaluation (`TowerIso.lean`)**:
   - `fq12ToPoly11` and `poly11ToFq12` are mutual inverses.
   - `subfield_fp6_iff` proves $f \in \mathbb{F}_{p^6} \iff$ odd-indexed coefficients `[1, 3, 5, 7, 9, 11]` vanish.
   - `evalPrecomputedLineAtZ_eq_evalFq12` proves scalar evaluation of both `Double` and `Add` precomputed lines equals evaluating the embedded $\mathbb{F}_{p^{12}}$ sparse element at $z$.
   - `evalFq12_mul_of_evalM_zero` proves $\mathbb{F}_{p^{12}}$ multiplication is preserved at roots of $M(X) = X^{12} - 18X^6 + 82$.
6. **Schwartz-Zippel Soundness Bound (`Soundness.lean`)**:
   `identity_schwartz_zippel_soundness` proves without external axioms that if Phase 0 polynomials $(A, B, C, Q)$ fail $A(X)B(X) - C(X) = Q(X)M(X)$, at most 22 distinct challenges $z$ can pass the Phase 1 Horner check.

---

## 4. Production-Readiness Gaps Identified for Rust Hardening

Formalizing the specification (`FixedPairingSpec`) highlights the remaining Rust engineering tasks required to make `ProvingFixedPairingChip` fully end-to-end production-ready:

1. **Bind Halo2 `Challenge` Cell to `ChallengeConversionChip`**:
   In `challenge.rs::process_challenge`, `ch_cell = ctx.load_witness(ch)` currently loads the challenge as an unconstrained advice cell rather than copy/gate-constraining it to Halo2's Phase-1 `Challenge` column (`meta.query_challenge`).
2. **Wire Full 91-Step Miller Accumulator Chain + Frobenius Tail**:
   Wire all 91 precomputed line steps (`C_{i-1} * L_i = C_i mod M` with `C_{i-1}` cells directly linked to `A_i`) plus the constant-matrix Frobenius factors $\pi^1(c^{-1}), \pi^2(c), \pi^3(c^{-1})$ and final assertion `C_final = [1, 0, ..., 0]`.
3. **Add `c * c_inv` Invertibility & Subfield `w` Links into Accumulator**:
   Ensure the exact `c`, `c_inv`, and `w` cells validated by `assert_invertibility` and `assert_subfield_fp6` are the exact operand cells folded into the final exponentiation accumulator steps.
4. **Full Witness Mutation Test Suite**:
   Run automated single-cell mutation testing across every loaded Phase 0 witness cell to empirically verify zero unconstrained cells remain.
