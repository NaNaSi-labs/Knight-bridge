import Halo2EccLean.Algebra
import Halo2EccLean.Constants
import Halo2EccLean.Polynomial

/-!
# Halo2EccLean.TowerIso

Formal verification of BN254 `Fq12 <-> Poly11` basis conversion, `assert_subfield_fp6`,
and `eval_precomputed_line_at_z` (`halo2-ecc/src/bn254/proving_fixed_pairing.rs`):

1. Defines BN254 extension tower:
   - `Fp2 F` with `u^2 = -1`
   - `Fp6 F` with `v^3 = xi = 9 + u`
   - `Fp12 F` with `w^2 = v`
2. Implements `fq12ToPoly11` and `poly11ToFq12` matching lines 289-334 of `proving_fixed_pairing.rs`.
3. Proves exact round-trip invertibility (`poly11ToFq12 (fq12ToPoly11 f) = f` and converse).
4. Proves `assert_subfield_fp6` exactness: `f.c1 = 0` iff odd indices `[1,3,5,7,9,11]` are zero.
5. Proves `evalPrecomputedLineAtZ` (both `Double` and `Add`) equals evaluating the
   `fq12ToPoly11` polynomial of the sparse `Fp12` line element at `z`.
6. Proves the homomorphism theorem: whenever `evalM z = 0`, `evalFq12 (a * b) z = evalFq12 a z * evalFq12 b z`.
-/

namespace Halo2EccLean

section Tower

variable {F : Type} [CommRing F]

/-- Quadratic extension `F[u] / (u^2 + 1)`. -/
@[ext]
structure Fp2 (F : Type) where
  c0 : F
  c1 : F

def Fp2.zero : Fp2 F := ⟨0, 0⟩
def Fp2.one : Fp2 F := ⟨1, 0⟩

def Fp2.add (a b : Fp2 F) : Fp2 F := ⟨a.c0 + b.c0, a.c1 + b.c1⟩
def Fp2.sub (a b : Fp2 F) : Fp2 F := ⟨a.c0 - b.c0, a.c1 - b.c1⟩
def Fp2.neg (a : Fp2 F) : Fp2 F := ⟨-a.c0, -a.c1⟩

/-- Multiplication in `F[u] / (u^2 + 1)`: `(a0 + a1*u)*(b0 + b1*u) = (a0*b0 - a1*b1) + (a0*b1 + a1*b0)*u`. -/
def Fp2.mul (a b : Fp2 F) : Fp2 F :=
  ⟨a.c0 * b.c0 - a.c1 * b.c1, a.c0 * b.c1 + a.c1 * b.c0⟩

/-- Multiply `a : Fp2 F` by BN254 non-residue `xi = 9 + u` (matches `proving_fixed_pairing.rs::mul_fq2_by_w6`). -/
def Fp2.mulXi (a : Fp2 F) : Fp2 F :=
  ⟨ofNatRing 9 * a.c0 - a.c1, ofNatRing 9 * a.c1 + a.c0⟩

/-- Sextic extension `Fp2[v] / (v^3 - xi)`. -/
@[ext]
structure Fp6 (F : Type) where
  c0 : Fp2 F
  c1 : Fp2 F
  c2 : Fp2 F

def Fp6.add (a b : Fp6 F) : Fp6 F :=
  ⟨Fp2.add a.c0 b.c0, Fp2.add a.c1 b.c1, Fp2.add a.c2 b.c2⟩

def Fp6.mul (a b : Fp6 F) : Fp6 F :=
  let v0 := Fp2.mul a.c0 b.c0
  let v1 := Fp2.mul a.c1 b.c1
  let v2 := Fp2.mul a.c2 b.c2
  let c0 := Fp2.add v0 (Fp2.mulXi (Fp2.add (Fp2.mul a.c1 b.c2) (Fp2.mul a.c2 b.c1)))
  let c1 := Fp2.add (Fp2.add (Fp2.mul a.c0 b.c1) (Fp2.mul a.c1 b.c0)) (Fp2.mulXi v2)
  let c2 := Fp2.add (Fp2.add (Fp2.mul a.c0 b.c2) (Fp2.mul a.c2 b.c0)) v1
  ⟨c0, c1, c2⟩

/-- Multiply `a : Fp6 F` by `v` (where `v^3 = xi`). -/
def Fp6.mulV (a : Fp6 F) : Fp6 F :=
  ⟨Fp2.mulXi a.c2, a.c0, a.c1⟩

/-- Dodecic extension `Fp6[w] / (w^2 - v)`. -/
@[ext]
structure Fp12 (F : Type) where
  c0 : Fp6 F
  c1 : Fp6 F

def Fp12.add (a b : Fp12 F) : Fp12 F :=
  ⟨Fp6.add a.c0 b.c0, Fp6.add a.c1 b.c1⟩

def Fp12.mul (a b : Fp12 F) : Fp12 F :=
  let v0 := Fp6.mul a.c0 b.c0
  let v1 := Fp6.mul a.c1 b.c1
  let c0 := Fp6.add v0 (Fp6.mulV v1)
  let c1 := Fp6.add (Fp6.mul a.c0 b.c1) (Fp6.mul a.c1 b.c0)
  ⟨c0, c1⟩

/-- Exact conversion `fq12_to_poly11` matching `proving_fixed_pairing.rs` lines 289-309. -/
def fq12ToPoly11 (f : Fp12 F) : List F :=
  let nine : F := ofNatRing 9
  let p0 := f.c0.c0
  let p1 := f.c1.c0
  let p2 := f.c0.c1
  let p3 := f.c1.c1
  let p4 := f.c0.c2
  let p5 := f.c1.c2
  [ p0.c0 - nine * p0.c1,
    p1.c0 - nine * p1.c1,
    p2.c0 - nine * p2.c1,
    p3.c0 - nine * p3.c1,
    p4.c0 - nine * p4.c1,
    p5.c0 - nine * p5.c1,
    p0.c1, p1.c1, p2.c1, p3.c1, p4.c1, p5.c1 ]

/-- Safe coefficient lookup returning `0` when out of bounds (requires no `Inhabited` instance). -/
def coeffAt : List F → Nat → F
  | [], _ => 0
  | x :: _, 0 => x
  | _ :: xs, k + 1 => coeffAt xs k

/-- Exact inverse `poly11_to_fq12` matching `proving_fixed_pairing.rs` lines 312-334. -/
def poly11ToFq12 (p : List F) : Fp12 F :=
  let nine : F := ofNatRing 9
  let mk (k : Nat) : Fp2 F :=
    let y := coeffAt p (k + 6)
    let x := coeffAt p k + nine * y
    ⟨x, y⟩
  ⟨⟨mk 0, mk 2, mk 4⟩, ⟨mk 1, mk 3, mk 5⟩⟩

