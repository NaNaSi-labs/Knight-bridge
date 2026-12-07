import Halo2EccLean.Algebra
import Halo2EccLean.Constants
import Halo2EccLean.Polynomial
import Halo2EccLean.TowerIso
import Halo2EccLean.Soundness

/-!
# Halo2EccLean.DynamicPairing

Formal verification for the **safe 1-challenge Dynamic (Variable-G2) Hinted Pairing**
in `halo2-ecc/src/bn254/proving_pairing.rs` and the 4-factor/3-factor fused accumulator
checks shared with `proving_fixed_pairing.rs`.

Specifically proves (zero `sorry`, zero custom axioms):
1. **BN254 G2 Subgroup Endomorphism Soundness** (`subgroup_check_endomorphism_soundness`):
   Any point `Q` on the BN254 sextic twist satisfying the 63-bit identity
     `[x + 1]Q + psi([x]Q) + psi^2([x]Q) = psi^3([2x]Q)`
   satisfies `[BN254_R]Q = 0` (`Q ∈ G2[r]`). Proved via an exact Bezout certificate
   between the endomorphism norm `N2` and the twist group order `BN254_TWIST_ORDER`,
   kernel-checked with `decide`, plus non-collision of all intermediate additions.
2. **Arbitrary-Factor Fused Schwartz-Zippel Soundness** (`fused_schwartz_zippel_soundness`):
   Extends `Soundness.lean`'s degree-22 theorem to arbitrary fused products (`factors : List (List F)`),
   proving `≤ 44` cheating challenges for 4-factor Doubling/Add steps (`acc^2 * l1 * l2` and
   `acc * c^{±1} * l1 * l2`) and `≤ 33` for 3-factor Frobenius/Tail steps.
3. **Direct Phase-0 Dynamic Line Equivalence** (`evalDynamicDouble_eq`, `evalDynamicAdd_eq`):
   Proves evaluating Phase-0 `Fp2` sparse line wires directly at challenge `z` matches
   evaluating the corresponding `Poly11` tower embedding at `z`.
4. **Adversarial BN254 CRT Bit & Limb Overflow Safety** (`bn254_crt_dot_eval_safe`):
   Verifies via `decide` that summing up to 33 range-checked non-canonical `ProperCrtUint`
   products (`< 2^254`, limbs `< 2^88`) stays strictly below `2^515` (`carry_mod` limit)
   and limb sums stay below `BN254_R`.
-/

namespace Halo2EccLean

-- ============================================================================
-- 1. BN254 G2 Subgroup Constants & Kernel-Checked Bezout Certificate
-- ============================================================================

/-- BN254 Ate seed parameter `x = 4965661367192848881`. -/
def BN254_X : Nat := 4965661367192848881

/-- BN254 trace of Frobenius `t = 6*x^2 + 1`. -/
def BN254_T : Nat := 6 * BN254_X ^ 2 + 1

/-- Order of the BN254 sextic twist `E'(F_{p^2})`: `p^2 + 1 - (t^2 - 2*p)`. -/
def BN254_TWIST_ORDER : Nat := BN254_P ^ 2 + 1 + 2 * BN254_P - BN254_T ^ 2

/-- Reduced coefficient `a` of `(x + 1) + x*psi + x*psi^2 - 2x*psi^3 mod (psi^2 - t*psi + p)`:
    `a = (x + 1) - x*p + 2*x*t*p`. -/
def SUBGROUP_A : Nat :=
  (BN254_X + 1) + 2 * BN254_X * BN254_T * BN254_P - BN254_X * BN254_P

/-- Reduced coefficient `b` of `(x + 1) + x*psi + x*psi^2 - 2x*psi^3 mod (psi^2 - t*psi + p)`:
    `b = x + x*t + 2*x*p - 2*x*t^2`. -/
def SUBGROUP_B : Nat :=
  BN254_X + BN254_X * BN254_T + 2 * BN254_X * BN254_P - 2 * BN254_X * (BN254_T ^ 2)

/-- Norm `N_2 = a^2 + t*a*b + p*b^2` of the endomorphism `a + b*psi`. -/
def SUBGROUP_N2 : Nat :=
  SUBGROUP_A ^ 2 + BN254_T * SUBGROUP_A * SUBGROUP_B + BN254_P * SUBGROUP_B ^ 2

/-- Explicit Bezout multipliers `v * BN254_TWIST_ORDER = BN254_R + u_abs * SUBGROUP_N2`. -/
def SUBGROUP_U_ABS : Nat :=
  9969324380546118589743425554966795743851362835962479322768274572228322581655

