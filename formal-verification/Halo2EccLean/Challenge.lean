import Halo2EccLean.Constants

/-!
# Halo2EccLean.Challenge

Formal verification of `ChallengeConversionChip` (`halo2-ecc/src/bn254/challenge.rs`):
1. Proves that the 3-limb borrow-propagation chain (`enforce_less_than_r`) holds
   IF AND ONLY IF `z0 + z1 * 2^88 + z2 * 2^176 < r0 + r1 * 2^88 + r2 * 2^176`.
2. Proves canonical injection uniqueness: no two distinct integers in `[0, BN254_R)`
   collide modulo `BN254_P` (eliminating alias forgery attacks).
-/

namespace Halo2EccLean

/-- Models `ChallengeConversionChip::enforce_less_than_r` for 3 limbs.
    Returns `true` iff the final borrow `b2` equals `1`. -/
def borrowChain (r0 r1 r2 z0 z1 z2 : Nat) : Bool :=
  let b0 : Bool := decide (z0 < r0)
  let b1 : Bool := decide (z1 < r1 + if b0 then 1 else 0)
  let b2 : Bool := decide (z2 < r2 + if b1 then 1 else 0)
  b2

/-- Reconstruct a 3-limb integer in base `B` (for BN254, `B = 2^88`). -/
def limbsToNat (B a0 a1 a2 : Nat) : Nat :=
  a0 + a1 * B + a2 * (B * B)

/-- Two-limb borrow lemma: `z1 < r1 + (z0 < r0 ? 1 : 0)` iff `z0 + z1*B < r0 + r1*B`. -/
theorem borrow2_iff_lt (B r0 r1 z0 z1 : Nat)
    (hz0 : z0 < B) (hr0 : r0 < B) :
    (z1 < r1 + if z0 < r0 then 1 else 0) ↔ (z0 + z1 * B < r0 + r1 * B) := by
  by_cases h0 : z0 < r0
  · simp only [h0, ↓reduceIte]
    constructor
    · intro h1
      have hle : z1 ≤ r1 := Nat.lt_succ_iff.mp h1
      by_cases heq : z1 = r1
      · subst heq; omega
      · have hlt : z1 + 1 ≤ r1 := by omega
        have hmul : (z1 + 1) * B ≤ r1 * B := Nat.mul_le_mul_right B hlt
        rw [Nat.add_mul, Nat.one_mul] at hmul
        omega
    · intro hlt
      by_cases h1 : z1 < r1 + 1
      · exact h1
      · have hge : r1 + 1 ≤ z1 := by omega
        have hmul : (r1 + 1) * B ≤ z1 * B := Nat.mul_le_mul_right B hge
        rw [Nat.add_mul, Nat.one_mul] at hmul
        omega
  · simp only [h0, ↓reduceIte, Nat.add_zero]
    constructor
    · intro h1
      have hmul : (z1 + 1) * B ≤ r1 * B := Nat.mul_le_mul_right B h1
      rw [Nat.add_mul, Nat.one_mul] at hmul
      omega
    · intro hlt
      by_cases h1 : z1 < r1
      · exact h1
      · have hge : r1 ≤ z1 := by omega
        have hmul : r1 * B ≤ z1 * B := Nat.mul_le_mul_right B hge
        omega

/-- Main 3-limb borrow-propagation theorem:
    For any 88-bit bounded limbs `z0, z1, z2 < 2^88` and `r0, r1, r2 < 2^88`,
    `borrowChain r0 r1 r2 z0 z1 z2 = true` IF AND ONLY IF
    `z0 + z1*2^88 + z2*2^176 < r0 + r1*2^88 + r2*2^176`. -/