private theorem add_sub_cancel_ring (a b : F) : (a - b) + b = a := by
  rw [CommRing.sub_eq_add_neg, CommRing.add_assoc, CommRing.neg_add_cancel, CommRing.add_zero]

private theorem sub_add_cancel_ring (a b : F) : (a + b) - b = a := by
  rw [CommRing.sub_eq_add_neg, CommRing.add_assoc, CommRing.add_neg_cancel, CommRing.add_zero]

/-- Round-trip theorem 1: `poly11ToFq12 (fq12ToPoly11 f) = f` for all `f : Fp12 F`. -/
theorem poly11ToFq12_fq12ToPoly11 (f : Fp12 F) :
    poly11ToFq12 (fq12ToPoly11 f) = f := by
  rcases f with ⟨⟨a0, a2, a4⟩, ⟨a1, a3, a5⟩⟩
  rcases a0 with ⟨x0, y0⟩; rcases a1 with ⟨x1, y1⟩; rcases a2 with ⟨x2, y2⟩
  rcases a3 with ⟨x3, y3⟩; rcases a4 with ⟨x4, y4⟩; rcases a5 with ⟨x5, y5⟩
  unfold poly11ToFq12 fq12ToPoly11
  dsimp [coeffAt]
  simp only [add_sub_cancel_ring]

/-- Round-trip theorem 2: for any 12-coefficient polynomial `p`, `fq12ToPoly11 (poly11ToFq12 p) = p`. -/
theorem fq12ToPoly11_poly11ToFq12 (p0 p1 p2 p3 p4 p5 p6 p7 p8 p9 p10 p11 : F) :
    fq12ToPoly11 (poly11ToFq12 [p0, p1, p2, p3, p4, p5, p6, p7, p8, p9, p10, p11]) =
      [p0, p1, p2, p3, p4, p5, p6, p7, p8, p9, p10, p11] := by
  unfold fq12ToPoly11 poly11ToFq12
  dsimp [coeffAt]
  simp only [sub_add_cancel_ring]

/-- Subfield theorem (`ProvingFixedPairingChip::assert_subfield_fp6`):
    An element `f : Fp12 F` lies in `Fp6` (`f.c1 = Fp6.zero`, i.e. its three `Fp2`
    coordinates are `(0,0)`) IF AND ONLY IF the odd-indexed coefficients `[1, 3, 5, 7, 9, 11]`
    of `fq12ToPoly11 f` are all zero! -/
theorem subfield_fp6_iff (f : Fp12 F) :
    (f.c1.c0 = ⟨0, 0⟩ ∧ f.c1.c1 = ⟨0, 0⟩ ∧ f.c1.c2 = ⟨0, 0⟩) ↔
      let p := fq12ToPoly11 f
      coeffAt p 1 = 0 ∧ coeffAt p 3 = 0 ∧ coeffAt p 5 = 0 ∧
      coeffAt p 7 = 0 ∧ coeffAt p 9 = 0 ∧ coeffAt p 11 = 0 := by
  rcases f with ⟨⟨a0, a2, a4⟩, ⟨⟨x1, y1⟩, ⟨x3, y3⟩, ⟨x5, y5⟩⟩⟩
  dsimp [fq12ToPoly11, coeffAt]
  have hz (x y : F) : (x - ofNatRing 9 * y = 0 ∧ y = 0) ↔ (x = 0 ∧ y = 0) := by
    constructor
    · rintro ⟨h1, h2⟩
      refine ⟨?_, h2⟩
      rw [h2, CommRing.mul_zero, CommRing.sub_zero] at h1
      exact h1
    · rintro ⟨h1, h2⟩
      refine ⟨?_, h2⟩
      rw [h1, h2, CommRing.mul_zero, CommRing.sub_zero]
  constructor
  · rintro ⟨h0, h2, h4⟩
    cases h0; cases h2; cases h4
    simp [CommRing.mul_zero, CommRing.sub_zero]
  · rintro ⟨h1, h3, h5, h7, h9, h11⟩
    have hy1 : y1 = 0 := h7
    have hy3 : y3 = 0 := h9
    have hy5 : y5 = 0 := h11
    have hx1 : x1 = 0 := (hz x1 y1).mp ⟨h1, hy1⟩ |>.1
    have hx3 : x3 = 0 := (hz x3 y3).mp ⟨h3, hy3⟩ |>.1
    have hx5 : x5 = 0 := (hz x5 y5).mp ⟨h5, hy5⟩ |>.1
    subst hx1 hy1 hx3 hy3 hx5 hy5
    exact ⟨rfl, rfl, rfl⟩

/-- Evaluates a constant `Fp2 F` element `c` at `u = z^6 - 9` (matches `eval_const_fp2_at_z`). -/
def evalConstFp2AtZ (c : Fp2 F) (z : F) : F :=
  c.c0 + c.c1 * (powRing z 6 - ofNatRing 9)

/-- Evaluates `fq12ToPoly11 f` at `z`. -/
def evalFq12 (f : Fp12 F) (z : F) : F :=
  polyEval (fq12ToPoly11 f) z

/-- Precomputed line variants matching `PrecomputedLine` in `proving_fixed_pairing.rs`. -/
inductive PrecomputedLine (F : Type)
  | Double (out0 out3 out4 : Fp2 F)
  | Add (out2 out3 out5 : Fp2 F)

/-- Embedded sparse `Fp12` element corresponding to a `PrecomputedLine` evaluated at `(px, py)`. -/
def lineToFq12 (line : PrecomputedLine F) (px py : F) : Fp12 F :=
  match line with
  | .Double out0 out3 out4 =>
    ⟨⟨out0, Fp2.zero, Fp2.mul out4 ⟨px, 0⟩⟩, ⟨Fp2.zero, Fp2.mul out3 ⟨py, 0⟩, Fp2.zero⟩⟩
  | .Add out2 out3 out5 =>
    ⟨⟨Fp2.zero, Fp2.mul out2 ⟨py, 0⟩, Fp2.zero⟩, ⟨Fp2.zero, Fp2.mul out3 ⟨px, 0⟩, out5⟩⟩

/-- In-circuit evaluation matching `eval_precomputed_line_at_z` in `proving_fixed_pairing.rs`. -/
def evalPrecomputedLineAtZ (line : PrecomputedLine F) (px py z : F) : F :=
  match line with
  | .Double out0 out3 out4 =>
    let out0_z := evalConstFp2AtZ out0 z
    let out3_z := evalConstFp2AtZ out3 z
    let out4_z := evalConstFp2AtZ out4 z
    out0_z + (out3_z * powRing z 3) * py + (out4_z * powRing z 4) * px
  | .Add out2 out3 out5 =>
    let out2_z := evalConstFp2AtZ out2 z
    let out3_z := evalConstFp2AtZ out3 z
    let out5_z := evalConstFp2AtZ out5 z
    (out2_z * powRing z 2) * py + (out3_z * powRing z 3) * px + out5_z * powRing z 5

