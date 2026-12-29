import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Toaster from './Toaster.svelte';
import { toast } from './toast';

afterEach(() => toast.clear());

describe('Toaster', () => {
	it('shows an action button that runs and closes the toast', async () => {
		const undo = vi.fn();
		render(Toaster);
		toast.success('Deleted', { action: { label: 'Undo', onClick: undo } });
		await fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
		expect(undo).toHaveBeenCalledOnce();
		expect(screen.queryByText('Deleted')).toBeNull();
	});

	it('has no action button when none was given', async () => {
		render(Toaster);
		toast.info('Hello');
		await screen.findByText('Hello');
		expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
		expect(screen.getByRole('button', { name: 'Dismiss' })).toBeTruthy();
	});
});
