import { fireEvent, render } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { goto } from '$app/navigation';
import { closeTopLayer, openLayerCount, pushLayer } from '$lib/ui/shortcuts';
import CommandPalette from './CommandPalette.svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

afterEach(() => {
	while (closeTopLayer());
	vi.mocked(goto).mockClear();
});

const labels = (c: HTMLElement) =>
	Array.from(c.querySelectorAll('.command-label')).map((el) => el.textContent?.trim());

describe('CommandPalette customCommands', () => {
	it('lists custom commands and runs an action', async () => {
		const run = vi.fn();
		const { container } = render(CommandPalette, {
			props: {
				show: true,
				customCommands: [
					{ id: 'export', label: 'Export data', description: 'Download CSV', action: run }
				]
			}
		});
		expect(labels(container)).toContain('Export data');
		const button = Array.from(container.querySelectorAll('button')).find((b) =>
			b.textContent?.includes('Export data')
		) as HTMLButtonElement;
		await fireEvent.click(button);
		expect(run).toHaveBeenCalledOnce();
	});

	it('navigates to an href', async () => {
		const { container } = render(CommandPalette, {
			props: { show: true, customCommands: [{ id: 'a', label: 'Reports', href: '/reports' }] }
		});
		await fireEvent.click(
			Array.from(container.querySelectorAll('button')).find((b) =>
				b.textContent?.includes('Reports')
			) as HTMLButtonElement
		);
		expect(goto).toHaveBeenCalledWith('/reports');
	});

	it('tolerates a command with neither href nor action', async () => {
		const { container } = render(CommandPalette, {
			props: { show: true, customCommands: [{ id: 'b', label: 'Nothing' }] }
		});
		await fireEvent.click(
			Array.from(container.querySelectorAll('button')).find((b) =>
				b.textContent?.includes('Nothing')
			) as HTMLButtonElement
		);
		expect(goto).not.toHaveBeenCalled();
	});
});

describe('CommandPalette as an Escape layer', () => {
	it('registers a layer while open and releases it when closed', async () => {
		const { component } = render(CommandPalette, { props: { show: true } });
		await Promise.resolve();
		expect(openLayerCount()).toBe(1);
		component.show = false;
		await Promise.resolve();
		await Promise.resolve();
		expect(openLayerCount()).toBe(0);
	});

	it('Escape closes the newest layer only', async () => {
		render(CommandPalette, { props: { show: true } });
		await Promise.resolve();
		const above = vi.fn();
		pushLayer(above);
		await fireEvent.keyDown(window, { key: 'Escape' });
		expect(above).toHaveBeenCalledOnce();
		expect(openLayerCount()).toBe(1);
	});

	it('Escape leaves an open native dialog to close itself', async () => {
		const { component } = render(CommandPalette, { props: { show: true } });
		const dialog = document.createElement('dialog');
		dialog.setAttribute('open', '');
		document.body.appendChild(dialog);
		await fireEvent.keyDown(window, { key: 'Escape' });
		expect(component.show).toBe(true);
		dialog.remove();
	});
});
