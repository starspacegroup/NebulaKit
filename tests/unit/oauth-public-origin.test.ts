import { describe, expect, it, vi } from 'vitest';

vi.mock('@sveltejs/kit', async () => {
	const actual = await vi.importActual('@sveltejs/kit');
	return {
		...actual,
		redirect: vi.fn((status: number, location: string) => {
			throw Object.assign(new Error(location), { status, location });
		})
	};
});

import { GET as githubStart } from '../../src/routes/api/auth/github/+server';
import { GET as discordStart } from '../../src/routes/api/auth/discord/+server';

function db() {
	return {
		prepare: vi.fn(() => ({ bind: vi.fn(() => ({ run: vi.fn().mockResolvedValue({}) })) }))
	};
}

async function redirectUri(
	start: (e: never) => unknown,
	provider: 'github' | 'discord',
	proto?: string
) {
	const event = {
		url: new URL(`http://tunnel.example.test/api/auth/${provider}`),
		request: new Request(`http://tunnel.example.test/api/auth/${provider}`, {
			headers: proto ? { 'x-forwarded-proto': proto } : {}
		}),
		cookies: { set: vi.fn(), get: vi.fn() },
		locals: {},
		platform: {
			env: {
				SESSION_SECRET: 's'.repeat(32),
				GITHUB_CLIENT_ID: 'gid',
				DISCORD_CLIENT_ID: 'did',
				DB: db()
			}
		}
	};
	try {
		await start(event as never);
	} catch (e) {
		const location = (e as { location: string }).location;
		return new URL(location).searchParams.get('redirect_uri');
	}
	throw new Error('no redirect');
}

describe('OAuth start builds redirect_uri from the public origin', () => {
	for (const [provider, start] of [
		['github', githubStart],
		['discord', discordStart]
	] as const) {
		it(`${provider}: https behind a proxy`, async () => {
			expect(await redirectUri(start, provider, 'https')).toBe(
				`https://tunnel.example.test/api/auth/${provider}/callback`
			);
		});
		it(`${provider}: plain http stays http`, async () => {
			expect(await redirectUri(start, provider)).toBe(
				`http://tunnel.example.test/api/auth/${provider}/callback`
			);
		});
	}
});
