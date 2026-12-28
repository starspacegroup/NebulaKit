// Two account rules, proved, compiled to JS for src/lib/server/password-change.ts and ai-spend.ts.
// Pure: the TS wrappers do the D1 work and pass values in.

module AccountGuardCore {
  // ---- Who may set a password ----

  const FreshSignInSeconds: int := 900

  // 0 allowed, 1 signed in as someone else, 2 current password wrong, 3 sign-in too old.
  // sessionAge < 0 means the age is unknown.
  function PasswordChange(impersonating: bool, hasPassword: bool, currentOk: bool, sessionAge: int): int {
    if impersonating then 1
    else if hasPassword then (if currentOk then 0 else 2)
    else if 0 <= sessionAge <= FreshSignInSeconds then 0
    else 3
  }

  lemma AllowedMeansProven(impersonating: bool, hasPassword: bool, currentOk: bool, sessionAge: int)
    requires PasswordChange(impersonating, hasPassword, currentOk, sessionAge) == 0
    ensures !impersonating
    ensures hasPassword ==> currentOk
    ensures !hasPassword ==> 0 <= sessionAge <= FreshSignInSeconds
  {}

  // ---- Who is charged to the site-wide AI budget ----

  // A call counts against the shared budget only when it passed the caller's own limit,
  // so a refused caller cannot use up what everyone else shares.
  function ChargeSite(isOwner: bool, userAllowed: bool): bool { !isOwner && userAllowed }

  // Model: n calls in one window by one account that is not the owner. Returns the site count.
  function Run(n: nat, userHits: nat, site: nat, userMax: nat): nat
    decreases n
  {
    if n == 0 then site
    else Run(n - 1, userHits + 1, if ChargeSite(false, userHits + 1 <= userMax) then site + 1 else site, userMax)
  }

  lemma OneAccountIsBounded(n: nat, userHits: nat, site: nat, userMax: nat)
    ensures Run(n, userHits, site, userMax) <= site + (if userMax > userHits then userMax - userHits else 0)
    decreases n
  {
    if n > 0 {
      OneAccountIsBounded(n - 1, userHits + 1, if userHits + 1 <= userMax then site + 1 else site, userMax);
    }
  }
}
