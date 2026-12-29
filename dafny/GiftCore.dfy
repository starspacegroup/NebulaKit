// Wishlist purchase accounting, proved, compiled to JS for packages/commerce/src/gift-core.ts.
// A wishlist item wants `wanted` units. Gift orders claim units; what a claim counts for depends
// on the order's status:
//   status:  0 pending, 1 paid, 2 fulfilling, 3 shipped, 4 delivered, 5 cancelled
//            (same codes as PaymentCore)
// A pending order holds its units for HoldMinutes, then lets them go. A paid order keeps them for
// good. A cancelled order never holds any.

module GiftCore {
  const HoldMinutes: int := 30

  // Units one order's claim counts for right now.
  function Counted(status: int, ageMinutes: int, qty: int): int
    requires qty >= 0
  {
    if status == 5 then 0
    else if status == 0 then (if ageMinutes < HoldMinutes then qty else 0)
    else qty
  }

  function Remaining(wanted: int, taken: int): int {
    if wanted > taken then wanted - taken else 0
  }

  // May a buyer claim `want` more units of an item, given what is taken already?
  predicate CanClaim(wanted: int, taken: int, want: int) {
    want >= 1 && want <= Remaining(wanted, taken)
  }

  // ---- Theorem 1: a claim that is allowed never takes more than the owner wanted ----
  lemma ClaimWithinWanted(wanted: int, taken: int, want: int)
    requires wanted >= 0 && 0 <= taken <= wanted && CanClaim(wanted, taken, want)
    ensures taken + want <= wanted
  {}

  // ---- Theorem 2: a sequence of allowed claims never oversells ----
  function Apply(wanted: int, taken: int, want: int): int {
    if CanClaim(wanted, taken, want) then taken + want else taken
  }

  function RunClaims(wanted: int, taken: int, claims: seq<int>): int
    decreases |claims|
  {
    if |claims| == 0 then taken
    else RunClaims(wanted, Apply(wanted, taken, claims[0]), claims[1..])
  }

  lemma NeverOversold(wanted: int, taken: int, claims: seq<int>)
    requires wanted >= 0 && 0 <= taken <= wanted
    ensures 0 <= RunClaims(wanted, taken, claims) <= wanted
    decreases |claims|
  {
    if |claims| > 0 { NeverOversold(wanted, Apply(wanted, taken, claims[0]), claims[1..]); }
  }

  // ---- Theorem 3: a paid order's units are never given back by time passing ----
  lemma PaidIsPermanent(status: int, age1: int, age2: int, qty: int)
    requires qty >= 0 && 1 <= status <= 4
    ensures Counted(status, age1, qty) == qty == Counted(status, age2, qty)
  {}

  // ---- Theorem 4: a cancelled order holds nothing, a lapsed pending hold holds nothing ----
  lemma CancelledHoldsNothing(age: int, qty: int)
    requires qty >= 0
    ensures Counted(5, age, qty) == 0
  {}

  lemma LapsedHoldReleases(age: int, qty: int)
    requires qty >= 0 && age >= HoldMinutes
    ensures Counted(0, age, qty) == 0
  {}

  // A counted claim is never more than the claim, never negative.
  lemma CountedBounded(status: int, age: int, qty: int)
    requires qty >= 0
    ensures 0 <= Counted(status, age, qty) <= qty
  {}

  // Remaining is never negative and never above what was wanted.
  lemma RemainingBounded(wanted: int, taken: int)
    requires wanted >= 0 && taken >= 0
    ensures 0 <= Remaining(wanted, taken) <= wanted
  {}
}