private theorem fp2_mul_scalar (a : Fp2 F) (s : F) :
    Fp2.mul a ⟨s, 0⟩ = ⟨a.c0 * s, a.c1 * s⟩ := by
  simp [Fp2.mul, CommRing.mul_zero, CommRing.sub_zero, CommRing.zero_add]

private theorem eval_pair_term (c : Fp2 F) (k : Nat) (z : F) :
    (c.c0 - ofNatRing 9 * c.c1) * powRing z k + c.c1 * powRing z (k + 6) =
      evalConstFp2AtZ c z * powRing z k := by
  unfold evalConstFp2AtZ
  have hp : powRing z (k + 6) = powRing z k * powRing z 6 := CommRing.powRing_add z k 6
  rw [hp]
  rw [CommRing.right_distrib c.c0 (c.c1 * (powRing z 6 - ofNatRing 9)) (powRing z k)]
  rw [CommRing.left_distrib_sub c.c1 (powRing z 6) (ofNatRing 9)]
  have t1 : (c.c0 - ofNatRing 9 * c.c1) * powRing z k =
      c.c0 * powRing z k - (ofNatRing 9 * c.c1) * powRing z k :=
    CommRing.right_distrib_sub _ _ _
  have t2 : c.c1 * (powRing z k * powRing z 6) = (c.c1 * powRing z 6) * powRing z k := by
    rw [← CommRing.mul_assoc, CommRing.mul_comm c.c1 (powRing z k), CommRing.mul_assoc,
        CommRing.mul_comm (powRing z k) (c.c1 * powRing z 6)]
  have t3 : (c.c1 * powRing z 6 - c.c1 * ofNatRing 9) * powRing z k =
      (c.c1 * powRing z 6) * powRing z k - (ofNatRing 9 * c.c1) * powRing z k := by
    rw [CommRing.right_distrib_sub, CommRing.mul_comm c.c1 (ofNatRing 9)]
  rw [t1, t2, t3]
  rw [CommRing.sub_eq_add_neg (c.c0 * powRing z k) _]
  rw [CommRing.sub_eq_add_neg (c.c1 * powRing z 6 * powRing z k) _]
  rw [CommRing.add_assoc (c.c0 * powRing z k)]
  congr 1
  rw [CommRing.add_comm]

/-- Expansion of `polyEval (xs ++ ys)` as `polyEval xs + z^(xs.length) * polyEval ys`. -/
private theorem polyEval_append (xs ys : List F) (z : F) :
    polyEval (xs ++ ys) z = polyEval xs z + powRing z xs.length * polyEval ys z := by
  induction xs with
  | nil => simp [polyEval, powRing, CommRing.zero_add, CommRing.one_mul]
  | cons a as ih =>
    simp only [List.cons_append, List.length_cons, polyEval_cons, ih, CommRing.left_distrib]
    rw [← CommRing.add_assoc]
    congr 1
    rw [powRing, CommRing.mul_comm (powRing z as.length) z, ← CommRing.mul_assoc]

/-- Pairwise telescoping helper: for 6-element `a` and `b` at offset `k`,
    `(polyEval a z) * z^k + (polyEval b z) * z^(k+6)` splits into sum of `k..k+5` pairs. -/
private theorem pair_sum_6 (a0 a1 a2 a3 a4 a5 b0 b1 b2 b3 b4 b5 : F) (z : F) :
    polyEval [a0, a1, a2, a3, a4, a5] z + powRing z 6 * polyEval [b0, b1, b2, b3, b4, b5] z =
      ((a0 * powRing z 0 + b0 * powRing z 6) +
       (a1 * powRing z 1 + b1 * powRing z 7) +
       (a2 * powRing z 2 + b2 * powRing z 8) +
       (a3 * powRing z 3 + b3 * powRing z 9) +
       (a4 * powRing z 4 + b4 * powRing z 10)) +
      (a5 * powRing z 5 + b5 * powRing z 11) := by
  have hp : ∀ (x y : F) (k : Nat) (xs ys : List F),
      (x + z * polyEval xs z) * powRing z k + (y + z * polyEval ys z) * powRing z (k + 6) =
      (x * powRing z k + y * powRing z (k + 6)) +
        (polyEval xs z * powRing z (k + 1) + polyEval ys z * powRing z (k + 7)) := by
    intro x y k xs ys
    rw [CommRing.right_distrib, CommRing.right_distrib]
    have h1 : z * polyEval xs z * powRing z k = polyEval xs z * powRing z (k + 1) := by
      rw [powRing, CommRing.mul_comm (powRing z k) z, ← CommRing.mul_assoc,
          CommRing.mul_comm z (polyEval xs z)]
    have h2 : z * polyEval ys z * powRing z (k + 6) = polyEval ys z * powRing z (k + 7) := by
      have hk : powRing z (k + 7) = powRing z (k + 6) * z := by
        rw [show k + 7 = (k + 6) + 1 from by omega, powRing]
      rw [hk, CommRing.mul_comm (powRing z (k + 6)) z, ← CommRing.mul_assoc,
          CommRing.mul_comm z (polyEval ys z)]
    rw [h1, h2]
    have swap2 (p q r s : F) : (p + q) + (r + s) = (p + r) + (q + s) := by
      rw [CommRing.add_assoc p q (r + s), ← CommRing.add_assoc q r s, CommRing.add_comm q r,
          CommRing.add_assoc r q s, ← CommRing.add_assoc p r (q + s)]
    exact swap2 (x * powRing z k) (polyEval xs z * powRing z (k + 1))
      (y * powRing z (k + 6)) (polyEval ys z * powRing z (k + 7))
  have hstart : polyEval [a0, a1, a2, a3, a4, a5] z + powRing z 6 * polyEval [b0, b1, b2, b3, b4, b5] z =
      polyEval [a0, a1, a2, a3, a4, a5] z * powRing z 0 +
        polyEval [b0, b1, b2, b3, b4, b5] z * powRing z 6 := by
    rw [powRing, CommRing.mul_one, CommRing.mul_comm (powRing z 6)]
  rw [hstart]
  rw [polyEval_cons a0, polyEval_cons b0, show (6 : Nat) = 0 + 6 from rfl, hp a0 b0 0]
  rw [show (0 + 6 : Nat) = 6 from rfl, show (0 + 1 : Nat) = 1 from rfl, show (0 + 7 : Nat) = 1 + 6 from rfl]
  rw [polyEval_cons a1, polyEval_cons b1, hp a1 b1 1]
  rw [show (1 + 6 : Nat) = 7 from rfl, show (1 + 1 : Nat) = 2 from rfl, show (1 + 7 : Nat) = 2 + 6 from rfl]
  rw [polyEval_cons a2, polyEval_cons b2, hp a2 b2 2]
  rw [show (2 + 6 : Nat) = 8 from rfl, show (2 + 1 : Nat) = 3 from rfl, show (2 + 7 : Nat) = 3 + 6 from rfl]
  rw [polyEval_cons a3, polyEval_cons b3, hp a3 b3 3]
  rw [show (3 + 6 : Nat) = 9 from rfl, show (3 + 1 : Nat) = 4 from rfl, show (3 + 7 : Nat) = 4 + 6 from rfl]
  rw [polyEval_cons a4, polyEval_cons b4, hp a4 b4 4]
  rw [show (4 + 6 : Nat) = 10 from rfl, show (4 + 1 : Nat) = 5 from rfl, show (4 + 7 : Nat) = 11 from rfl]
  simp only [polyEval_cons, polyEval_nil, CommRing.mul_zero, CommRing.add_zero]
  repeat rw [← CommRing.add_assoc]