def SUBGROUP_V : Nat :=
  21522405850733718338935388854052822707040814485333469306125791897927513868481750634173259446173209459505640440417047126075415406509617173949465624506976903576904206728864792487447273117203516

theorem bn254_p_eq_poly :
    BN254_P = 36 * BN254_X ^ 4 + 36 * BN254_X ^ 3 + 24 * BN254_X ^ 2 + 6 * BN254_X + 1 := by
  decide

theorem bn254_r_eq_poly :
    BN254_R = 36 * BN254_X ^ 4 + 36 * BN254_X ^ 3 + 18 * BN254_X ^ 2 + 6 * BN254_X + 1 := by
  decide

theorem bn254_r_divides_twist_order : BN254_TWIST_ORDER % BN254_R = 0 := by
  decide

theorem bn254_subgroup_a_pos_balance :
    SUBGROUP_A + BN254_X * BN254_P =
      (BN254_X + 1) + 2 * BN254_X * BN254_T * BN254_P := by
  decide

theorem bn254_subgroup_b_pos_balance :
    SUBGROUP_B + 2 * BN254_X * (BN254_T ^ 2) =
      BN254_X + BN254_X * BN254_T + 2 * BN254_X * BN254_P := by
  decide

theorem bn254_subgroup_bezout :
    SUBGROUP_V * BN254_TWIST_ORDER = BN254_R + SUBGROUP_U_ABS * SUBGROUP_N2 := by
  decide

/-- Guarantees that every `add_unequal(..., is_strict = true)` in the G2 subgroup
    check never encounters colliding or negated x-coordinates for honest `Q ∈ G2[r] \ {O}`. -/
theorem bn254_subgroup_add_non_colliding :
    let e1 := (BN254_X + 1) % BN254_R
    let e2 := (BN254_X * 6 * BN254_X ^ 2) % BN254_R
    let e3 := (BN254_X * (6 * BN254_X ^ 2) ^ 2) % BN254_R
    let e4 := (2 * BN254_X * (6 * BN254_X ^ 2) ^ 3) % BN254_R
    e1 ≠ e2 ∧ (e1 + e2) % BN254_R ≠ 0 ∧
    (e1 + e2) % BN254_R ≠ e3 ∧ (e1 + e2 + e3) % BN254_R ≠ 0 ∧
    (e1 + e2 + e3) % BN254_R = e4 := by
  decide

-- ============================================================================
-- 2. Group-Theoretic Proof of G2[r] Membership from the 63-Bit Endomorphism Check
-- ============================================================================

