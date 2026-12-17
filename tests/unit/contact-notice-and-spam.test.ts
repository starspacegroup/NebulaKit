import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { D1Database } from '@cloudflare/workers-types';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import {
	countContactFormSubmissions,
	createContactFormSubmission,
	getContactFormSubmission,
	listContactFormSubmissions,
	setContactFormSubmissionSpam
} from '../../src/lib/services/contact';
import { oneLine, sendContactNotice } from '../../src/lib/server/contact-emails';
import { actions } from '../../src/routes/admin/contact-form-submission/[id]/+page.server';
import { load } from '../../src/routes/admin/contact-form-submissions/+page.server';
import { AUDIT_RULES } from '../../src/lib/server/audit';

let db: D1Database;
beforeEach(() => {
	db = createSqliteD1();
});

const input = (n: string) => ({ name: n, email: `${n}@x.co`, message: 'hello' });
const env = (extra: object = {}) =>
	({ env: { DB: db, RESEND_API_KEY: 're_x', EMAIL_FROM: 'Site <s@x.co>', ...extra } }) as never;

describe('contact owner notice', () => {
	it('sends once to the owner with the visitor in Reply-To', async () => {
		const sub = await createContactFormSubmission(db, {
			...input('x'),
			name: 'Ada\nLovelace',
			email: 'ada@x.co'
		});
		const fetchMock = vi.fn(
			async () => new Response(JSON.stringify({ id: 'm1' }), { status: 200 })
		);
		vi.stubGlobal('fetch', fetchMock);
		const platform = env({ CONTACT_NOTIFY_EMAIL: ' owner@site.co ' });
		expect(await sendContactNotice(platform, sub)).toEqual({ ok: true, id: 'm1' });
		const sent = JSON.parse(
			(fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body
		);
		expect(sent.to).toEqual(['owner@site.co']);
		expect(sent.subject).toBe('New message from Ada Lovelace');
		expect(JSON.stringify(sent)).toContain(sub.email);
		// the email_log claim makes a repeat a no-op
		expect(await sendContactNotice(platform, sub)).toMatchObject({
			ok: false,
			reason: 'already-sent'
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});
	it('sends nothing without an owner address', async () => {
		const sub = await createContactFormSubmission(db, input('b'));
		expect(await sendContactNotice(env(), sub)).toMatchObject({
			ok: false,
			reason: 'no-recipient'
		});
		expect(await sendContactNotice(undefined, sub)).toMatchObject({ ok: false });
	});
	it('oneLine flattens whitespace and clips', () => {
		expect(oneLine('a\r\nb\t c')).toBe('a b c');
		expect(oneLine('x'.repeat(200))).toHaveLength(80);
	});
});

describe('spam', () => {
	it('hides spam by default, lists it on request, and is reversible', async () => {
		const a = await createContactFormSubmission(db, input('a'));
		await createContactFormSubmission(db, input('b'));
		await setContactFormSubmissionSpam(db, a.id, true);
		expect((await getContactFormSubmission(db, a.id))?.isSpam).toBe(true);
		expect((await getContactFormSubmission(db, a.id))?.isResolved).toBe(true);
		expect(await countContactFormSubmissions(db)).toBe(1);
		expect(await countContactFormSubmissions(db, { spamOnly: true })).toBe(1);
		expect((await listContactFormSubmissions(db, { spamOnly: true }))[0].id).toBe(a.id);
		expect(await countContactFormSubmissions(db, { unresolvedOnly: true })).toBe(1);
		await setContactFormSubmissionSpam(db, a.id, false);
		expect(await countContactFormSubmissions(db)).toBe(2);
	});

	const ev = (user: object | null, dbv: unknown = db, id = 'x') =>
		({ locals: { user }, platform: { env: { DB: dbv } }, params: { id } }) as never;

	it('the admin actions are guarded, audited and redirect', async () => {
		const a = await createContactFormSubmission(db, input('a'));
		await expect(actions.spam(ev({ id: 'u' }, db, a.id))).rejects.toMatchObject({ status: 403 });
		await expect(actions.spam(ev({ id: 'o', isOwner: true }, null, a.id))).rejects.toMatchObject({
			status: 500
		});
		await expect(actions.spam(ev({ id: 'o', isOwner: true }, db, a.id))).rejects.toMatchObject({
			status: 302
		});
		expect((await getContactFormSubmission(db, a.id))?.isSpam).toBe(true);
		await expect(actions.notspam(ev({ id: 'o', isOwner: true }, null, a.id))).rejects.toMatchObject(
			{ status: 500 }
		);
		await expect(actions.notspam(ev({ id: 'o', isOwner: true }, db, a.id))).rejects.toMatchObject({
			status: 302,
			location: '/admin/contact-form-submissions?spam=1'
		});
		expect((await getContactFormSubmission(db, a.id))?.isSpam).toBe(false);
		expect(AUDIT_RULES['ACTION /admin/contact-form-submission/[id]?/spam'].action).toBe(
			'contact.spam'
		);
		expect(AUDIT_RULES['ACTION /admin/contact-form-submission/[id]?/notspam'].action).toBe(
			'contact.not_spam'
		);
	});

	it('the inbox load filters on ?spam=1', async () => {
		const a = await createContactFormSubmission(db, input('a'));
		await setContactFormSubmissionSpam(db, a.id, true);
		const call = (q: string) =>
			load({
				locals: { user: { id: 'o', isOwner: true } },
				platform: { env: { DB: db } },
				url: new URL(`http://x/admin/contact-form-submissions${q}`),
				cookies: { get: () => '1' }
			} as never) as Promise<{ total: number; spamOnly: boolean }>;
		expect((await call('')).total).toBe(0);
		expect(await call('?spam=1')).toMatchObject({ total: 1, spamOnly: true });
	});
});