/-- Evaluates `evalFq12 f z` into the exact 6 `evalConstFp2AtZ` terms. -/
theorem evalFq12_eq_sum (f : Fp12 F) (z : F) :
    evalFq12 f z =
      evalConstFp2AtZ f.c0.c0 z * powRing z 0 +
      evalConstFp2AtZ f.c1.c0 z * powRing z 1 +
      evalConstFp2AtZ f.c0.c1 z * powRing z 2 +
      evalConstFp2AtZ f.c1.c1 z * powRing z 3 +
      evalConstFp2AtZ f.c0.c2 z * powRing z 4 +
      evalConstFp2AtZ f.c1.c2 z * powRing z 5 := by
  unfold evalFq12 fq12ToPoly11
  dsimp only
  have hlist :
      [f.c0.c0.c0 - ofNatRing 9 * f.c0.c0.c1,
       f.c1.c0.c0 - ofNatRing 9 * f.c1.c0.c1,
       f.c0.c1.c0 - ofNatRing 9 * f.c0.c1.c1,
       f.c1.c1.c0 - ofNatRing 9 * f.c1.c1.c1,
       f.c0.c2.c0 - ofNatRing 9 * f.c0.c2.c1,
       f.c1.c2.c0 - ofNatRing 9 * f.c1.c2.c1,
       f.c0.c0.c1, f.c1.c0.c1, f.c0.c1.c1, f.c1.c1.c1, f.c0.c2.c1, f.c1.c2.c1] =
      [f.c0.c0.c0 - ofNatRing 9 * f.c0.c0.c1,
       f.c1.c0.c0 - ofNatRing 9 * f.c1.c0.c1,
       f.c0.c1.c0 - ofNatRing 9 * f.c0.c1.c1,
       f.c1.c1.c0 - ofNatRing 9 * f.c1.c1.c1,
       f.c0.c2.c0 - ofNatRing 9 * f.c0.c2.c1,
       f.c1.c2.c0 - ofNatRing 9 * f.c1.c2.c1] ++
      [f.c0.c0.c1, f.c1.c0.c1, f.c0.c1.c1, f.c1.c1.c1, f.c0.c2.c1, f.c1.c2.c1] := rfl
  rw [hlist, polyEval_append]
  dsimp [List.length]
  rw [pair_sum_6]
  rw [eval_pair_term f.c0.c0 0 z, eval_pair_term f.c1.c0 1 z, eval_pair_term f.c0.c1 2 z,
      eval_pair_term f.c1.c1 3 z, eval_pair_term f.c0.c2 4 z, eval_pair_term f.c1.c2 5 z]

/-- Exact line-evaluation correctness theorem (`eval_precomputed_line_at_z`):
    For BOTH `PrecomputedLine.Double` and `PrecomputedLine.Add`, evaluating the
    in-circuit scalar formula `evalPrecomputedLineAtZ` equals evaluating the full
    12-coefficient polynomial `fq12ToPoly11 (lineToFq12 line px py)` at `z`
    for ALL `px, py, z : F` (exact ring identity, zero approximation). -/
theorem evalPrecomputedLineAtZ_eq_evalFq12 (line : PrecomputedLine F) (px py z : F) :
    evalPrecomputedLineAtZ line px py z = evalFq12 (lineToFq12 line px py) z := by
  rw [evalFq12_eq_sum]
  cases line with
  | Double out0 out3 out4 =>
    dsimp [evalPrecomputedLineAtZ, lineToFq12]
    have hz0 : evalConstFp2AtZ (Fp2.zero : Fp2 F) z = 0 := by
      simp [evalConstFp2AtZ, Fp2.zero, CommRing.zero_mul, CommRing.add_zero]
    have hmul (c : Fp2 F) (s : F) :
        evalConstFp2AtZ (Fp2.mul c ⟨s, 0⟩) z = evalConstFp2AtZ c z * s := by
      rw [fp2_mul_scalar]
      unfold evalConstFp2AtZ
      dsimp
      rw [CommRing.right_distrib, CommRing.mul_assoc, CommRing.mul_comm s _, ← CommRing.mul_assoc]
    rw [hz0, hmul out3 py, hmul out4 px]
    simp only [CommRing.zero_mul, CommRing.add_zero]
    rw [powRing, CommRing.mul_one]
    have ha3 : evalConstFp2AtZ out3 z * powRing z 3 * py = evalConstFp2AtZ out3 z * py * powRing z 3 := by
      rw [CommRing.mul_assoc, CommRing.mul_comm (powRing z 3) py, ← CommRing.mul_assoc]
    have ha4 : evalConstFp2AtZ out4 z * powRing z 4 * px = evalConstFp2AtZ out4 z * px * powRing z 4 := by
      rw [CommRing.mul_assoc, CommRing.mul_comm (powRing z 4) px, ← CommRing.mul_assoc]
    rw [ha3, ha4]
  | Add out2 out3 out5 =>
    dsimp [evalPrecomputedLineAtZ, lineToFq12]
    have hz0 : evalConstFp2AtZ (Fp2.zero : Fp2 F) z = 0 := by
      simp [evalConstFp2AtZ, Fp2.zero, CommRing.zero_mul, CommRing.add_zero]
    have hmul (c : Fp2 F) (s : F) :
        evalConstFp2AtZ (Fp2.mul c ⟨s, 0⟩) z = evalConstFp2AtZ c z * s := by
      rw [fp2_mul_scalar]
      unfold evalConstFp2AtZ
      dsimp
      rw [CommRing.right_distrib, CommRing.mul_assoc, CommRing.mul_comm s _, ← CommRing.mul_assoc]
    rw [hz0, hmul out2 py, hmul out3 px]
    simp only [CommRing.zero_mul, CommRing.zero_add, CommRing.add_zero]
    have ha2 : evalConstFp2AtZ out2 z * powRing z 2 * py = evalConstFp2AtZ out2 z * py * powRing z 2 := by
      rw [CommRing.mul_assoc, CommRing.mul_comm (powRing z 2) py, ← CommRing.mul_assoc]
    have ha3 : evalConstFp2AtZ out3 z * powRing z 3 * px = evalConstFp2AtZ out3 z * px * powRing z 3 := by
      rw [CommRing.mul_assoc, CommRing.mul_comm (powRing z 3) px, ← CommRing.mul_assoc]
    rw [ha2, ha3]

