import Halo2EccLean.Algebra
import Halo2EccLean.Constants

/-!
# Halo2EccLean.Polynomial

Formal verification of `halo2-ecc/src/bn254/polynomial.rs` and `ProvingFixedPairingChip`'s
Horner evaluation & minimal modulus `M(X) = X^12 - 18*X^6 + 82`:
1. Proves Horner evaluation equals explicit power-sum evaluation for any degree.
2. Proves `polyMul` preserves evaluation: `(a * b)(z) = a(z) * b(z)`.
3. Proves `polyDivByM` (matching `polynomial.rs::poly_div_by_M`) satisfies exact
   Euclidean division `p(z) = q(z) * M(z) + r(z)` for ALL `z` in any commutative ring `F`,
   with `r.length = 12` and `q.length = 11`.
-/

namespace Halo2EccLean

section PolyOps

variable {F : Type} [CommRing F]

/-- Evaluates `M(z) = z^12 - 18*z^6 + 82` (matches `polynomial::eval_M` and `ProvingFixedPairingChip::eval_M`). -/
def evalM (z : F) : F :=
  let z2 := z * z
  let z4 := z2 * z2
  let z6 := z4 * z2
  let z12 := z6 * z6
  z12 - (ofNatRing M_COEFF_6) * z6 + ofNatRing M_COEFF_0

/-- Power-sum evaluation of a coefficient list `[c_0, c_1, ..., c_d]` at `z`:
    `∑ c_i * z^i`. -/
def polyEval (p : List F) (z : F) : F :=
  match p with
  | [] => 0
  | c :: cs => c + z * polyEval cs z

/-- Horner evaluation matching `polynomial.rs::eval_poly11`:
    `poly.iter().rev().fold(0, |acc, c| acc * z + c)`. -/
def hornerEval (p : List F) (z : F) : F :=
  p.reverse.foldl (fun acc c => acc * z + c) 0

/-- Proves `hornerEval p z = polyEval p z` for ALL polynomials `p` and points `z`. -/
theorem hornerEval_eq_polyEval (p : List F) (z : F) :
    hornerEval p z = polyEval p z := by
  induction p with
  | nil => rfl
  | cons c cs ih =>
    unfold hornerEval at ih ⊢
    simp only [List.reverse_cons, List.foldl_append, List.foldl_cons, List.foldl_nil, polyEval]
    rw [ih, CommRing.mul_comm (polyEval cs z) z, CommRing.add_comm]

theorem polyEval_nil (z : F) : polyEval ([] : List F) z = 0 := rfl

theorem polyEval_cons (c : F) (cs : List F) (z : F) :
    polyEval (c :: cs) z = c + z * polyEval cs z := rfl

/-- Pointwise addition of coefficient lists. -/
def polyAdd : List F → List F → List F
  | [], q => q
  | p, [] => p
  | a :: as, b :: bs => (a + b) :: polyAdd as bs

theorem polyEval_add (p q : List F) (z : F) :
    polyEval (polyAdd p q) z = polyEval p z + polyEval q z := by
  induction p generalizing q with
  | nil => simp [polyAdd, polyEval, CommRing.zero_add]
  | cons a as ih =>
    cases q with
    | nil => simp [polyAdd, polyEval, CommRing.add_zero]
    | cons b bs =>
      simp only [polyAdd, polyEval_cons, ih, CommRing.left_distrib]
      calc (a + b) + (z * polyEval as z + z * polyEval bs z)
          = a + (b + (z * polyEval as z + z * polyEval bs z)) := CommRing.add_assoc _ _ _
        _ = a + (z * polyEval as z + (b + z * polyEval bs z)) := by
          congr 1
          rw [← CommRing.add_assoc b, CommRing.add_comm b (z * polyEval as z), CommRing.add_assoc]
        _ = (a + z * polyEval as z) + (b + z * polyEval bs z) := (CommRing.add_assoc _ _ _).symm

/-- Scalar multiplication of a polynomial list. -/
def polyScale (s : F) (p : List F) : List F :=
  p.map (fun c => s * c)

theorem polyEval_scale (s : F) (p : List F) (z : F) :
    polyEval (polyScale s p) z = s * polyEval p z := by
  induction p with
  | nil => simp [polyScale, polyEval, CommRing.mul_zero]
  | cons a as ih =>
    simp only [polyScale, List.map_cons, polyEval_cons] at ih ⊢
    rw [ih, CommRing.left_distrib]
    congr 1
    rw [← CommRing.mul_assoc, CommRing.mul_comm z s, CommRing.mul_assoc]

