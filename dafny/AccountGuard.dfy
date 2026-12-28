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

  // ---- A provider-confirmed email that matches an account nobody has linked it to ----

  // 0 join the account, 1 remove every way into it and then join, 2 do not join.
  // primary: the email is the account's own, not one of its extra login emails.
  // confirmed: a provider has confirmed the account's own email before now.
  function EmailJoin(primary: bool, confirmed: bool): int {
    if !primary then 2
    else if confirmed then 0
    else 1
  }

  // The ways into an account afterwards: what was there, or nothing, plus the new provider.
  function Joined(primary: bool, confirmed: bool, before: set<string>, provider: string): set<string> {
    match EmailJoin(primary, confirmed)
    case 0 => before + {provider}
    case 1 => {provider}
    case _ => before
  }

  lemma NothingPlantedSurvives(confirmed: bool, before: set<string>, planted: string, provider: string)
    requires !confirmed && planted != provider
    ensures planted !in Joined(true, confirmed, before, provider)
  {}

  // An account made by a provider sign-in has that provider's id as its own, and old accounts
  // with no stored link are found by it. Only an unconfirmed account may be found that way.
  function IdOpens(confirmed: bool): bool { !confirmed }

  // Joining by email leaves the account confirmed, so whoever made it cannot get back by id.
  lemma ClaimedIdIsShut(confirmed: bool)
    ensures !IdOpens(confirmed || EmailJoin(true, confirmed) == 1)
  {}

  lemma ExtraEmailNeverJoins(confirmed: bool, before: set<string>, provider: string)
    ensures Joined(false, confirmed, before, provider) == before
  {}
}
