/**
 * "Ask AI" in the command palette must not lose the question.
 */
import { render, screen, waitFor } from '@testing-library/svelte';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import ChatInterface from '../../src/lib/components/ChatInterface.svelte';
import { chatQuestion, MAX_MESSAGE_LENGTH } from '../../src/lib/utils/chat-question';

const chatUrl = (q: string) => new URL(`https://x.test/chat?q=${encodeURIComponent(q)}`);

describe('chatQuestion', () => {
	it('is null without a question', () => {
		expect(chatQuestion(new URL('https://x.test/chat'))).toBeNull();
		expect(chatQuestion(chatUrl('   '))).toBeNull();
	});

	it('returns what the palette encoded, trimmed and within the message limit', () => {
		fc.assert(
			fc.property(fc.string({ unit: 'grapheme', maxLength: 6000 }), (q) => {
				const expected = q.trim().slice(0, MAX_MESSAGE_LENGTH);
				expect(chatQuestion(chatUrl(q))).toBe(expected || null);
			})
		);
	});
});

describe('ChatInterface draft', () => {
	it('puts the question in the message box without sending it', async () => {
		const fetchMock = vi.fn().mockResolvedValue({ ok: false });
		vi.stubGlobal('fetch', fetchMock);

		render(ChatInterface, { props: { draft: { text: 'explain quantum physics' } } });

		const box = screen.getByRole('textbox') as HTMLTextAreaElement;
		await waitFor(() => expect(box.value).toBe('explain quantum physics'));
		await waitFor(() => expect(document.activeElement).toBe(box));
		expect(fetchMock).not.toHaveBeenCalledWith('/api/chat/stream', expect.anything());
	});
});