/-- Evaluates `evalConstFp2AtZ (a + b) z = evalConstFp2AtZ a z + evalConstFp2AtZ b z`. -/
theorem evalConstFp2AtZ_add (a b : Fp2 F) (z : F) :
    evalConstFp2AtZ (Fp2.add a b) z = evalConstFp2AtZ a z + evalConstFp2AtZ b z := by
  unfold evalConstFp2AtZ Fp2.add
  dsimp
  rw [CommRing.right_distrib]
  rw [CommRing.add_assoc a.c0 b.c0, ← CommRing.add_assoc b.c0,
      CommRing.add_comm b.c0 (a.c1 * (powRing z 6 - ofNatRing 9)),
      CommRing.add_assoc (a.c1 * _), ← CommRing.add_assoc a.c0]

/-- Key Fp2 identity: `(z^6 - 9)^2 + 1 = evalM z`. -/
theorem u_sq_plus_one_eq_evalM (z : F) :
    (powRing z 6 - ofNatRing 9) * (powRing z 6 - ofNatRing 9) + 1 = evalM z := by
  rw [evalM_eq_powRing]
  have hz12 : powRing z 12 = powRing z 6 * powRing z 6 := CommRing.powRing_add z 6 6
  have h18 : (ofNatRing M_COEFF_6 : F) = ofNatRing 9 + ofNatRing 9 := by
    rw [← CommRing.ofNatRing_add]; rfl
  have h82 : (ofNatRing M_COEFF_0 : F) = ofNatRing 9 * ofNatRing 9 + 1 := by
    have hone : (1 : F) = ofNatRing 1 := (CommRing.zero_add 1).symm
    rw [← CommRing.ofNatRing_mul, hone, ← CommRing.ofNatRing_add]; rfl
  let z6 := powRing z 6
  let nine : F := ofNatRing 9
  rw [hz12, h18, h82]
  rw [CommRing.left_distrib_sub, CommRing.right_distrib_sub, CommRing.right_distrib_sub]
  rw [CommRing.right_distrib nine nine z6]
  rw [CommRing.mul_comm nine z6]
  have hsub : (powRing z 6 * powRing z 6 - powRing z 6 * nine) - (powRing z 6 * nine - nine * nine) =
      powRing z 6 * powRing z 6 - (powRing z 6 * nine + powRing z 6 * nine) + nine * nine := by
    rw [CommRing.sub_eq_add_neg (powRing z 6 * powRing z 6), CommRing.sub_eq_add_neg _ (powRing z 6 * nine - nine * nine)]
    rw [CommRing.neg_sub]
    rw [CommRing.sub_eq_add_neg (powRing z 6 * powRing z 6) (powRing z 6 * nine + powRing z 6 * nine), CommRing.neg_add]
    rw [CommRing.sub_eq_add_neg (nine * nine) (powRing z 6 * nine)]
    rw [CommRing.add_comm (nine * nine) (-(powRing z 6 * nine))]
    rw [← CommRing.add_assoc (powRing z 6 * powRing z 6 + -(powRing z 6 * nine)) (-(powRing z 6 * nine)) (nine * nine)]
    rw [← CommRing.add_assoc (powRing z 6 * powRing z 6) (-(powRing z 6 * nine)) (-(powRing z 6 * nine))]
  change (powRing z 6 * powRing z 6 - powRing z 6 * nine) - (powRing z 6 * nine - nine * nine) + 1 =
      powRing z 6 * powRing z 6 - (powRing z 6 * nine + powRing z 6 * nine) + (nine * nine + 1)
  rw [hsub, CommRing.add_assoc]

/-- At any root `z` of `M(X)` (`evalM z = 0`), `(z^6 - 9)^2 = -1`. -/
private theorem u_sq_eq_neg_one {z : F} (hM : evalM z = 0) :
    (powRing z 6 - ofNatRing 9) * (powRing z 6 - ofNatRing 9) = -1 := by
  have h := u_sq_plus_one_eq_evalM z
  rw [hM] at h
  have h2 := congrArg (fun x => x + -1) h
  rw [CommRing.add_assoc, CommRing.add_neg_cancel, CommRing.add_zero, CommRing.zero_add] at h2
  exact h2

/-- At any root `z` of `M(X)` (`evalM z = 0`), `Fp2.mul` evaluates homomorphically! -/
theorem evalConstFp2AtZ_mul_of_evalM_zero (a b : Fp2 F) (z : F) (hM : evalM z = 0) :
    evalConstFp2AtZ (Fp2.mul a b) z = evalConstFp2AtZ a z * evalConstFp2AtZ b z := by
  have hu := u_sq_eq_neg_one hM
  unfold evalConstFp2AtZ Fp2.mul
  dsimp
  let u := powRing z 6 - ofNatRing 9
  have ht1 : (a.c0 * b.c1 + a.c1 * b.c0) * u = a.c0 * (b.c1 * u) + a.c1 * u * b.c0 := by
    rw [CommRing.right_distrib, CommRing.mul_assoc a.c0 b.c1 u,
        CommRing.mul_assoc a.c1 b.c0 u, CommRing.mul_comm b.c0 u, ← CommRing.mul_assoc a.c1 u b.c0]
  have ht2 : -(a.c1 * b.c1) = (a.c1 * u) * (b.c1 * u) := by
    calc -(a.c1 * b.c1)
        = -(a.c1 * b.c1 * 1) := by rw [CommRing.mul_one]
      _ = (a.c1 * b.c1) * (-1) := (CommRing.mul_neg (a.c1 * b.c1) 1).symm
      _ = (a.c1 * b.c1) * (u * u) := by rw [hu]
      _ = (a.c1 * u) * (b.c1 * u) := by
        rw [CommRing.mul_assoc a.c1 b.c1 (u * u), ← CommRing.mul_assoc b.c1 u u,
            CommRing.mul_comm b.c1 u, CommRing.mul_assoc u b.c1 u, CommRing.mul_comm u b.c1,
            ← CommRing.mul_assoc a.c1 u (b.c1 * u)]
  calc (a.c0 * b.c0 - a.c1 * b.c1) + (a.c0 * b.c1 + a.c1 * b.c0) * u
      = (a.c0 * b.c0 + (a.c1 * u) * (b.c1 * u)) + (a.c0 * (b.c1 * u) + a.c1 * u * b.c0) := by
        rw [CommRing.sub_eq_add_neg (a.c0 * b.c0) (a.c1 * b.c1), ht1, ht2]
    _ = (a.c0 * b.c0 + a.c0 * (b.c1 * u)) + (a.c1 * u * b.c0 + (a.c1 * u) * (b.c1 * u)) := by
        rw [CommRing.add_assoc (a.c0 * b.c0) ((a.c1 * u) * (b.c1 * u)),
            ← CommRing.add_assoc ((a.c1 * u) * (b.c1 * u)) (a.c0 * (b.c1 * u)) (a.c1 * u * b.c0),
            CommRing.add_comm ((a.c1 * u) * (b.c1 * u)) (a.c0 * (b.c1 * u)),
            CommRing.add_assoc (a.c0 * (b.c1 * u)) ((a.c1 * u) * (b.c1 * u)) (a.c1 * u * b.c0),
            CommRing.add_comm ((a.c1 * u) * (b.c1 * u)) (a.c1 * u * b.c0),
            ← CommRing.add_assoc (a.c0 * b.c0) (a.c0 * (b.c1 * u))]
    _ = (a.c0 + a.c1 * u) * (b.c0 + b.c1 * u) := by
        rw [CommRing.left_distrib, CommRing.right_distrib, CommRing.right_distrib]
        rw [CommRing.add_assoc (a.c0 * b.c0) (a.c0 * (b.c1 * u)),
            ← CommRing.add_assoc (a.c0 * (b.c1 * u)) (a.c1 * u * b.c0) ((a.c1 * u) * (b.c1 * u)),
            CommRing.add_comm (a.c0 * (b.c1 * u)) (a.c1 * u * b.c0),
            CommRing.add_assoc (a.c1 * u * b.c0) (a.c0 * (b.c1 * u)) ((a.c1 * u) * (b.c1 * u)),
            ← CommRing.add_assoc (a.c0 * b.c0) (a.c1 * u * b.c0)]

