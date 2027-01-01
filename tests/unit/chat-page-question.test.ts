/**
 * The chat page takes `?q=` from "Ask AI", fills the box, and drops it from the
 * address.
 */
import { render, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';

const navigation = vi.hoisted(() => ({ arrive: () => {}, goto: vi.fn() }));
const location = vi.hoisted(() => ({ url: new URL('https://x.test/chat?q=hello%20world') }));

vi.mock('$app/navigation', async () => {
	const { onMount } = await import('svelte');
	return {
		goto: navigation.goto,
		afterNavigate: (callback: () => void) => {
			navigation.arrive = callback;
			onMount(callback);
		}
	};
});

vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	return {
		page: readable(null, (set) => {
			set({
				get url() {
					return location.url;
				}
			} as never);
		})
	};
});

describe('chat page question', () => {
	it('fills the box on arrival, and again when asked while already there', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
		const { default: ChatPage } = await import('../../src/routes/chat/+page.svelte');
		render(ChatPage, { props: { data: { userId: 'u1', voiceAvailable: false } as never } });

		const box = screen.getByPlaceholderText(/message/i) as HTMLTextAreaElement;
		await waitFor(() => expect(box.value).toBe('hello world'));
		expect(navigation.goto).toHaveBeenCalledWith(
			'/chat',
			expect.objectContaining({ replaceState: true })
		);

		location.url = new URL('https://x.test/chat?q=second');
		navigation.arrive();
		await waitFor(() => expect(box.value).toBe('second'));
	});
});