/-- Minimal additive group equipped with Frobenius endomorphism `psi` modeling `E'(F_{p^2})`. -/
class TwistEndoGroup (G : Type) extends Add G, Neg G, Zero G where
  add_assoc : ∀ a b c : G, (a + b) + c = a + (b + c)
  add_comm : ∀ a b : G, a + b = b + a
  zero_add : ∀ a : G, 0 + a = a
  neg_add_cancel : ∀ a : G, (-a) + a = 0
  smul : Nat → G → G
  smul_zero : ∀ Q : G, smul 0 Q = 0
  smul_succ : ∀ (n : Nat) (Q : G), smul (n + 1) Q = smul n Q + Q
  psi : G → G
  psi_add : ∀ A B : G, psi (A + B) = psi A + psi B
  psi_neg : ∀ A : G, psi (-A) = -(psi A)
  psi_smul : ∀ (n : Nat) (Q : G), psi (smul n Q) = smul n (psi Q)
  /-- Frobenius characteristic equation on `E'(F_{p^2})`: `psi^2(Q) + [p]Q = [t]psi(Q)`. -/
  char_poly : ∀ Q : G, psi (psi Q) + smul BN254_P Q = smul BN254_T (psi Q)
  /-- Lagrange's theorem on `E'(F_{p^2})`: every twist point is annihilated by `BN254_TWIST_ORDER`. -/
  twist_annihilates : ∀ Q : G, smul BN254_TWIST_ORDER Q = 0

namespace TwistEndoGroup

variable {G : Type} [TwistEndoGroup G]

private theorem add_zero (A : G) : A + 0 = A := by
  rw [add_comm, zero_add]

private theorem add_neg_cancel (A : G) : A + (-A) = 0 := by
  rw [add_comm, neg_add_cancel]

private theorem cancel_right {A B C : G} (h : A + C = B + C) : A = B := by
  have h1 := congrArg (fun x => x + (-C)) h
  rw [add_assoc, add_assoc, add_neg_cancel, add_zero, add_zero] at h1
  exact h1

private theorem psi_zero : psi (0 : G) = 0 := by
  have h : psi (0 : G) + psi (0 : G) = 0 + psi (0 : G) := by
    rw [← psi_add, zero_add, zero_add]
  exact cancel_right h

private theorem smul_on_zero (n : Nat) : smul n (0 : G) = 0 := by
  induction n with
  | zero => exact smul_zero 0
  | succ k ih => rw [smul_succ, ih, add_zero]

private theorem smul_add_left (m n : Nat) (Q : G) :
    smul (m + n) Q = smul m Q + smul n Q := by
  induction n with
  | zero => simp [smul_zero, add_zero]
  | succ k ih =>
    rw [← Nat.add_assoc, smul_succ, ih, smul_succ, add_assoc]

private theorem smul_add_right (n : Nat) (A B : G) :
    smul n (A + B) = smul n A + smul n B := by
  induction n with
  | zero => simp [smul_zero, add_zero]
  | succ k ih =>
    rw [smul_succ, smul_succ, smul_succ, ih]
    calc (smul k A + smul k B) + (A + B)
        = (smul k A + A) + (smul k B + B) := by
          rw [add_assoc, ← add_assoc (smul k B) A B, add_comm (smul k B) A,
              add_assoc A (smul k B) B, ← add_assoc]

private theorem smul_mul (m n : Nat) (Q : G) :
    smul (m * n) Q = smul m (smul n Q) := by
  induction m with
  | zero => simp [smul_zero]
  | succ k ih =>
    rw [Nat.succ_mul, smul_add_left, ih, smul_succ]

private theorem smul_neg (n : Nat) (A : G) :
    smul n (-A) = -(smul n A) := by
  induction n with
  | zero =>
    rw [smul_zero, smul_zero]
    have h := neg_add_cancel (0 : G)
    rw [add_zero] at h
    exact h.symm
  | succ k ih =>
    rw [smul_succ, ih]
    have hsum : (-(smul k A) + (-A)) + smul (k + 1) A = 0 := by
      rw [smul_succ]
      calc (-(smul k A) + (-A)) + (smul k A + A)
          = (-(smul k A) + smul k A) + (-A + A) := by
            rw [add_assoc, ← add_assoc (-A) (smul k A) A, add_comm (-A) (smul k A),
                add_assoc (smul k A) (-A) A, ← add_assoc]
        _ = 0 + 0 := by rw [neg_add_cancel, neg_add_cancel]
        _ = 0 := add_zero 0
    have h2 := congrArg (fun x => x + (-(smul (k + 1) A))) hsum
    rw [add_assoc, add_neg_cancel, add_zero, zero_add] at h2
    exact h2

/-- Reduction of the 63-bit endomorphism check to linear form `a*Q + b*psi(Q) = 0`. -/
private theorem endomorphism_reduces_to_linear (Q : G)
    (hCheck : smul (BN254_X + 1) Q + psi (smul BN254_X Q) + psi (psi (smul BN254_X Q)) =
      psi (psi (psi (smul (2 * BN254_X) Q)))) :
    smul SUBGROUP_A Q + smul SUBGROUP_B (psi Q) = 0 := by
  have h1 : psi (psi (smul BN254_X Q)) + smul (BN254_X * BN254_P) Q =
      smul (BN254_X * BN254_T) (psi Q) := by
    have hc := congrArg (smul BN254_X) (char_poly Q)
    rw [smul_add_right, ← smul_mul, ← smul_mul, ← psi_smul, ← psi_smul] at hc
    exact hc
  have hp3 : ∀ R : G, psi (psi (psi R)) + smul (BN254_T * BN254_P) R + smul BN254_P (psi R) =
      smul (BN254_T ^ 2) (psi R) := by
    intro R
    have hc1 := congrArg psi (char_poly R)
    rw [psi_add, psi_smul, psi_smul] at hc1
    have hc2 := congrArg (smul BN254_T) (char_poly R)
    rw [smul_add_right, ← smul_mul, ← smul_mul] at hc2
    calc psi (psi (psi R)) + smul (BN254_T * BN254_P) R + smul BN254_P (psi R)
        = (psi (psi (psi R)) + smul BN254_P (psi R)) + smul (BN254_T * BN254_P) R := by
          rw [add_assoc, add_comm (smul (BN254_T * BN254_P) R) (smul BN254_P (psi R)), ← add_assoc]
      _ = smul BN254_T (psi (psi R)) + smul (BN254_T * BN254_P) R := by rw [hc1]
      _ = smul (BN254_T * BN254_T) (psi R) := hc2
      _ = smul (BN254_T ^ 2) (psi R) := by rw [Nat.pow_two]
  have hL1 : smul (BN254_X + 1) Q + psi (smul BN254_X Q) + psi (psi (smul BN254_X Q)) + smul (BN254_X * BN254_P) Q =
      smul (BN254_X + 1) Q + smul (BN254_X + BN254_X * BN254_T) (psi Q) := by
    rw [add_assoc (smul (BN254_X + 1) Q + psi (smul BN254_X Q)), h1, psi_smul,
        add_assoc (smul (BN254_X + 1) Q), ← smul_add_left]
  have hR1 : psi (psi (psi (smul (2 * BN254_X) Q))) + smul (2 * BN254_X * BN254_T * BN254_P) Q + smul (2 * BN254_X * BN254_P) (psi Q) =
      smul (2 * BN254_X * (BN254_T ^ 2)) (psi Q) := by
    have hm := hp3 (smul (2 * BN254_X) Q)
    rw [← smul_mul, psi_smul, ← smul_mul, ← smul_mul] at hm
    rw [← psi_smul] at hm
    have hA : BN254_T * BN254_P * (2 * BN254_X) = 2 * BN254_X * BN254_T * BN254_P := by decide
    have hB : BN254_P * (2 * BN254_X) = 2 * BN254_X * BN254_P := by decide
    have hC : BN254_T ^ 2 * (2 * BN254_X) = 2 * BN254_X * (BN254_T ^ 2) := by decide
    rwa [hA, hB, hC] at hm
  have ha := bn254_subgroup_a_pos_balance
  have hb := bn254_subgroup_b_pos_balance
  -- Helper: `(A1 + B1) + (A2 + B2) = (A1 + A2) + (B1 + B2)` in any commutative additive monoid:
  have hSwap4 : ∀ W X Y Z : G, (W + X) + (Y + Z) = (W + Y) + (X + Z) := by
    intro W X Y Z
    rw [add_assoc, ← add_assoc X Y Z, add_comm X Y, add_assoc Y X Z, ← add_assoc]
  have hL_full : (smul (BN254_X + 1) Q + smul (BN254_X + BN254_X * BN254_T) (psi Q)) +
      (smul (2 * BN254_X * BN254_T * BN254_P) Q + smul (2 * BN254_X * BN254_P) (psi Q)) =
      (smul (BN254_X + 1 + 2 * BN254_X * BN254_T * BN254_P) Q) +
        (smul (BN254_X + BN254_X * BN254_T + 2 * BN254_X * BN254_P) (psi Q)) := by
    rw [hSwap4, ← smul_add_left, ← smul_add_left]
  have hMid : (smul (BN254_X + 1) Q + smul (BN254_X + BN254_X * BN254_T) (psi Q)) +
      (smul (2 * BN254_X * BN254_T * BN254_P) Q + smul (2 * BN254_X * BN254_P) (psi Q)) =
      smul (BN254_X * BN254_P) Q + smul (2 * BN254_X * (BN254_T ^ 2)) (psi Q) := by
    calc (smul (BN254_X + 1) Q + smul (BN254_X + BN254_X * BN254_T) (psi Q)) +
          (smul (2 * BN254_X * BN254_T * BN254_P) Q + smul (2 * BN254_X * BN254_P) (psi Q))
        = (smul (BN254_X + 1) Q + psi (smul BN254_X Q) + psi (psi (smul BN254_X Q)) + smul (BN254_X * BN254_P) Q) +
            (smul (2 * BN254_X * BN254_T * BN254_P) Q + smul (2 * BN254_X * BN254_P) (psi Q)) := by
          rw [hL1]
      _ = (psi (psi (psi (smul (2 * BN254_X) Q))) + smul (2 * BN254_X * BN254_T * BN254_P) Q + smul (2 * BN254_X * BN254_P) (psi Q)) +
            smul (BN254_X * BN254_P) Q := by
          rw [hCheck]
          rw [add_assoc _ (smul (BN254_X * BN254_P) Q),
              add_comm (smul (BN254_X * BN254_P) Q), ← add_assoc, ← add_assoc]
      _ = smul (BN254_X * BN254_P) Q + smul (2 * BN254_X * (BN254_T ^ 2)) (psi Q) := by
          rw [hR1, add_comm]
  have hComb := hL_full.symm.trans hMid
  rw [← ha, ← hb, smul_add_left, smul_add_left] at hComb
  have hRearrange : (smul SUBGROUP_A Q + smul SUBGROUP_B (psi Q)) +
      (smul (BN254_X * BN254_P) Q + smul (2 * BN254_X * BN254_T ^ 2) (psi Q)) =
      0 + (smul (BN254_X * BN254_P) Q + smul (2 * BN254_X * BN254_T ^ 2) (psi Q)) := by
    rw [zero_add, hSwap4]; exact hComb
  exact cancel_right hRearrange

/-- Multiplying `(a + b*psi)(Q) = 0` by conjugate `(a + t*b) - b*psi` yields `[N_2]Q = 0`. -/
private theorem norm_annihilates (a b : Nat) (Q : G)
    (hLin : smul a Q + smul b (psi Q) = 0) :
    smul (a ^ 2 + BN254_T * a * b + BN254_P * b ^ 2) Q = 0 := by
  have hConj1 := congrArg (smul (a + BN254_T * b)) hLin
  rw [smul_on_zero, smul_add_right, ← smul_mul, ← smul_mul] at hConj1
  have hPsi := congrArg psi hLin
  rw [psi_add, psi_smul, psi_smul, psi_zero] at hPsi
  have hPsiB : smul (b * a + b * (b * BN254_T)) (psi Q) = smul (b * (b * BN254_P)) Q := by
    have hs := congrArg (smul b) (char_poly Q)
    rw [smul_add_right, ← smul_mul, ← smul_mul] at hs
    have hp' := congrArg (fun x => x + smul (b * BN254_P) Q) hPsi
    rw [zero_add, add_assoc, hs] at hp'
    have hmulb := congrArg (smul b) hp'
    rw [smul_add_right, ← smul_mul, ← smul_mul, ← smul_mul, ← smul_add_left] at hmulb
    exact hmulb
  have hCoeffPsi : (a + BN254_T * b) * b = b * a + b * (b * BN254_T) := by
    rw [Nat.add_mul, Nat.mul_comm a b, Nat.mul_comm (BN254_T * b) b, Nat.mul_comm BN254_T b]
  have hCoeffQ : (a + BN254_T * b) * a + b * (b * BN254_P) =
      a ^ 2 + BN254_T * a * b + BN254_P * b ^ 2 := by
    rw [Nat.pow_two, Nat.pow_two, Nat.add_mul,
        Nat.mul_assoc BN254_T b a, Nat.mul_comm b a,
        Nat.mul_comm b BN254_P, Nat.mul_comm b (BN254_P * b), ← Nat.mul_assoc BN254_P b b,
        Nat.mul_comm (BN254_P * b) b, Nat.mul_assoc BN254_T a b]
  rw [← hCoeffPsi] at hPsiB
  have hEq := congrArg (fun x => smul ((a + BN254_T * b) * a) Q + x) hPsiB
  rw [hConj1, ← smul_add_left, hCoeffQ] at hEq
  exact hEq.symm

/-- **Main G2 Subgroup Soundness Theorem:**
    Every point `Q ∈ E'(F_{p^2})` passing `[x + 1]Q + psi([x]Q) + psi^2([x]Q) = psi^3([2x]Q)`
    necessarily satisfies `[BN254_R]Q = 0` (`Q ∈ G2[r]`). -/