/-- Multiplication by `xi = 9 + u` corresponds to multiplying by `z^6` when `evalM z = 0`. -/
theorem evalConstFp2AtZ_mulXi_of_evalM_zero (a : Fp2 F) (z : F) (hM : evalM z = 0) :
    evalConstFp2AtZ (Fp2.mulXi a) z = evalConstFp2AtZ a z * powRing z 6 := by
  have hxi : Fp2.mulXi a = Fp2.mul a ⟨ofNatRing 9, 1⟩ := by
    ext
    · dsimp [Fp2.mulXi, Fp2.mul]; rw [CommRing.mul_one, CommRing.mul_comm a.c0 (ofNatRing 9)]
    · dsimp [Fp2.mulXi, Fp2.mul]; rw [CommRing.mul_one, CommRing.mul_comm a.c1 (ofNatRing 9), CommRing.add_comm]
  rw [hxi, evalConstFp2AtZ_mul_of_evalM_zero a ⟨ofNatRing 9, 1⟩ z hM]
  congr 1
  unfold evalConstFp2AtZ
  dsimp
  rw [CommRing.one_mul, CommRing.sub_eq_add_neg, CommRing.add_comm (powRing z 6),
      ← CommRing.add_assoc, CommRing.add_neg_cancel, CommRing.zero_add]

/-- Helper: `evalFp6` at `z`. -/
def evalFp6 (a : Fp6 F) (z : F) : F :=
  evalConstFp2AtZ a.c0 z + evalConstFp2AtZ a.c1 z * powRing z 2 + evalConstFp2AtZ a.c2 z * powRing z 4

theorem evalFp6_add (a b : Fp6 F) (z : F) :
    evalFp6 (Fp6.add a b) z = evalFp6 a z + evalFp6 b z := by
  unfold evalFp6 Fp6.add
  dsimp
  rw [evalConstFp2AtZ_add, evalConstFp2AtZ_add, evalConstFp2AtZ_add]
  rw [CommRing.right_distrib, CommRing.right_distrib]
  let a0 := evalConstFp2AtZ a.c0 z; let b0 := evalConstFp2AtZ b.c0 z
  let a1 := evalConstFp2AtZ a.c1 z * powRing z 2; let b1 := evalConstFp2AtZ b.c1 z * powRing z 2
  let a2 := evalConstFp2AtZ a.c2 z * powRing z 4; let b2 := evalConstFp2AtZ b.c2 z * powRing z 4
  change (a0 + b0) + (a1 + b1) + (a2 + b2) = ((a0 + a1) + a2) + ((b0 + b1) + b2)
  have swap2 (p q r s : F) : (p + q) + (r + s) = (p + r) + (q + s) := by
    rw [CommRing.add_assoc p q (r + s), ← CommRing.add_assoc q r s, CommRing.add_comm q r,
        CommRing.add_assoc r q s, ← CommRing.add_assoc p r (q + s)]
  rw [swap2 a0 b0 a1 b1, swap2 (a0 + a1) (b0 + b1) a2 b2]

/-- `evalFp6 (Fp6.mulV a) z = evalFp6 a z * z^2` when `evalM z = 0`. -/
theorem evalFp6_mulV_of_evalM_zero (a : Fp6 F) (z : F) (hM : evalM z = 0) :
    evalFp6 (Fp6.mulV a) z = evalFp6 a z * powRing z 2 := by
  unfold evalFp6 Fp6.mulV
  dsimp
  rw [evalConstFp2AtZ_mulXi_of_evalM_zero a.c2 z hM]
  rw [CommRing.right_distrib, CommRing.right_distrib]
  have hp4 : powRing z 2 * powRing z 2 = powRing z 4 := (CommRing.powRing_add z 2 2).symm
  have hp6 : powRing z 4 * powRing z 2 = powRing z 6 := (CommRing.powRing_add z 4 2).symm
  rw [CommRing.mul_assoc _ (powRing z 2) (powRing z 2), hp4]
  rw [CommRing.mul_assoc _ (powRing z 4) (powRing z 2), hp6]
  let t0 := evalConstFp2AtZ a.c0 z * powRing z 2
  let t1 := evalConstFp2AtZ a.c1 z * powRing z 4
  let t2 := evalConstFp2AtZ a.c2 z * powRing z 6
  change t2 + t0 + t1 = t0 + t1 + t2
  rw [CommRing.add_comm t2 t0, CommRing.add_assoc t0 t2 t1, CommRing.add_comm t2 t1, ← CommRing.add_assoc]