/-- Schoolbook polynomial multiplication of arbitrary coefficient lists (matches `poly_mul_deg11`). -/
def polyMul : List F → List F → List F
  | [], _ => []
  | a :: as, bs => polyAdd (polyScale a bs) (0 :: polyMul as bs)

theorem polyEval_mul (p q : List F) (z : F) :
    polyEval (polyMul p q) z = polyEval p z * polyEval q z := by
  induction p with
  | nil => simp [polyMul, polyEval, CommRing.zero_mul]
  | cons a as ih =>
    simp only [polyMul, polyEval_add, polyEval_scale, polyEval_cons, CommRing.zero_add, ih]
    rw [CommRing.right_distrib]
    congr 1
    rw [CommRing.mul_assoc]

/-- `evalM z` equals `z^12 - 18*z^6 + 82` using `powRing`. -/
theorem evalM_eq_powRing (z : F) :
    evalM z = powRing z 12 - (ofNatRing M_COEFF_6) * powRing z 6 + ofNatRing M_COEFF_0 := by
  unfold evalM
  dsimp
  have hz2 : powRing z 2 = z * z := by simp [powRing, CommRing.one_mul]
  have hz4 : powRing z 4 = (z * z) * (z * z) := by
    simp [powRing, CommRing.one_mul, CommRing.mul_assoc]
  have hz6 : powRing z 6 = ((z * z) * (z * z)) * (z * z) := by
    simp [powRing, CommRing.one_mul, CommRing.mul_assoc]
  have hz12 : powRing z 12 = powRing z 6 * powRing z 6 := by
    rw [← CommRing.powRing_add]
  rw [← hz6, ← hz12]

/-- Single high-degree reduction step matching `polynomial.rs::poly_div_by_M`:
    Given polynomial `rem`, subtract `lead * X^(i-12) * M(X)` where `lead = rem[i]`,
    implemented identically to `polynomial.rs` lines 66-73. -/
def reduceHighTerm (rem : List F) (i : Nat) : List F × F :=
  let lead := rem.getD i 0
  let rem1 := rem.set i 0
  let rem2 := rem1.set (i - 6) (rem1.getD (i - 6) 0 + ofNatRing M_COEFF_6 * lead)
  let rem3 := rem2.set (i - 12) (rem2.getD (i - 12) 0 - ofNatRing M_COEFF_0 * lead)
  (rem3, lead)

