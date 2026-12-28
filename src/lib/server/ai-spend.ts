/**
 * What a signed-in visitor may spend of the owner's AI key.
 *
 * Public sign-up is on by default, so "signed in" means "anyone". The owner is not limited. Everyone
 * else has a limit of their own and a shared one for the whole site, counted in D1 (request-limit.ts).
 * Unlike the other limits this one fails closed: with no working counter only the owner may spend.
 */
import type { D1Database } from '@cloudflare/workers-types';
import { AccountGuardCore } from './generated/account-guard-core.js';
import { hitLimits, type RequestLimit } from './request-limit';

const core = AccountGuardCore.__default;

export type AiKind = 'chat' | 'voice';

export const AI_LIMITS: Record<AiKind, { user: RequestLimit[]; site: RequestLimit[] }> = {
	chat: {
		user: [
			{ scope: 'ai-chat:10m', max: 20, windowSeconds: 600 },
			{ scope: 'ai-chat:day', max: 100, windowSeconds: 86_400 }
		],
		site: [{ scope: 'ai-chat:site-day', max: 300, windowSeconds: 86_400 }]
	},
	// A voice token opens a session this server cannot meter, so the limits are tighter.
	voice: {
		user: [
			{ scope: 'ai-voice:10m', max: 3, windowSeconds: 600 },
			{ scope: 'ai-voice:day', max: 10, windowSeconds: 86_400 }
		],
		site: [{ scope: 'ai-voice:site-day', max: 30, windowSeconds: 86_400 }]
	}
};

/** Most text one request from a visitor may send to the provider. */
export const MAX_CONVERSATION_CHARS = 48_000;
/** Most messages in one such request: empty ones cost tokens too. */
export const MAX_CONVERSATION_MESSAGES = 100;

export type SpendResult =
	{ allowed: true } | { allowed: false; status: 429 | 503; message: string; retryAfter: number };

function refused(retryAfter: number, message: string): SpendResult {
	// retryAfter 0 on a refusal means the counter could not be read.
	return retryAfter === 0
		? { allowed: false, status: 503, message: 'AI is not available right now.', retryAfter }
		: { allowed: false, status: 429, message, retryAfter };
}

/** Count one AI call, and say whether this caller may make it. */
export async function spendAiCall(
	db: D1Database | undefined,
	user: { id: string; isOwner?: boolean },
	kind: AiKind,
	nowMs = Date.now()
): Promise<SpendResult> {
	const isOwner = user.isOwner === true;
	if (isOwner) return { allowed: true };
	if (!db) return refused(0, '');

	const limits = AI_LIMITS[kind];
	const own = await hitLimits(db, limits.user, `user:${user.id}`, nowMs, 'refuse');
	if (!core.ChargeSite(isOwner, own.allowed)) {
		return refused(own.retryAfter, 'You have reached your AI limit for now. Try again later.');
	}

	const site = await hitLimits(db, limits.site, 'all', nowMs, 'refuse');
	if (!site.allowed) {
		return refused(site.retryAfter, 'This site has reached its AI limit for today.');
	}
	return { allowed: true };
}

/**
 * Keep the newest messages that fit in MAX_CONVERSATION_CHARS. Null when the newest one alone does
 * not fit.
 */
export function boundConversation<T extends { content: string }>(
	messages: T[]
): { messages: T[]; dropped: number } | null {
	let used = 0;
	let start = messages.length;
	while (
		start > 0 &&
		messages.length - start < MAX_CONVERSATION_MESSAGES &&
		used + messages[start - 1].content.length <= MAX_CONVERSATION_CHARS
	) {
		used += messages[--start].content.length;
	}
	if (start === messages.length) return null;
	return { messages: messages.slice(start), dropped: start };
}