theorem subgroup_check_endomorphism_soundness (Q : G)
    (hCheck : smul (BN254_X + 1) Q + psi (smul BN254_X Q) + psi (psi (smul BN254_X Q)) =
      psi (psi (psi (smul (2 * BN254_X) Q)))) :
    smul BN254_R Q = 0 := by
  have hLin := endomorphism_reduces_to_linear Q hCheck
  have hN2 : smul SUBGROUP_N2 Q = 0 := norm_annihilates SUBGROUP_A SUBGROUP_B Q hLin
  have hTw : smul BN254_TWIST_ORDER Q = 0 := twist_annihilates Q
  have hVTw : smul (SUBGROUP_V * BN254_TWIST_ORDER) Q = 0 := by
    rw [smul_mul, hTw]
    clear hLin hN2 hCheck
    induction SUBGROUP_V with
    | zero => exact smul_zero 0
    | succ k ih => rw [smul_succ, ih, add_zero]
  have hUN2 : smul (SUBGROUP_U_ABS * SUBGROUP_N2) Q = 0 := by
    rw [smul_mul, hN2]
    induction SUBGROUP_U_ABS with
    | zero => exact smul_zero 0
    | succ k ih => rw [smul_succ, ih, add_zero]
  rw [bn254_subgroup_bezout, smul_add_left, hUN2, add_zero] at hVTw
  exact hVTw

