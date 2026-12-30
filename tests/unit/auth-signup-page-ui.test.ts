import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SignupPage from '../../src/routes/auth/signup/+page.svelte';

const layoutData = {
	user: null,
	hasAIProviders: false,
	cmsPaletteItems: [],
	gaMeasurementId: null,
	simulatedProviders: { github: false, discord: false },
	devAuthSimulationEnabled: false
};

describe('Auth Signup Page UI', () => {
	beforeEach(() => {
		vi.restoreAllMocks();
	});

	it('shows only configured OAuth providers', () => {
		render(SignupPage, {
			props: {
				data: {
					...layoutData,
					configuredProviders: {
						github: true,
						discord: false
					}
				}
			}
		});

		expect(screen.getByRole('button', { name: /continue with github/i })).toBeInTheDocument();
		expect(
			screen.queryByRole('button', { name: /continue with discord/i })
		).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /continue with google/i })).not.toBeInTheDocument();
	});

	it('shows a fallback message when no OAuth providers are configured', () => {
		render(SignupPage, {
			props: {
				data: {
					...layoutData,
					configuredProviders: {
						github: false,
						discord: false
					}
				}
			}
		});

		expect(
			screen.getByText(/no oauth providers configured\. please contact the administrator\./i)
		).toBeInTheDocument();
	});

	it.each(['github', 'discord', 'google'])(
		'redirects to the %s auth flow when that signup button is selected',
		async (provider) => {
			const assignSpy = vi.spyOn(window.location, 'assign').mockImplementation(() => undefined);

			render(SignupPage, {
				props: {
					data: {
						...layoutData,
						configuredProviders: { github: true, discord: true, google: true }
					}
				}
			});

			await fireEvent.click(
				screen.getByRole('button', { name: new RegExp(`continue with ${provider}`, 'i') })
			);

			expect(assignSpy).toHaveBeenCalledWith(`/api/auth/${provider}`);
		}
	);

	it('shows PRETEND badge when provider is simulated in development', () => {
		render(SignupPage, {
			props: {
				data: {
					...layoutData,
					configuredProviders: {
						github: false,
						discord: false
					},
					devAuthSimulationEnabled: true,
					simulatedProviders: {
						github: true,
						discord: false
					}
				}
			}
		});

		expect(screen.getByRole('button', { name: /continue with github/i })).toBeInTheDocument();
		expect(screen.getByText('PRETEND')).toBeInTheDocument();
	});
});
