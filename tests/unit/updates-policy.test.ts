import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
	AWAY_MS,
	fullLoadTarget,
	shouldReload,
	type Moment,
	type NavigationLike
} from '$lib/updates/policy';

const moments: Moment[] = ['route', 'visible', 'tick', 'button'];
const situation = fc.record({
	ready: fc.boolean(),
	held: fc.boolean(),
	hiddenMs: fc.integer({ min: 0, max: 600_000 }),
	moment: fc.constantFrom(...moments)
});

describe('shouldReload', () => {
	it('never reloads onto a version that is not there', () => {
		fc.assert(
			fc.property(situation, (s) => {
				if (!s.ready) expect(shouldReload(s)).toBe(false);
			})
		);
	});

	it('with unsaved work, only the button reloads', () => {
		fc.assert(
			fc.property(situation, (s) => {
				if (s.held && s.moment !== 'button') expect(shouldReload(s)).toBe(false);
			})
		);
	});

	it('takes the new version only at a moment that already changes the page', () => {
		const base = { ready: true, held: false, hiddenMs: 0 };
		expect(shouldReload({ ...base, moment: 'route' })).toBe(true);
		expect(shouldReload({ ...base, moment: 'tick' })).toBe(false);
		expect(shouldReload({ ...base, moment: 'visible', hiddenMs: AWAY_MS - 1 })).toBe(false);
		expect(shouldReload({ ...base, moment: 'visible', hiddenMs: AWAY_MS })).toBe(true);
		expect(shouldReload({ ...base, held: true, moment: 'button' })).toBe(true);
	});
});

describe('fullLoadTarget', () => {
	const at = (path: string) => ({ url: new URL(path, 'https://app.test') });
	const nav = (over: Partial<NavigationLike> = {}): NavigationLike => ({
		type: 'link',
		willUnload: false,
		from: at('/a'),
		to: at('/b'),
		...over
	});

	it('loads another page in full', () => {
		expect(fullLoadTarget(nav())).toBe('https://app.test/b');
		expect(fullLoadTarget(nav({ from: null }))).toBe('https://app.test/b');
		expect(fullLoadTarget(nav({ to: at('/a?page=2') }))).toBe('https://app.test/a?page=2');
		expect(fullLoadTarget(nav({ to: at('/b#part') }))).toBe('https://app.test/b#part');
	});

	it('leaves back and forward, anchors, and loads that happen anyway', () => {
		expect(fullLoadTarget(nav({ type: 'popstate' }))).toBeNull();
		expect(fullLoadTarget(nav({ willUnload: true }))).toBeNull();
		expect(fullLoadTarget(nav({ to: null }))).toBeNull();
		expect(fullLoadTarget(nav({ to: at('/a#part') }))).toBeNull();
	});
});