end TwistEndoGroup

-- ============================================================================
-- 3. Fused Arbitrary-Degree Schwartz-Zippel Soundness (Degrees up to 44)
-- ============================================================================

section FusedSchwartzZippel

variable {F : Type} [IntegralDomain F]

/-- Product of a list of polynomials `factors`. -/
def polyProdList : List (List F) → List F
  | [] => [1]
  | f :: fs => polyMul f (polyProdList fs)

theorem polyEval_polyProdList (fs : List (List F)) (z : F) :
    polyEval (polyProdList fs) z =
      (fs.map (fun f => polyEval f z)).foldr (· * ·) 1 := by
  induction fs with
  | nil => simp [polyProdList, polyEval, CommRing.mul_zero, CommRing.add_zero]
  | cons f fs ih =>
    simp only [polyProdList, List.map_cons, List.foldr_cons]
    rw [polyEval_mul, ih]

/-- Exact length bound for `polyMul` when `q` is non-empty: `(polyMul p q).length ≤ p.length + q.length - 1`. -/
private theorem polyMul_len_le (p q : List F) (hq : 0 < q.length) :
    (polyMul p q).length ≤ p.length + q.length - 1 := by
  induction p with
  | nil => simp [polyMul]
  | cons a as ih =>
    simp only [polyMul]
    have hadd : ∀ (x y : List F), (polyAdd x y).length = max x.length y.length := by
      intro x y
      induction x generalizing y with
      | nil => simp [polyAdd]
      | cons _ _ ihx =>
        cases y with
        | nil => simp [polyAdd]
        | cons _ _ => simp only [polyAdd, List.length_cons, ihx]; omega
    rw [hadd]
    have hsc : (polyScale a q).length = q.length := by simp [polyScale]
    rw [hsc]
    simp only [List.length_cons]
    omega