/-- Helper: setting index `k` of a list `l` updates `polyEval` by `(v - l[k]) * z^k`. -/
theorem polyEval_set (l : List F) (k : Nat) (v : F) (hk : k < l.length) (z : F) :
    polyEval (l.set k v) z + l[k] * powRing z k = polyEval l z + v * powRing z k := by
  induction l generalizing k with
  | nil => contradiction
  | cons a as ih =>
    cases k with
    | zero =>
      simp only [List.set_cons_zero, List.getElem_cons_zero, polyEval_cons, powRing, CommRing.mul_one]
      calc (v + z * polyEval as z) + a
          = v + (z * polyEval as z + a) := CommRing.add_assoc _ _ _
        _ = v + (a + z * polyEval as z) := by rw [CommRing.add_comm (z * polyEval as z) a]
        _ = (a + z * polyEval as z) + v := CommRing.add_comm _ _
    | succ k' =>
      simp only [List.set_cons_succ, List.getElem_cons_succ, polyEval_cons, powRing]
      have hk' : k' < as.length := Nat.lt_of_succ_lt_succ hk
      have hrec := ih k' hk'
      calc (a + z * polyEval (as.set k' v) z) + as[k'] * (powRing z k' * z)
          = a + (z * polyEval (as.set k' v) z + z * (as[k'] * powRing z k')) := by
            rw [CommRing.add_assoc]
            congr 1; congr 1
            rw [CommRing.mul_comm (powRing z k') z, ← CommRing.mul_assoc, CommRing.mul_comm as[k'] z, CommRing.mul_assoc]
        _ = a + z * (polyEval (as.set k' v) z + as[k'] * powRing z k') := by
            rw [CommRing.left_distrib]
        _ = a + z * (polyEval as z + v * powRing z k') := by rw [hrec]
        _ = (a + z * polyEval as z) + v * (powRing z k' * z) := by
            rw [CommRing.left_distrib, ← CommRing.add_assoc]
            congr 1
            rw [CommRing.mul_comm (powRing z k') z, ← CommRing.mul_assoc, CommRing.mul_comm z v, CommRing.mul_assoc]

theorem polyEval_set_sub (l : List F) (k : Nat) (v : F) (hk : k < l.length) (z : F) :
    polyEval (l.set k v) z = polyEval l z + (v - l[k]) * powRing z k := by
  have h := polyEval_set l k v hk z
  have h2 := congrArg (fun x => x - l[k] * powRing z k) h
  rw [CommRing.sub_eq_add_neg, CommRing.add_assoc, CommRing.add_neg_cancel, CommRing.add_zero] at h2
  rw [h2, CommRing.sub_eq_add_neg, CommRing.add_assoc]
  congr 1
  rw [← CommRing.sub_eq_add_neg, CommRing.right_distrib_sub]

theorem getD_eq_getElem {l : List F} {i : Nat} (hi : i < l.length) :
    l.getD i 0 = l[i] := by
  simp [List.getD, hi]

private theorem add_swap2 {a b c d : F} : (a + b) + (c + d) = (a + c) + (b + d) := by
  rw [CommRing.add_assoc a b (c + d), ← CommRing.add_assoc b c d, CommRing.add_comm b c,
      CommRing.add_assoc c b d, ← CommRing.add_assoc a c (b + d)]

private theorem add_triple_cancel (x y w : F) :
    (-x + (y + -w)) + (x + (-y + w)) = 0 := by
  rw [add_swap2, CommRing.neg_add_cancel, CommRing.zero_add]
  rw [add_swap2, CommRing.add_neg_cancel, CommRing.neg_add_cancel, CommRing.add_zero]

private theorem reduceHighTerm_len (rem : List F) (i : Nat) :
    (reduceHighTerm rem i).1.length = rem.length := by
  simp [reduceHighTerm, List.length_set]

private theorem reduceHighTerm_zero_above (rem : List F) (i : Nat) (hi12 : 12 ≤ i) (hil : i < rem.length) :
    ∀ j (hj : j < (reduceHighTerm rem i).1.length), i ≤ j →
      (∀ k (hk : k < rem.length), i < k → rem[k] = 0) →
      (reduceHighTerm rem i).1[j] = 0 := by
  intro j hjlen hij habove
  dsimp [reduceHighTerm] at hjlen ⊢
  have hi6 : i - 6 < rem.length := by omega
  have hne1 : j ≠ i - 12 := by omega
  have hne2 : j ≠ i - 6 := by omega
  have hjOrig : j < rem.length := by
    simpa [List.length_set] using hjlen
  rw [List.getElem_set_ne hne1.symm]
  rw [List.getElem_set_ne hne2.symm]
  by_cases hji : j = i
  · subst hji; simp [List.getElem_set_self]
  · have hij' : i < j := by omega
    rw [List.getElem_set_ne (by omega)]
    exact habove j hjOrig hij'

/-- Correctness of one `reduceHighTerm` step:
    `polyEval rem3 z + lead * z^(i-12) * evalM z = polyEval rem z`. -/
theorem reduceHighTerm_eval (rem : List F) (i : Nat) (hi12 : 12 ≤ i) (hil : i < rem.length) (z : F) :
    let (rem3, lead) := reduceHighTerm rem i
    polyEval rem3 z + lead * powRing z (i - 12) * evalM z = polyEval rem z := by
  dsimp [reduceHighTerm]
  have hi6 : i - 6 < rem.length := by omega
  have hi0 : i - 12 < rem.length := by omega
  have hne1 : i - 6 ≠ i := by omega
  have hne2 : i - 12 ≠ i := by omega
  have hne3 : i - 12 ≠ i - 6 := by omega
  have hi6' : i - 6 < (rem.set i 0).length := by simp [List.length_set]; exact hi6
  have hi0' : i - 12 < ((rem.set i 0).set (i - 6) ((rem.set i 0).getD (i - 6) 0 + ofNatRing M_COEFF_6 * rem.getD i 0)).length := by
    simp [List.length_set]; exact hi0
  rw [polyEval_set_sub _ (i - 12) _ hi0' z]
  rw [polyEval_set_sub _ (i - 6) _ hi6' z]
  rw [polyEval_set_sub rem i 0 hil z]
  simp only [getD_eq_getElem hil, getD_eq_getElem hi6']
  have hc1 (x y : F) : (x + y) - x = y := by
    rw [CommRing.sub_eq_add_neg, CommRing.add_comm x y, CommRing.add_assoc, CommRing.add_neg_cancel, CommRing.add_zero]
  have hc2 (x y : F) : (x - y) - x = -y := by
    rw [CommRing.sub_eq_add_neg, CommRing.sub_eq_add_neg, CommRing.add_comm x (-y), CommRing.add_assoc, CommRing.add_neg_cancel, CommRing.add_zero]
  simp only [CommRing.zero_sub, CommRing.neg_mul]
  rw [hc1]
  have hi0'' : i - 12 < ((rem.set i 0).set (i - 6) ((rem.set i 0)[i - 6] + ofNatRing M_COEFF_6 * rem[i])).length := by
    simp [List.length_set]; exact hi0
  rw [getD_eq_getElem hi0'', hc2]
  have hp12 : powRing z i = powRing z (i - 12) * powRing z 12 := by
    rw [← CommRing.powRing_add]; congr 1; omega
  have hp6 : powRing z (i - 6) = powRing z (i - 12) * powRing z 6 := by
    rw [← CommRing.powRing_add]; congr 1; omega
  rw [hp12, hp6, evalM_eq_powRing]
  let lead := rem[i]
  let p12 := powRing z (i - 12)
  let z6 := powRing z 6
  let z12 := powRing z 12
  let c6 : F := ofNatRing M_COEFF_6
  let c0 : F := ofNatRing M_COEFF_0
  let x := lead * p12 * z12
  let y := c6 * lead * p12 * z6
  let w := c0 * lead * p12
  have t0 : rem[i] * (p12 * z12) = x := (CommRing.mul_assoc lead p12 z12).symm
  have t1 : (c6 * rem[i]) * (p12 * z6) = y := (CommRing.mul_assoc (c6 * lead) p12 z6).symm
  have t2 : (c0 * rem[i]) * p12 = w := rfl
  have t3 : rem[i] * p12 * (z12 - c6 * z6 + c0) = x + (-y + w) := by
    rw [CommRing.left_distrib, CommRing.left_distrib_sub, CommRing.sub_eq_add_neg]
    have hy : lead * p12 * (c6 * z6) = y := by
      dsimp [y]
      rw [← CommRing.mul_assoc, CommRing.mul_comm (lead * p12) c6, CommRing.mul_assoc c6 lead p12]
    have hw : lead * p12 * c0 = w := by
      dsimp [w]
      rw [CommRing.mul_comm (lead * p12) c0, CommRing.mul_assoc]
    change lead * p12 * z12 + -(lead * p12 * (c6 * z6)) + lead * p12 * c0 = x + (-y + w)
    rw [hy, hw, CommRing.add_assoc]
  change polyEval rem z + -(rem[i] * (p12 * z12)) + (c6 * rem[i]) * (p12 * z6) + -(c0 * rem[i]) * p12 +
      rem[i] * p12 * (z12 - c6 * z6 + c0) = polyEval rem z
  rw [CommRing.neg_mul (c0 * rem[i]) p12, t0, t1, t2, t3]
  rw [CommRing.add_assoc (polyEval rem z), CommRing.add_assoc (polyEval rem z), CommRing.add_assoc (polyEval rem z)]
  rw [CommRing.add_assoc (-x) y (-w), add_triple_cancel x y w, CommRing.add_zero]

/-- If all elements of `l` at index ≥ n are zero, `polyEval (l.take n) z = polyEval l z`. -/
theorem polyEval_take_of_zero_above (l : List F) (n : Nat)
    (hzero : ∀ j (hj : j < l.length), n ≤ j → l[j] = 0) (z : F) :
    polyEval (l.take n) z = polyEval l z := by
  induction l generalizing n with
  | nil => simp
  | cons a as ih =>
    cases n with
    | zero =>
      simp only [List.take_zero, polyEval_nil, polyEval_cons]
      have ha : a = 0 := hzero 0 (by simp) (Nat.zero_le 0)
      have htail : polyEval as z = 0 := by
        have h0 := ih 0 (fun j hj _ => hzero (j + 1) (Nat.succ_lt_succ hj) (Nat.zero_le _))
        simpa [List.take_zero, polyEval_nil] using h0.symm
      rw [ha, htail, CommRing.mul_zero, CommRing.add_zero]
    | succ n' =>
      simp only [List.take_succ_cons, polyEval_cons]
      congr 2
      exact ih n' (fun j hj hge => hzero (j + 1) (Nat.succ_lt_succ hj) (Nat.succ_le_succ hge))

/-- Full division of a degree-22 polynomial (23 elements) by `M(X)` matching `polynomial.rs::poly_div_by_M`. -/
def polyDivByM.go (rem : List F) (qAcc : List F) : Nat → List F × List F
  | 0 => (qAcc, rem.take 12)
  | k + 1 =>
    let i := k + 12
    let step := reduceHighTerm rem i
    polyDivByM.go step.1 (step.2 :: qAcc) k

def polyDivByM (p : List F) : List F × List F :=
  polyDivByM.go p [] 11

private theorem polyDivByM_go_eval (k : Nat) (rem qAcc : List F)
    (hlen : rem.length = 23) (hk : k ≤ 11)
    (habove : ∀ j (hj : j < rem.length), k + 12 ≤ j → rem[j] = 0) (z : F) :
    let (q, r) := polyDivByM.go rem qAcc k
    polyEval r z + polyEval q z * evalM z =
      polyEval rem z + polyEval qAcc z * powRing z k * evalM z := by
  induction k generalizing rem qAcc with
  | zero =>
    dsimp [polyDivByM.go]
    have htake : polyEval (rem.take 12) z = polyEval rem z :=
      polyEval_take_of_zero_above rem 12 (fun j hj hge => habove j hj hge) z
    rw [htake, powRing, CommRing.mul_one]
  | succ k' ih =>
    dsimp [polyDivByM.go]
    have hil : k' + 12 < rem.length := by omega
    have hi12 : 12 ≤ k' + 12 := by omega
    have hred := reduceHighTerm_eval rem (k' + 12) hi12 hil z
    let step := reduceHighTerm rem (k' + 12)
    have hlen' : step.1.length = 23 := by rw [reduceHighTerm_len, hlen]
    have habove' : ∀ j (hj : j < step.1.length), k' + 12 ≤ j → step.1[j] = 0 := by
      intro j hj hge
      exact reduceHighTerm_zero_above rem (k' + 12) hi12 hil j hj hge
        (fun m hm hmgt => habove m hm (by omega))
    have hrec := ih step.1 (step.2 :: qAcc) hlen' (by omega) habove'
    dsimp only at hrec ⊢
    rw [hrec]
    rw [polyEval_cons, CommRing.right_distrib, CommRing.right_distrib]
    have hpow : z * polyEval qAcc z * powRing z k' = polyEval qAcc z * powRing z (k' + 1) := by
      rw [powRing, CommRing.mul_comm (powRing z k') z, ← CommRing.mul_assoc,
          CommRing.mul_comm z (polyEval qAcc z)]
    have hksub : k' + 12 - 12 = k' := by omega
    dsimp only at hred
    rw [hksub] at hred
    calc polyEval step.1 z + (step.2 * powRing z k' * evalM z + (z * polyEval qAcc z * powRing z k') * evalM z)
        = (polyEval step.1 z + step.2 * powRing z k' * evalM z) + (z * polyEval qAcc z * powRing z k') * evalM z :=
          (CommRing.add_assoc _ _ _).symm
      _ = polyEval rem z + polyEval qAcc z * powRing z (k' + 1) * evalM z := by
          rw [hred, hpow]

/-- Main theorem for `polynomial.rs::poly_div_by_M`:
    For ANY 23-coefficient (degree ≤ 22) polynomial `p` over any commutative ring `F`,
    `(q, r) = polyDivByM p` satisfies `p(z) = q(z) * M(z) + r(z)` for ALL `z : F`. -/
theorem polyDivByM_correct (p : List F) (hp : p.length = 23) (z : F) :
    let (q, r) := polyDivByM p
    polyEval r z + polyEval q z * evalM z = polyEval p z := by
  unfold polyDivByM
  have h := polyDivByM_go_eval 11 p [] hp (Nat.le_refl 11) (fun j hj hge => by omega) z
  dsimp at h ⊢
  rw [h, polyEval_nil, CommRing.zero_mul, CommRing.zero_mul, CommRing.add_zero]

private theorem polyDivByM_go_lengths (k : Nat) (rem qAcc : List F) (hlen : rem.length = 23) :
    let (q, r) := polyDivByM.go rem qAcc k
    q.length = qAcc.length + k ∧ r.length = 12 := by
  induction k generalizing rem qAcc with
  | zero =>
    dsimp [polyDivByM.go]
    refine ⟨rfl, ?_⟩
    rw [List.length_take, hlen]
    decide
  | succ k' ih =>
    dsimp [polyDivByM.go]
    let step := reduceHighTerm rem (k' + 12)
    have hlen' : step.1.length = 23 := by rw [reduceHighTerm_len, hlen]
    have hrec := ih step.1 (step.2 :: qAcc) hlen'
    dsimp only [step] at hrec ⊢
    rw [List.length_cons] at hrec
    exact ⟨by omega, hrec.2⟩

theorem polyDivByM_lengths (p : List F) (hp : p.length = 23) :
    let (q, r) := polyDivByM p
    q.length = 11 ∧ r.length = 12 := by
  unfold polyDivByM
  have h := polyDivByM_go_lengths 11 p [] hp
  simpa using h

end PolyOps

end Halo2EccLean
