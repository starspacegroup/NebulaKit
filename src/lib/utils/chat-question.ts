// The command palette's "Ask AI" opens /chat?q=<question>. The chat page puts
// the question in the message box and leaves sending to the person: any outside
// link can carry a `q`, and a send costs the site's owner money.

export const MAX_MESSAGE_LENGTH = 4000;

export function chatQuestion(url: URL): string | null {
	const question = url.searchParams.get('q')?.trim();
	return question ? question.slice(0, MAX_MESSAGE_LENGTH) : null;
}