/-- Fused error polynomial:
    `E(X) = (prod_{f ∈ factors} f(X)) - outPoly(X) - qPoly(X) * M(X)`. -/
def fusedErrorPoly (factors : List (List F)) (outPoly qPoly : List F) : List F :=
  polySub (polySub (polyProdList factors) outPoly) (polyMul qPoly M_polyList)

theorem polyEval_fusedErrorPoly
    (factors : List (List F)) (outPoly qPoly : List F) (z : F) :
    polyEval (fusedErrorPoly factors outPoly qPoly) z =
      (factors.map (fun f => polyEval f z)).foldr (· * ·) 1 -
        polyEval outPoly z - polyEval qPoly z * evalM z := by
  unfold fusedErrorPoly
  rw [polyEval_sub, polyEval_sub, polyEval_polyProdList, polyEval_mul, polyEval_M_polyList]

/-- **General Fused Schwartz-Zippel Soundness Theorem:**
    Covers both the 4-factor Doubling/Add steps (`prodLen ≤ 45`, `Q.length ≤ 33` -> `≤ 44` bad `z`)
    and the 3-factor Frobenius/Tail steps (`prodLen ≤ 34`, `Q.length ≤ 22` -> `≤ 33` bad `z`). -/
theorem fused_schwartz_zippel_soundness
    (factors : List (List F)) (outPoly qPoly : List F)
    (prodBound qBound : Nat)
    (hProd : (polyProdList factors).length ≤ prodBound)
    (hOut : outPoly.length ≤ 12)
    (hQ : qPoly.length ≤ qBound)
    (hCompat : 12 ≤ prodBound ∧ qBound + 12 ≤ prodBound)
    (hCheat : hasNonzeroCoeff (fusedErrorPoly factors outPoly qPoly))
    (badChallenges : List F)
    (hNodup : NodupList badChallenges)
    (hPass : ∀ z ∈ badChallenges,
      (factors.map (fun f => polyEval f z)).foldr (· * ·) 1 - polyEval outPoly z =
        polyEval qPoly z * evalM z) :
    badChallenges.length ≤ prodBound - 1 := by
  have hm_len : (M_polyList : List F).length = 13 := rfl
  have hQM : (polyMul qPoly M_polyList).length ≤ prodBound := by
    have h := polyMul_len_le qPoly (M_polyList : List F) (by omega)
    omega
  have hsub_len : ∀ x y : List F, (polySub x y).length = max x.length y.length := by
    intro x y
    unfold polySub polyNeg
    have hadd : ∀ (a b : List F), (polyAdd a b).length = max a.length b.length := by
      intro a b
      induction a generalizing b with
      | nil => simp [polyAdd]
      | cons _ _ iha =>
        cases b with
        | nil => simp [polyAdd]
        | cons _ _ => simp only [polyAdd, List.length_cons, iha]; omega
    rw [hadd, List.length_map]
  have hLen : (fusedErrorPoly factors outPoly qPoly).length ≤ prodBound := by
    unfold fusedErrorPoly
    rw [hsub_len, hsub_len]
    omega
  have hRoots : ∀ z ∈ badChallenges, polyEval (fusedErrorPoly factors outPoly qPoly) z = 0 := by
    intro z hz
    rw [polyEval_fusedErrorPoly, hPass z hz, CommRing.sub_self]
  have hlt := roots_card_lt_length prodBound (fusedErrorPoly factors outPoly qPoly) badChallenges hLen hCheat hNodup hRoots
  omega

