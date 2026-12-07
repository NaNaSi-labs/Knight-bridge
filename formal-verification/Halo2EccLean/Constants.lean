/-!
# Halo2EccLean.Constants

Exact BN254 curve constants matching `halo2-ecc/src/bn254/challenge.rs` and `polynomial.rs`.
Every arithmetic property of these constants (`BN254_R < BN254_P`, 88-bit limb reconstruction,
and absence of 88-bit overflow on `r_limb + 1`) is kernel-checked via `decide`.
-/

namespace Halo2EccLean

/-- BN254 base field prime p = Fq::MODULUS (254 bits). -/
def BN254_P : Nat :=
  21888242871839275222246405745257275088696311157297823662689037894645226208583

/-- BN254 scalar field prime r = Fr::MODULUS (matches `R_STR` in `challenge.rs`). -/
def BN254_R : Nat :=
  21888242871839275222246405745257275088548364400416034343698204186575808495617

/-- 2^88 limb base used throughout `FpChip` and `ChallengeConversionChip`. -/
def LIMB_BASE : Nat := 2 ^ 88

/-- 88-bit limbs of `BN254_R` (matching `ChallengeConversionChip::new`). -/
def rLimb0 : Nat := BN254_R % LIMB_BASE
def rLimb1 : Nat := (BN254_R / LIMB_BASE) % LIMB_BASE
def rLimb2 : Nat := BN254_R / (LIMB_BASE * LIMB_BASE)

/-- Minimal polynomial modulus M(X) = X^12 - 18*X^6 + 82 coefficients. -/
def M_COEFF_6 : Nat := 18
def M_COEFF_0 : Nat := 82

theorem bn254_r_lt_p : BN254_R < BN254_P := by decide

theorem bn254_r_gt_zero : 0 < BN254_R := by decide

theorem bn254_r_reconstruct :
    rLimb0 + rLimb1 * LIMB_BASE + rLimb2 * (LIMB_BASE * LIMB_BASE) = BN254_R := by
  decide

/-- Crucial safety condition for `ChallengeConversionChip::enforce_less_than_r`:
    `RangeChip::is_less_than(z_limb, Constant(r_limb) + borrow, 88)` requires both
    arguments to fit in 88 bits (`< 2^88`), even when `borrow = 1`.
    We formally verify `r_limb + 1 < 2^88` for all three BN254 limbs. -/
theorem bn254_r_limbs_no_overflow :
    rLimb0 + 1 < LIMB_BASE ∧ rLimb1 + 1 < LIMB_BASE ∧ rLimb2 + 1 < LIMB_BASE := by
  decide

end Halo2EccLean