private theorem add3x3_transpose (a00 a01 a02 a10 a11 a12 a20 a21 a22 : F) :
    ((a00 + (a12 + a21)) + ((a01 + a10) + a22)) + ((a02 + a20) + a11) =
      ((a00 + a01) + a02) + ((a10 + a11) + a12) + ((a20 + a21) + a22) := by
  have swap2 (p q r s : F) : (p + q) + (r + s) = (p + r) + (q + s) := by
    rw [CommRing.add_assoc p q (r + s), ← CommRing.add_assoc q r s, CommRing.add_comm q r,
        CommRing.add_assoc r q s, ← CommRing.add_assoc p r (q + s)]
  calc ((a00 + (a12 + a21)) + ((a01 + a10) + a22)) + ((a02 + a20) + a11)
      = ((a00 + (a01 + a10)) + ((a12 + a21) + a22)) + ((a02 + a20) + a11) := by
        congr 1; exact swap2 a00 (a12 + a21) (a01 + a10) a22
    _ = ((a00 + (a01 + a10)) + ((a02 + a20) + a11)) + ((a12 + a21) + a22) := by
        rw [CommRing.add_assoc (a00 + (a01 + a10)), CommRing.add_comm ((a12 + a21) + a22), ← CommRing.add_assoc]
    _ = ((a00 + (a02 + a20)) + ((a01 + a10) + a11)) + ((a12 + a21) + a22) := by
        congr 1; exact swap2 a00 (a01 + a10) (a02 + a20) a11
    _ = ((a00 + a01) + a02) + (a10 + a11) + (a20 + ((a12 + a21) + a22)) := by
        have hL1 : (a00 + (a02 + a20)) + ((a01 + a10) + a11) =
            ((a00 + a01) + a02) + ((a10 + a11) + a20) := by
          rw [← CommRing.add_assoc a00 a02 a20, CommRing.add_assoc a01 a10 a11]
          rw [swap2 (a00 + a02) a20 a01 (a10 + a11)]
          rw [CommRing.add_assoc a00 a02 a01, CommRing.add_comm a02 a01, ← CommRing.add_assoc a00 a01 a02]
          congr 1; exact CommRing.add_comm a20 (a10 + a11)
        rw [hL1, ← CommRing.add_assoc ((a00 + a01) + a02) (a10 + a11) a20,
            CommRing.add_assoc (((a00 + a01) + a02) + (a10 + a11)) a20 ((a12 + a21) + a22)]
    _ = ((a00 + a01) + a02) + ((a10 + a11) + a12) + ((a20 + a21) + a22) := by
        have hr1 : a20 + ((a12 + a21) + a22) = a12 + ((a20 + a21) + a22) := by
          rw [CommRing.add_assoc a12 a21 a22, ← CommRing.add_assoc a20 a12 (a21 + a22),
              CommRing.add_comm a20 a12, CommRing.add_assoc a12 a20 (a21 + a22),
              ← CommRing.add_assoc a20 a21 a22]
        rw [hr1, ← CommRing.add_assoc (((a00 + a01) + a02) + (a10 + a11)) a12 ((a20 + a21) + a22)]
        rw [CommRing.add_assoc ((a00 + a01) + a02) (a10 + a11) a12]

/-- `evalFp6` preserves multiplication when `evalM z = 0`. -/
theorem evalFp6_mul_of_evalM_zero (a b : Fp6 F) (z : F) (hM : evalM z = 0) :
    evalFp6 (Fp6.mul a b) z = evalFp6 a z * evalFp6 b z := by
  unfold evalFp6 Fp6.mul
  dsimp
  simp only [evalConstFp2AtZ_add, evalConstFp2AtZ_mulXi_of_evalM_zero _ z hM,
    evalConstFp2AtZ_mul_of_evalM_zero _ _ z hM]
  let x0 := evalConstFp2AtZ a.c0 z; let x1 := evalConstFp2AtZ a.c1 z; let x2 := evalConstFp2AtZ a.c2 z
  let y0 := evalConstFp2AtZ b.c0 z; let y1 := evalConstFp2AtZ b.c1 z; let y2 := evalConstFp2AtZ b.c2 z
  let z2 := powRing z 2; let z4 := powRing z 4; let z6 := powRing z 6
  have hp22 : powRing z 2 * powRing z 2 = powRing z 4 := (CommRing.powRing_add z 2 2).symm
  have hp24 : powRing z 2 * powRing z 4 = powRing z 6 := (CommRing.powRing_add z 2 4).symm
  have hp42 : powRing z 4 * powRing z 2 = powRing z 6 := (CommRing.powRing_add z 4 2).symm
  have hp44 : powRing z 4 * powRing z 4 = powRing z 6 * powRing z 2 := by
    rw [← CommRing.powRing_add, ← CommRing.powRing_add]
  change (x0 * y0 + (x1 * y2 + x2 * y1) * z6) +
      (x0 * y1 + x1 * y0 + x2 * y2 * z6) * z2 +
      (x0 * y2 + x2 * y0 + x1 * y1) * z4 =
    (x0 + x1 * z2 + x2 * z4) * (y0 + y1 * z2 + y2 * z4)
  rw [CommRing.right_distrib (x1 * y2) (x2 * y1) z6]
  rw [CommRing.right_distrib (x0 * y1 + x1 * y0) (x2 * y2 * z6) z2]
  rw [CommRing.right_distrib (x0 * y1) (x1 * y0) z2]
  rw [CommRing.right_distrib (x0 * y2 + x2 * y0) (x1 * y1) z4]
  rw [CommRing.right_distrib (x0 * y2) (x2 * y0) z4]
  rw [CommRing.left_distrib (x0 + x1 * z2 + x2 * z4) (y0 + y1 * z2) (y2 * z4)]
  rw [CommRing.left_distrib (x0 + x1 * z2 + x2 * z4) y0 (y1 * z2)]
  rw [CommRing.right_distrib, CommRing.right_distrib, CommRing.right_distrib,
      CommRing.right_distrib, CommRing.right_distrib, CommRing.right_distrib]
  have r01 : x0 * (y1 * z2) = (x0 * y1) * z2 := (CommRing.mul_assoc x0 y1 z2).symm
  have r02 : x0 * (y2 * z4) = (x0 * y2) * z4 := (CommRing.mul_assoc x0 y2 z4).symm
  have r10 : (x1 * z2) * y0 = (x1 * y0) * z2 := by
    rw [CommRing.mul_assoc, CommRing.mul_comm z2 y0, ← CommRing.mul_assoc]
  have r11 : (x1 * z2) * (y1 * z2) = (x1 * y1) * z4 := by
    rw [CommRing.mul_assoc x1 z2 (y1 * z2), ← CommRing.mul_assoc z2 y1 z2, CommRing.mul_comm z2 y1,
        CommRing.mul_assoc y1 z2 z2, hp22, ← CommRing.mul_assoc]
  have r12 : (x1 * z2) * (y2 * z4) = (x1 * y2) * z6 := by
    rw [CommRing.mul_assoc x1 z2 (y2 * z4), ← CommRing.mul_assoc z2 y2 z4, CommRing.mul_comm z2 y2,
        CommRing.mul_assoc y2 z2 z4, hp24, ← CommRing.mul_assoc]
  have r20 : (x2 * z4) * y0 = (x2 * y0) * z4 := by
    rw [CommRing.mul_assoc, CommRing.mul_comm z4 y0, ← CommRing.mul_assoc]
  have r21 : (x2 * z4) * (y1 * z2) = (x2 * y1) * z6 := by
    rw [CommRing.mul_assoc x2 z4 (y1 * z2), ← CommRing.mul_assoc z4 y1 z2, CommRing.mul_comm z4 y1,
        CommRing.mul_assoc y1 z4 z2, hp42, ← CommRing.mul_assoc]
  have r22 : (x2 * z4) * (y2 * z4) = (x2 * y2) * z6 * z2 := by
    rw [CommRing.mul_assoc x2 z4 (y2 * z4), ← CommRing.mul_assoc z4 y2 z4, CommRing.mul_comm z4 y2,
        CommRing.mul_assoc y2 z4 z4, hp44, ← CommRing.mul_assoc, ← CommRing.mul_assoc]
  rw [r01, r02, r10, r11, r12, r20, r21, r22]
  rw [CommRing.add_comm (x1 * y2 * z6) (x2 * y1 * z6),
      CommRing.add_comm (x0 * y1 * z2) (x1 * y0 * z2),
      CommRing.add_comm (x0 * y2 * z4) (x2 * y0 * z4)]
  exact add3x3_transpose (x0 * y0) (x1 * y0 * z2) (x2 * y0 * z4)
    (x0 * y1 * z2) (x1 * y1 * z4) (x2 * y1 * z6)
    (x0 * y2 * z4) (x1 * y2 * z6) (x2 * y2 * z6 * z2)

