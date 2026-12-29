import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	TURNSTILE_SCRIPT,
	loadTurnstile,
	resetTurnstileLoader,
	turnstileWidget,
	type TurnstileApi
} from './turnstile';

type W = Window & { turnstile?: TurnstileApi };
const w = () => window as W;

function fakeApi(id: string | null | undefined = 'w1') {
	return { render: vi.fn(() => id), remove: vi.fn() } satisfies TurnstileApi;
}
/** Scripts the loader appended. happy-dom would try (and refuse) to load them, so capture instead. */
let added: HTMLScriptElement[] = [];
const scripts = () => added;
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
	resetTurnstileLoader();
	delete w().turnstile;
	added = [];
	vi.spyOn(document.head, 'appendChild').mockImplementation(((node: Node) => {
		added.push(node as HTMLScriptElement);
		return node;
	}) as never);
});
afterEach(() => {
	vi.restoreAllMocks();
	delete w().turnstile;
	resetTurnstileLoader();
});

describe('loadTurnstile', () => {
	it('uses explicit rendering, so a form shown after navigation still gets a widget', () => {
		expect(TURNSTILE_SCRIPT).toContain('render=explicit');
	});
	it('resolves at once when the API is already there, without adding a script', async () => {
		const api = fakeApi();
		w().turnstile = api;
		expect(await loadTurnstile()).toBe(api);
		expect(scripts()).toHaveLength(0);
	});
	it('adds one script for any number of callers and resolves on load', async () => {
		const a = loadTurnstile();
		const b = loadTurnstile();
		expect(a).toBe(b);
		expect(scripts()).toHaveLength(1);
		const api = fakeApi();
		w().turnstile = api;
		scripts()[0].onload?.(new Event('load'));
		expect(await a).toBe(api);
	});
	it('rejects, and lets a later call try again, when the script fails or loads without an API', async () => {
		const first = loadTurnstile();
		scripts()[0].onerror?.(new Event('error'));
		await expect(first).rejects.toThrow('failed to load');
		const second = loadTurnstile();
		expect(scripts()).toHaveLength(2);
		scripts()[1].onload?.(new Event('load'));
		await expect(second).rejects.toThrow('without its API');
	});
});

describe('turnstileWidget', () => {
	it('renders into the node with the site key and removes the widget on destroy', async () => {
		const api = fakeApi('abc');
		w().turnstile = api;
		const node = document.createElement('div');
		const action = turnstileWidget(node, 'site-key');
		await tick();
		expect(api.render).toHaveBeenCalledWith(node, { sitekey: 'site-key' });
		action.destroy();
		expect(api.remove).toHaveBeenCalledWith('abc');
	});
	it('works again on a second mount (client-side navigation back to the form)', async () => {
		const api = fakeApi('x');
		w().turnstile = api;
		for (let i = 0; i < 2; i++) {
			const a = turnstileWidget(document.createElement('div'), 'k');
			await tick();
			a.destroy();
		}
		expect(api.render).toHaveBeenCalledTimes(2);
		expect(api.remove).toHaveBeenCalledTimes(2);
	});
	it('does not render when destroyed before the script arrives', async () => {
		const node = document.createElement('div');
		const action = turnstileWidget(node, 'k');
		action.destroy();
		const api = fakeApi();
		w().turnstile = api;
		scripts()[0].onload?.(new Event('load'));
		await tick();
		expect(api.render).not.toHaveBeenCalled();
		expect(api.remove).not.toHaveBeenCalled();
	});
	it('swallows a load failure and has nothing to remove', async () => {
		const action = turnstileWidget(document.createElement('div'), 'k');
		scripts()[0].onerror?.(new Event('error'));
		await tick();
		expect(() => action.destroy()).not.toThrow();
	});
	it('does not call remove when render gave no id', async () => {
		const api = fakeApi(null);
		w().turnstile = api;
		const action = turnstileWidget(document.createElement('div'), 'k');
		await tick();
		action.destroy();
		expect(api.remove).not.toHaveBeenCalled();
	});
});