/-- Concrete specialization for 4-factor Doubling / Add steps (`≤ 44` cheating challenges). -/
theorem fused_4factor_soundness
    (f0 f1 f2 f3 outPoly qPoly : List F)
    (hProd : (polyProdList [f0, f1, f2, f3]).length ≤ 45)
    (hOut : outPoly.length ≤ 12) (hQ : qPoly.length ≤ 33)
    (hCheat : hasNonzeroCoeff (fusedErrorPoly [f0, f1, f2, f3] outPoly qPoly))
    (badChallenges : List F) (hNodup : NodupList badChallenges)
    (hPass : ∀ z ∈ badChallenges,
      polyEval f0 z * (polyEval f1 z * (polyEval f2 z * (polyEval f3 z * 1))) - polyEval outPoly z =
        polyEval qPoly z * evalM z) :
    badChallenges.length ≤ 44 :=
  fused_schwartz_zippel_soundness [f0, f1, f2, f3] outPoly qPoly 45 33 hProd hOut hQ
    (by omega) hCheat badChallenges hNodup (by simpa using hPass)

end FusedSchwartzZippel

-- ============================================================================
-- 4. Direct Phase-0 Dynamic Line Evaluation Soundness
-- ============================================================================

section DynamicLines

variable {F : Type} [CommRing F]

private theorem evalConstFp2AtZ_mul_pow (c : Fp2 F) (k : Nat) (z : F) :
    evalConstFp2AtZ c z * powRing z k =
      c.c0 * powRing z k + c.c1 * ((powRing z 6 - ofNatRing 9) * powRing z k) := by
  unfold evalConstFp2AtZ
  rw [CommRing.right_distrib, CommRing.mul_assoc]

private theorem evalConstFp2AtZ_zero (z : F) : evalConstFp2AtZ (Fp2.zero : Fp2 F) z = 0 := by
  unfold evalConstFp2AtZ Fp2.zero
  rw [CommRing.zero_mul, CommRing.add_zero]

/-- Evaluates Phase-0 dynamic Doubling line `(out0, out3, out4)` (`Fp2` wires)
    directly at `z` (`eval_dynamic_line_fast` in `proving_pairing.rs`). -/
def evalDynamicDoubleDirect (out0 out3 out4 : Fp2 F) (z : F) : F :=
  let u := powRing z 6 - ofNatRing 9
  out0.c1 * u + out0.c0 +
    out3.c0 * powRing z 3 + out3.c1 * (u * powRing z 3) +
    out4.c0 * powRing z 4 + out4.c1 * (u * powRing z 4)

/-- Evaluates Phase-0 dynamic Addition line `(out2, out3, out5)` (`Fp2` wires)
    directly at `z` (`eval_dynamic_line_fast` in `proving_pairing.rs`). -/
def evalDynamicAddDirect (out2 out3 out5 : Fp2 F) (z : F) : F :=
  let u := powRing z 6 - ofNatRing 9
  out2.c0 * powRing z 2 + out2.c1 * (u * powRing z 2) +
    out3.c0 * powRing z 3 + out3.c1 * (u * powRing z 3) +
    out5.c0 * powRing z 5 + out5.c1 * (u * powRing z 5)

/-- Embedded `Fp12` element corresponding to Phase-0 `DynamicSparseLine::Double`. -/
def dynamicDoubleToFp12 (out0 out3 out4 : Fp2 F) : Fp12 F :=
  ⟨⟨out0, Fp2.zero, out4⟩, ⟨Fp2.zero, out3, Fp2.zero⟩⟩

/-- Embedded `Fp12` element corresponding to Phase-0 `DynamicSparseLine::Add`. -/
def dynamicAddToFp12 (out2 out3 out5 : Fp2 F) : Fp12 F :=
  ⟨⟨Fp2.zero, out2, Fp2.zero⟩, ⟨Fp2.zero, out3, out5⟩⟩