/-- `evalFq12` splits cleanly into `evalFp6 c0 z + evalFp6 c1 z * z`. -/
theorem evalFq12_eq_fp6 (f : Fp12 F) (z : F) :
    evalFq12 f z = evalFp6 f.c0 z + evalFp6 f.c1 z * z := by
  rw [evalFq12_eq_sum]
  unfold evalFp6
  have hz0 : powRing z 0 = 1 := rfl
  have hz1 : powRing z 1 = z := CommRing.powRing_one z
  have hz3 : powRing z 2 * z = powRing z 3 := rfl
  have hz5 : powRing z 4 * z = powRing z 5 := rfl
  rw [hz0, CommRing.mul_one, hz1, CommRing.right_distrib, CommRing.right_distrib]
  rw [CommRing.mul_assoc _ (powRing z 2) z, hz3, CommRing.mul_assoc _ (powRing z 4) z, hz5]
  let a0 := evalConstFp2AtZ f.c0.c0 z; let b0 := evalConstFp2AtZ f.c1.c0 z * z
  let a1 := evalConstFp2AtZ f.c0.c1 z * powRing z 2; let b1 := evalConstFp2AtZ f.c1.c1 z * powRing z 3
  let a2 := evalConstFp2AtZ f.c0.c2 z * powRing z 4; let b2 := evalConstFp2AtZ f.c1.c2 z * powRing z 5
  change a0 + b0 + a1 + b1 + a2 + b2 = ((a0 + a1) + a2) + ((b0 + b1) + b2)
  have swap2 (p q r s : F) : (p + q) + (r + s) = (p + r) + (q + s) := by
    rw [CommRing.add_assoc p q (r + s), ← CommRing.add_assoc q r s, CommRing.add_comm q r,
        CommRing.add_assoc r q s, ← CommRing.add_assoc p r (q + s)]
  rw [CommRing.add_assoc (a0 + b0) a1 b1, CommRing.add_assoc ((a0 + b0) + (a1 + b1)) a2 b2]
  rw [swap2 a0 b0 a1 b1, swap2 (a0 + a1) (b0 + b1) a2 b2]

/-- Main tower homomorphism theorem:
    Whenever `evalM z = 0` (i.e. inside the quotient ring `F[X] / (M(X))`),
    `evalFq12 (Fp12.mul a b) z = evalFq12 a z * evalFq12 b z`. -/
theorem evalFq12_mul_of_evalM_zero (a b : Fp12 F) (z : F) (hM : evalM z = 0) :
    evalFq12 (Fp12.mul a b) z = evalFq12 a z * evalFq12 b z := by
  rw [evalFq12_eq_fp6, evalFq12_eq_fp6, evalFq12_eq_fp6]
  unfold Fp12.mul
  dsimp
  rw [evalFp6_add, evalFp6_add, evalFp6_mul_of_evalM_zero _ _ z hM,
      evalFp6_mulV_of_evalM_zero _ z hM, evalFp6_mul_of_evalM_zero _ _ z hM,
      evalFp6_mul_of_evalM_zero _ _ z hM, evalFp6_mul_of_evalM_zero _ _ z hM]
  let x0 := evalFp6 a.c0 z; let x1 := evalFp6 a.c1 z
  let y0 := evalFp6 b.c0 z; let y1 := evalFp6 b.c1 z
  have hz2 : powRing z 2 = z * z := by simp [powRing, CommRing.one_mul]
  change (x0 * y0 + (x1 * y1) * powRing z 2) + (x0 * y1 + x1 * y0) * z =
      (x0 + x1 * z) * (y0 + y1 * z)
  rw [hz2, CommRing.left_distrib, CommRing.right_distrib, CommRing.right_distrib, CommRing.right_distrib]
  have t1 : (x1 * y1) * (z * z) = (x1 * z) * (y1 * z) := by
    rw [CommRing.mul_assoc x1 y1 (z * z), ← CommRing.mul_assoc y1 z z, CommRing.mul_comm y1 z,
        CommRing.mul_assoc z y1 z, CommRing.mul_comm z y1, ← CommRing.mul_assoc x1 z (y1 * z)]
  have t2 : x0 * y1 * z + x1 * y0 * z = x0 * (y1 * z) + (x1 * z) * y0 := by
    rw [CommRing.mul_assoc x0 y1 z, CommRing.mul_assoc x1 y0 z, CommRing.mul_comm y0 z, ← CommRing.mul_assoc x1 z y0]
  rw [t1, t2]
  have swap2 (p q r s : F) : (p + q) + (r + s) = (p + r) + (q + s) := by
    rw [CommRing.add_assoc p q (r + s), ← CommRing.add_assoc q r s, CommRing.add_comm q r,
        CommRing.add_assoc r q s, ← CommRing.add_assoc p r (q + s)]
  rw [swap2 (x0 * y0) ((x1 * z) * (y1 * z)) (x0 * (y1 * z)) ((x1 * z) * y0)]
  rw [CommRing.add_comm ((x1 * z) * (y1 * z)) ((x1 * z) * y0)]
  exact swap2 (x0 * y0) (x0 * (y1 * z)) ((x1 * z) * y0) ((x1 * z) * (y1 * z))

end Tower

end Halo2EccLean
