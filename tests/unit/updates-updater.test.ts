import { describe, expect, it, vi } from 'vitest';
import { AWAY_MS } from '$lib/updates/policy';
import { createUpdater } from '$lib/updates/updater';

function setup(over: { held?: boolean; agree?: boolean; newBuild?: boolean } = {}) {
	const state = { held: false, agree: true, newBuild: true, time: 0, ...over };
	const offers: (() => void)[] = [];
	const deps = {
		check: vi.fn(async () => state.newBuild),
		held: () => state.held,
		reload: vi.fn(),
		load: vi.fn(),
		offer: vi.fn((updateNow: () => void) => void offers.push(updateNow)),
		confirm: vi.fn(async () => state.agree),
		now: () => state.time
	};
	return { state, deps, offers, updater: createUpdater(deps) };
}
const nav = {
	type: 'link',
	willUnload: false,
	from: { url: new URL('https://app.test/a') },
	to: { url: new URL('https://app.test/b') }
};

describe('createUpdater', () => {
	it('does nothing while the build is the same', async () => {
		const { updater, deps } = setup({ newBuild: false });
		await updater.poll();
		expect(updater.navigate(nav)).toBe(false);
		expect(deps.offer).not.toHaveBeenCalled();
		expect(deps.load).not.toHaveBeenCalled();
	});

	it('offers once, then loads the next page in full', async () => {
		const { updater, deps } = setup();
		await updater.poll();
		updater.setReady();
		expect(deps.offer).toHaveBeenCalledTimes(1);
		expect(deps.reload).not.toHaveBeenCalled();
		expect(updater.navigate(nav)).toBe(true);
		expect(deps.load).toHaveBeenCalledWith('https://app.test/b');
	});

	it('leaves a navigation alone while something is unsaved', () => {
		const { updater, deps } = setup({ held: true });
		updater.setReady();
		expect(updater.navigate(nav)).toBe(false);
		expect(deps.load).not.toHaveBeenCalled();
	});

	it('reloads on return only after being away long enough', async () => {
		const { updater, deps, state } = setup();
		await updater.visibility(false);
		expect(deps.reload).not.toHaveBeenCalled();
		await updater.visibility(true);
		state.time += AWAY_MS - 1;
		await updater.visibility(false);
		expect(deps.reload).not.toHaveBeenCalled();
		await updater.visibility(true);
		state.time += AWAY_MS;
		await updater.visibility(false);
		expect(deps.reload).toHaveBeenCalledTimes(1);
	});

	it('the button asks first when work would be lost, and offers again after a no', async () => {
		const { updater, deps, state, offers } = setup({ held: true, agree: false });
		updater.setReady();
		offers[0]();
		await vi.waitFor(() => expect(offers).toHaveLength(2));
		expect(deps.reload).not.toHaveBeenCalled();
		state.agree = true;
		offers[1]();
		await vi.waitFor(() => expect(deps.reload).toHaveBeenCalledTimes(1));
	});

	it('the button does not ask when nothing would be lost', async () => {
		const { updater, deps } = setup();
		await updater.updateNow();
		expect(deps.confirm).not.toHaveBeenCalled();
		expect(deps.reload).toHaveBeenCalledTimes(1);
	});

	it('works with the real clock', async () => {
		const { deps } = setup();
		const updater = createUpdater({ ...deps, now: undefined });
		await updater.visibility(true);
		await updater.visibility(false);
		expect(deps.reload).not.toHaveBeenCalled();
	});
});
