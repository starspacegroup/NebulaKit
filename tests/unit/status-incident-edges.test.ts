import { describe, expect, it } from 'vitest';
import { createSqliteD1 } from '../helpers/sqlite-d1';
import {
	addIncidentUpdate,
	createIncident,
	getStatusSnapshot,
	recordStatus
} from '../../src/lib/server/status';

const START = Date.parse('2026-11-17T10:00:00Z');
const at = (minutes: number) => new Date(START + minutes * 60_000);
const down = { ok: false, ms: null };
const up = { ok: true, ms: 120 };

describe('status incidents, odd orders', () => {
	it('recovering after staff already resolved the automatic incident adds nothing', async () => {
		const db = createSqliteD1();
		for (let i = 0; i < 3; i++) await recordStatus(db, { website: up }, at(i));
		await recordStatus(db, { website: down }, at(3));
		await recordStatus(db, { website: down }, at(4));
		const open = (await getStatusSnapshot(db, at(4))).openIncidents;
		expect(open).toHaveLength(1);

		const resolved = await addIncidentUpdate(
			db,
			{ incidentId: open[0].id, status: 'resolved', message: 'Fixed by hand.', by: 'a1' },
			at(5)
		);
		expect(resolved).toEqual({ ok: true });
		for (let i = 6; i < 10; i++) await recordStatus(db, { website: up }, at(i));
		const updates = await db
			.prepare('SELECT COUNT(*) AS n FROM status_incident_updates WHERE incident_id = ?')
			.bind(open[0].id)
			.first<{ n: number }>();
		// the opening note and the manual one; the recovery found nothing to close
		expect(updates?.n).toBe(2);
		expect((await getStatusSnapshot(db, at(10))).openIncidents).toEqual([]);
	});

	it('refuses an update with no words, or for an incident that is not there', async () => {
		const db = createSqliteD1();
		expect(
			await addIncidentUpdate(db, { incidentId: 1, status: 'resolved', message: '  ' })
		).toEqual({
			ok: false,
			error: 'Write what changed.'
		});
		expect(
			await addIncidentUpdate(db, { incidentId: 99, status: 'resolved', message: 'x' })
		).toEqual({
			ok: false,
			error: 'That incident does not exist.'
		});
	});

	it('a manual incident with no message gets a default one, and an unknown status falls back', async () => {
		const db = createSqliteD1();
		const made = await createIncident(
			db,
			{
				title: 'Slow',
				impact: 'weird',
				status: 'weird',
				components: ['website'],
				message: ''
			} as never,
			at(0)
		);
		expect(made).toMatchObject({ ok: true });
		const update = await db
			.prepare('SELECT body FROM status_incident_updates ORDER BY id LIMIT 1')
			.first<{ body: string }>();
		expect(update?.body).toBe('We are looking into this.');
	});
});
