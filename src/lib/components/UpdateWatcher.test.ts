import { render } from '@testing-library/svelte';
import { get } from 'svelte/store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toast } from '$lib/ui/toast';
import UpdateWatcher from './UpdateWatcher.svelte';

const kit = vi.hoisted(() => ({
	isNew: false,
	navigate: null as null | ((n: unknown) => void)
}));
vi.mock('$app/navigation', () => ({
	beforeNavigate: (fn: (n: unknown) => void) => (kit.navigate = fn)
}));
vi.mock('$app/stores', () => ({
	updated: {
		check: async () => kit.isNew,
		subscribe: (fn: (v: boolean) => void) => {
			fn(kit.isNew);
			return () => {};
		}
	}
}));

afterEach(() => {
	toast.clear();
	vi.useRealTimers();
	kit.isNew = false;
});

const navigation = () => ({
	type: 'link',
	willUnload: false,
	from: { url: new URL('https://app.test/a') },
	to: { url: new URL('https://app.test/b') },
	cancel: vi.fn()
});

describe('UpdateWatcher', () => {
	it('offers a new build it finds, and loads the next page in full', async () => {
		vi.useFakeTimers();
		const load = vi.fn();
		const reload = vi.fn();
		const view = render(UpdateWatcher, { props: { intervalMs: 1000, load, reload } });

		const before = navigation();
		kit.navigate!(before);
		expect(before.cancel).not.toHaveBeenCalled();

		kit.isNew = true;
		window.dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(1000);
		document.dispatchEvent(new Event('visibilitychange'));
		await vi.advanceTimersByTimeAsync(0);

		const [offer] = get(toast);
		expect(get(toast)).toHaveLength(1);
		expect(offer.duration).toBe(0);

		const after = navigation();
		kit.navigate!(after);
		expect(after.cancel).toHaveBeenCalled();
		expect(load).toHaveBeenCalledWith('https://app.test/b');

		offer.action!.onClick();
		await vi.advanceTimersByTimeAsync(0);
		expect(reload).toHaveBeenCalled();
		view.unmount();
	});

	it('reloads once when a script of this build will not load', () => {
		sessionStorage.clear();
		const reload = vi.fn();
		const view = render(UpdateWatcher, { props: { reload } });
		const first = new Event('vite:preloadError', { cancelable: true });
		window.dispatchEvent(first);
		window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
		expect(reload).toHaveBeenCalledTimes(1);
		expect(first.defaultPrevented).toBe(true);
		view.unmount();
	});
});