theorem borrowChain_iff_lt (B r0 r1 r2 z0 z1 z2 : Nat)
    (hz0 : z0 < B) (hz1 : z1 < B) (hr0 : r0 < B) (hr1 : r1 < B) :
    borrowChain r0 r1 r2 z0 z1 z2 = true ↔
      limbsToNat B z0 z1 z2 < limbsToNat B r0 r1 r2 := by
  unfold borrowChain limbsToNat
  simp only [decide_eq_true_eq]
  have htwo := borrow2_iff_lt B r0 r1 z0 z1 hz0 hr0
  have hsum_z : z0 + z1 * B < B * B := by
    have hmul : (z1 + 1) * B ≤ B * B := Nat.mul_le_mul_right B hz1
    rw [Nat.add_mul, Nat.one_mul] at hmul
    omega
  have hsum_r : r0 + r1 * B < B * B := by
    have hmul : (r1 + 1) * B ≤ B * B := Nat.mul_le_mul_right B hr1
    rw [Nat.add_mul, Nat.one_mul] at hmul
    omega
  by_cases h1 : (z1 < r1 + if z0 < r0 then 1 else 0)
  · have hlt2 := htwo.mp h1
    simp only [h1, ↓reduceIte]
    constructor
    · intro h2
      have hle : z2 ≤ r2 := Nat.lt_succ_iff.mp h2
      by_cases heq : z2 = r2
      · subst heq; omega
      · have hlt : z2 + 1 ≤ r2 := by omega
        have hmul : (z2 + 1) * (B * B) ≤ r2 * (B * B) := Nat.mul_le_mul_right (B * B) hlt
        rw [Nat.add_mul, Nat.one_mul] at hmul
        omega
    · intro _
      by_cases h2 : z2 < r2 + 1
      · exact h2
      · have hge : r2 + 1 ≤ z2 := by omega
        have hmul : (r2 + 1) * (B * B) ≤ z2 * (B * B) := Nat.mul_le_mul_right (B * B) hge
        rw [Nat.add_mul, Nat.one_mul] at hmul
        omega
  · simp only [h1, ↓reduceIte, Nat.add_zero]
    have hge2 : r0 + r1 * B ≤ z0 + z1 * B := by
      by_cases hlt2 : z0 + z1 * B < r0 + r1 * B
      · exact absurd (htwo.mpr hlt2) h1
      · omega
    constructor
    · intro h2
      have hmul : (z2 + 1) * (B * B) ≤ r2 * (B * B) := Nat.mul_le_mul_right (B * B) h2
      rw [Nat.add_mul, Nat.one_mul] at hmul
      omega
    · intro hlt3
      by_cases h2 : z2 < r2
      · exact h2
      · have hge : r2 ≤ z2 := by omega
        have hmul : r2 * (B * B) ≤ z2 * (B * B) := Nat.mul_le_mul_right (B * B) hge
        omega

/-- Specialization to BN254's exact `LIMB_BASE = 2^88` and `rLimb0, rLimb1, rLimb2`. -/
theorem bn254_enforce_less_than_r_correct (z0 z1 z2 : Nat)
    (hz0 : z0 < LIMB_BASE) (hz1 : z1 < LIMB_BASE) :
    borrowChain rLimb0 rLimb1 rLimb2 z0 z1 z2 = true ↔
      limbsToNat LIMB_BASE z0 z1 z2 < BN254_R := by
  have hr0 : rLimb0 < LIMB_BASE := by decide
  have hr1 : rLimb1 < LIMB_BASE := by decide
  have h := borrowChain_iff_lt LIMB_BASE rLimb0 rLimb1 rLimb2 z0 z1 z2 hz0 hz1 hr0 hr1
  rw [show limbsToNat LIMB_BASE rLimb0 rLimb1 rLimb2 = BN254_R from by
    unfold limbsToNat; exact bn254_r_reconstruct] at h
  exact h

/-- Canonical injection uniqueness (no alias attacks):
    If `0 ≤ z < BN254_R` and `0 ≤ z' < BN254_R` have equal residues mod `BN254_P`,
    then `z = z'`. -/
theorem canonical_injection_unique (z z' : Nat)
    (hz : z < BN254_R) (hz' : z' < BN254_R)
    (hmod : z % BN254_P = z' % BN254_P) : z = z' := by
  have hrp : BN254_R < BN254_P := bn254_r_lt_p
  have hzp : z < BN254_P := Nat.lt_trans hz hrp
  have hz'p : z' < BN254_P := Nat.lt_trans hz' hrp
  rw [Nat.mod_eq_of_lt hzp, Nat.mod_eq_of_lt hz'p] at hmod
  exact hmod

end Halo2EccLean
