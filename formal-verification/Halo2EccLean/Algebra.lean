/-!
# Halo2EccLean.Algebra

Minimal algebraic hierarchy (Commutative Ring, Integral Domain, Field) in pure Lean 4,
plus elementary algebraic helper lemmas used across all pairing proofs.
For Rust developers: a `class` in Lean works just like a Rust `trait` whose laws are
checked at compile time.
-/

namespace Halo2EccLean

/-- A commutative ring with additive/multiplicative identities and negation. -/
class CommRing (F : Type) extends Add F, Mul F, Sub F, Neg F, Zero F, One F where
  add_assoc : ∀ a b c : F, (a + b) + c = a + (b + c)
  add_comm : ∀ a b : F, a + b = b + a
  zero_add : ∀ a : F, 0 + a = a
  neg_add_cancel : ∀ a : F, (-a) + a = 0
  sub_eq_add_neg : ∀ a b : F, a - b = a + (-b)
  mul_assoc : ∀ a b c : F, (a * b) * c = a * (b * c)
  mul_comm : ∀ a b : F, a * b = b * a
  one_mul : ∀ a : F, 1 * a = a
  left_distrib : ∀ a b c : F, a * (b + c) = a * b + a * c

/-- An integral domain: a commutative ring with `0 ≠ 1` and no zero divisors. -/
class IntegralDomain (F : Type) extends CommRing F where
  zero_ne_one : (0 : F) ≠ 1
  eq_zero_or_eq_zero_of_mul_eq_zero : ∀ a b : F, a * b = 0 → a = 0 ∨ b = 0

/-- Embed a natural number into any `CommRing`. -/
def ofNatRing {F : Type} [CommRing F] : Nat → F
  | 0 => 0
  | n + 1 => ofNatRing n + 1

/-- Power `x ^ n` in any `CommRing`. -/
def powRing {F : Type} [CommRing F] (x : F) : Nat → F
  | 0 => 1
  | n + 1 => powRing x n * x

namespace CommRing

variable {F : Type} [CommRing F]

theorem add_zero (a : F) : a + 0 = a := by
  rw [add_comm, zero_add]

theorem mul_one (a : F) : a * 1 = a := by
  rw [mul_comm, one_mul]

theorem right_distrib (a b c : F) : (a + b) * c = a * c + b * c := by
  rw [mul_comm, left_distrib, mul_comm c a, mul_comm c b]

theorem add_neg_cancel (a : F) : a + (-a) = 0 := by
  rw [add_comm, neg_add_cancel]

theorem zero_mul (a : F) : 0 * a = 0 := by
  have h1 : (0 : F) * a + 0 * a = (0 + 0) * a := by rw [← right_distrib]
  have h2 : (0 + 0 : F) * a = 0 * a := by rw [zero_add]
  rw [h2] at h1
  have h3 := congrArg (fun x => x + -(0 * a)) h1
  rw [add_assoc, add_neg_cancel, add_zero] at h3
  exact h3

theorem mul_zero (a : F) : a * 0 = 0 := by
  rw [mul_comm, zero_mul]

theorem neg_mul (a b : F) : (-a) * b = -(a * b) := by
  have h : a * b + (-a) * b = 0 := by
    rw [← right_distrib, add_neg_cancel, zero_mul]
  have h2 := congrArg (fun x => -(a * b) + x) h
  rw [← add_assoc, neg_add_cancel, zero_add, add_zero] at h2
  exact h2

theorem mul_neg (a b : F) : a * (-b) = -(a * b) := by
  rw [mul_comm, neg_mul, mul_comm]

theorem neg_neg (a : F) : -(-a) = a := by
  have h : (-(-a)) + (-a) = 0 := neg_add_cancel (-a)
  have h2 := congrArg (fun x => x + a) h
  rw [add_assoc, neg_add_cancel, add_zero, zero_add] at h2
  exact h2

theorem neg_add (a b : F) : -(a + b) = -a + -b := by
  have h : (a + b) + (-a + -b) = 0 := by
    calc (a + b) + (-a + -b)
        = (a + -a) + (b + -b) := by
          rw [add_assoc, ← add_assoc b (-a) (-b), add_comm b (-a), add_assoc (-a) b (-b), ← add_assoc]
      _ = 0 + 0 := by rw [add_neg_cancel, add_neg_cancel]
      _ = 0 := add_zero 0
  have h2 := congrArg (fun x => -(a + b) + x) h
  rw [← add_assoc, neg_add_cancel, zero_add, add_zero] at h2
  exact h2.symm

theorem neg_sub (a b : F) : -(a - b) = b - a := by
  rw [sub_eq_add_neg, neg_add, neg_neg, add_comm, ← sub_eq_add_neg]

theorem sub_self (a : F) : a - a = 0 := by
  rw [sub_eq_add_neg, add_neg_cancel]

theorem sub_zero (a : F) : a - 0 = a := by
  rw [sub_eq_add_neg]
  have hz : -(0 : F) = 0 := by
    have h := neg_add_cancel (0 : F)
    rw [add_zero] at h
    exact h
  rw [hz, add_zero]

theorem zero_sub (a : F) : 0 - a = -a := by
  rw [sub_eq_add_neg, zero_add]

theorem left_distrib_sub (a b c : F) : a * (b - c) = a * b - a * c := by
  rw [sub_eq_add_neg, left_distrib, mul_neg, ← sub_eq_add_neg]

theorem right_distrib_sub (a b c : F) : (a - b) * c = a * c - b * c := by
  rw [sub_eq_add_neg, right_distrib, neg_mul, ← sub_eq_add_neg]

theorem sub_eq_zero_iff (a b : F) : a - b = 0 ↔ a = b := by
  constructor
  · intro h
    have h2 := congrArg (fun x => x + b) h
    rw [sub_eq_add_neg, add_assoc, neg_add_cancel, add_zero, zero_add] at h2
    exact h2
  · intro h
    rw [h, sub_self]

theorem add_left_cancel {a b c : F} (h : a + b = a + c) : b = c := by
  have h2 := congrArg (fun x => -a + x) h
  rw [← add_assoc, ← add_assoc, neg_add_cancel, zero_add, zero_add] at h2
  exact h2

theorem powRing_add (x : F) (m n : Nat) : powRing x (m + n) = powRing x m * powRing x n := by
  induction n with
  | zero => simp [powRing, mul_one]
  | succ k ih =>
    rw [Nat.add_succ, powRing, ih, powRing, mul_assoc]

theorem powRing_zero (x : F) : powRing x 0 = 1 := rfl
theorem powRing_one (x : F) : powRing x 1 = x := by simp [powRing, one_mul]

theorem ofNatRing_add (m n : Nat) : (ofNatRing (m + n) : F) = ofNatRing m + ofNatRing n := by
  induction n with
  | zero => simp [ofNatRing, add_zero]
  | succ k ih =>
    rw [Nat.add_succ, ofNatRing, ih, ofNatRing, add_assoc]

theorem ofNatRing_mul (m n : Nat) : (ofNatRing (m * n) : F) = ofNatRing m * ofNatRing n := by
  induction n with
  | zero => simp [ofNatRing, mul_zero]
  | succ k ih =>
    rw [Nat.mul_succ, ofNatRing_add, ih, ofNatRing, left_distrib, mul_one]

end CommRing

end Halo2EccLean
