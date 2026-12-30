import type { D1Database } from '@cloudflare/workers-types';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
	AI_LIMITS,
	boundConversation,
	MAX_CONVERSATION_CHARS,
	MAX_CONVERSATION_MESSAGES,
	spendAiCall
} from '../../src/lib/server/ai-spend';
import { createSqliteD1 } from '../helpers/sqlite-d1';

const NOW = Date.UTC(2027, 0, 1, 12, 0, 0);
const userMax = AI_LIMITS.chat.user[0].max;

async function siteHits(db: D1Database) {
	const row = await db
		.prepare(
			"SELECT COALESCE(SUM(hits), 0) AS n FROM request_limits WHERE scope = 'ai-chat:site-day'"
		)
		.first<{ n: number }>();
	return Number(row?.n);
}

describe('AI spending limits', () => {
	it('never limits or counts the owner', async () => {
		const db = createSqliteD1();
		for (let i = 0; i < userMax + 5; i++) {
			expect(await spendAiCall(db, { id: 'o', isOwner: true }, 'chat', NOW)).toEqual({
				allowed: true
			});
		}
		expect(await siteHits(db)).toBe(0);
	});

	it('refuses one account past its limit and stops charging the site', async () => {
		const db = createSqliteD1();
		for (let i = 0; i < userMax; i++) {
			expect((await spendAiCall(db, { id: 'a' }, 'chat', NOW)).allowed).toBe(true);
		}
		const refused = await spendAiCall(db, { id: 'a' }, 'chat', NOW);
		expect(refused).toMatchObject({ allowed: false, status: 429 });
		await spendAiCall(db, { id: 'a' }, 'chat', NOW);
		expect(await siteHits(db)).toBe(userMax);
		expect((await spendAiCall(db, { id: 'b' }, 'chat', NOW)).allowed).toBe(true);
	});

	it('refuses every visitor once the shared limit is used', async () => {
		const db = createSqliteD1();
		const siteMax = AI_LIMITS.voice.site[0].max;
		for (let i = 0; i < siteMax; i++) {
			expect((await spendAiCall(db, { id: `u${i}` }, 'voice', NOW)).allowed).toBe(true);
		}
		expect(await spendAiCall(db, { id: 'late' }, 'voice', NOW)).toMatchObject({
			allowed: false,
			status: 429,
			message: 'This site has reached its AI limit for today.'
		});
	});

	it('fails closed for visitors when it cannot count', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const broken = {
			prepare: () => {
				throw new Error('no table');
			}
		} as unknown as D1Database;
		for (const db of [broken, undefined]) {
			expect(await spendAiCall(db, { id: 'a' }, 'chat', NOW)).toMatchObject({
				allowed: false,
				status: 503
			});
			expect((await spendAiCall(db, { id: 'o', isOwner: true }, 'chat', NOW)).allowed).toBe(true);
		}
	});

	it('property: however often one account calls, the site is charged at most its own limit', async () => {
		await fc.assert(
			fc.asyncProperty(fc.integer({ min: 0, max: 60 }), async (calls) => {
				const db = createSqliteD1();
				for (let i = 0; i < calls; i++) await spendAiCall(db, { id: 'a' }, 'chat', NOW);
				expect(await siteHits(db)).toBe(Math.min(calls, userMax));
			}),
			{ numRuns: 15 }
		);
	});

	it('keeps only so many messages, however short', () => {
		const empty = Array.from({ length: MAX_CONVERSATION_MESSAGES + 7 }, () => ({ content: '' }));
		expect(boundConversation(empty)).toMatchObject({ dropped: 7 });
	});

	it('property: a kept conversation is the newest run that fits', () => {
		const message = fc.record({
			content: fc.integer({ min: 0, max: 30_000 }).map((n) => 'x'.repeat(n))
		});
		fc.assert(
			fc.property(fc.array(message, { minLength: 1, maxLength: 8 }), (messages) => {
				const result = boundConversation(messages);
				const size = (list: { content: string }[]) =>
					list.reduce((sum, m) => sum + m.content.length, 0);
				if (!result) {
					expect(messages.at(-1)!.content.length).toBeGreaterThan(MAX_CONVERSATION_CHARS);
					return;
				}
				expect(result.messages).toEqual(messages.slice(result.dropped));
				expect(size(result.messages)).toBeLessThanOrEqual(MAX_CONVERSATION_CHARS);
				if (result.dropped > 0) {
					expect(size(messages.slice(result.dropped - 1))).toBeGreaterThan(MAX_CONVERSATION_CHARS);
				}
			})
		);
	});
});
