/**
 * Wishlist purchase accounting. The rules are proved in dafny/GiftCore.dfy (ClaimWithinWanted,
 * NeverOversold, PaidIsPermanent, CancelledHoldsNothing, LapsedHoldReleases, CountedBounded) and
 * compiled to ./generated/gift-core.js by scripts/build-dafny.mjs. This file is the typed
 * boundary. wishlists.ts runs the same rule in SQL (`TAKEN_SQL`), and a test holds the two to the
 * same answer.
 */
import BigNumber from 'bignumber.js';
import { GiftCore } from './generated/gift-core.js';
import type { OrderStatus } from './types';

const core = GiftCore.__default;
const big = (n: number) => new BigNumber(n);

/** A pending gift order holds its units this long (GiftCore.HoldMinutes). */
export const HOLD_MINUTES = core.HoldMinutes.toNumber();

const STATUS_CODE: Record<OrderStatus, number> = {
	pending: 0,
	paid: 1,
	fulfilling: 2,
	shipped: 3,
	delivered: 4,
	cancelled: 5
};

/** Units one order's claim counts for right now. */
export function countedUnits(status: OrderStatus, ageMinutes: number, quantity: number): number {
	return core
		.Counted(big(STATUS_CODE[status]), big(Math.max(0, Math.floor(ageMinutes))), big(quantity))
		.toNumber();
}

/** Units of an item still free to buy. */
export function remainingUnits(wanted: number, taken: number): number {
	return core.Remaining(big(wanted), big(taken)).toNumber();
}

/** May a buyer claim `want` more units? */
export function canClaim(wanted: number, taken: number, want: number): boolean {
	return core.CanClaim(big(wanted), big(taken), big(want));
}