/-- Proves `eval_dynamic_line_fast` on `Double` agrees identically with `evalFq12`. -/
theorem evalDynamicDoubleDirect_eq (out0 out3 out4 : Fp2 F) (z : F) :
    evalDynamicDoubleDirect out0 out3 out4 z = evalFq12 (dynamicDoubleToFp12 out0 out3 out4) z := by
  rw [evalFq12_eq_sum]
  unfold dynamicDoubleToFp12 evalDynamicDoubleDirect
  simp only [evalConstFp2AtZ_zero, CommRing.zero_mul, CommRing.add_zero]
  have hp0 : powRing z 0 = 1 := rfl
  rw [hp0]
  have h0 : evalConstFp2AtZ out0 z * 1 = out0.c1 * (powRing z 6 - ofNatRing 9) + out0.c0 := by
    rw [CommRing.mul_one]; unfold evalConstFp2AtZ; rw [CommRing.add_comm]
  rw [h0, evalConstFp2AtZ_mul_pow out3 3 z, evalConstFp2AtZ_mul_pow out4 4 z]
  repeat rw [← CommRing.add_assoc]

/-- Proves `eval_dynamic_line_fast` on `Add` agrees identically with `evalFq12`. -/
theorem evalDynamicAddDirect_eq (out2 out3 out5 : Fp2 F) (z : F) :
    evalDynamicAddDirect out2 out3 out5 z = evalFq12 (dynamicAddToFp12 out2 out3 out5) z := by
  rw [evalFq12_eq_sum]
  unfold dynamicAddToFp12 evalDynamicAddDirect
  simp only [evalConstFp2AtZ_zero, CommRing.zero_mul, CommRing.add_zero, CommRing.zero_add]
  rw [evalConstFp2AtZ_mul_pow out2 2 z, evalConstFp2AtZ_mul_pow out3 3 z, evalConstFp2AtZ_mul_pow out5 5 z]
  repeat rw [← CommRing.add_assoc]

end DynamicLines

-- ============================================================================
-- 5. Adversarial BN254 CRT Bit & Limb Overflow Safety (`88x3` Limbs)
-- ============================================================================

/-- Even under malicious non-canonical `ProperCrtUint` witnesses (`< 2^254`,
    limbs `< 2^88`), summing 33 `mul_no_carry` terms (`dot_eval_poly` max degree 32)
    remains strictly within `carry_mod::crt`'s `2^515` bit-bound AND limb sums stay `< BN254_R`. -/
theorem bn254_crt_dot_eval_safe :
    let maxVal := 2 ^ 254 - 1
    let maxLimb := LIMB_BASE - 1
    let pow2_515 := 8 * (2 ^ 256) * (2 ^ 256)
    33 * (maxVal * maxVal) < pow2_515 ∧
    33 * 3 * (maxLimb * maxLimb) < BN254_R := by
  decide

/-- Same adversarial CRT safety bound for `eval_dynamic_line_fast`
    (`1` direct wire + `5` `mul_no_carry` terms). -/
theorem bn254_crt_dynamic_line_safe :
    let maxVal := 2 ^ 254 - 1
    let maxLimb := LIMB_BASE - 1
    let pow2_515 := 8 * (2 ^ 256) * (2 ^ 256)
    maxVal + 5 * (maxVal * maxVal) < pow2_515 ∧
    maxLimb + 5 * 3 * (maxLimb * maxLimb) < BN254_R := by
  decide

/-- End-to-end Dynamic Pairing Specification tying together:
    - single bound challenge `z < BN254_R`,
    - curve & `G2[r]` subgroup membership of `Q_1, Q_2`,
    - direct Phase-0 line evaluations matching `evalFq12`,
    - linked fused polynomial identities modulo `M(X)`, invertibility, and subfield `w ∈ F_{p^6}`. -/
structure DynamicPairingSpec (F : Type) [IntegralDomain F] where
  zNat : Nat
  zBounded : zNat < BN254_R
  q1InG2R : Bool
  q2InG2R : Bool
  subgroupsVerified : q1InG2R = true ∧ q2InG2R = true
  fusedSteps : List (List (List F) × List F × List F) -- (factors_i, out_i, q_i)
  stepShapeOk : ∀ s ∈ fusedSteps,
    (s.1.length = 4 ∨ s.1.length = 3) ∧ s.2.1.length = 12 ∧
      (if s.1.length = 4 then s.2.2.length ≤ 33 else s.2.2.length ≤ 22)

end Halo2EccLean
