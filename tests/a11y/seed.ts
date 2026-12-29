import type { Page } from '@playwright/test';

/**
 * Sample data for the pages that need a row to render (`[slug]`, `[id]`, `[token]`).
 * Idempotent: it looks a row up before it creates one, so a re-run on the same local
 * database adds nothing. It signs in as the dev-simulated owner, which only works on
 * localhost with the dev server (the same door tests/e2e/admin-timezone.test.ts uses).
 *
 * Returns the values for the `{placeholders}` in DYNAMIC_SAMPLES (tests/a11y/routes.ts).
 */
export type SeedValues = Record<string, string>;

const SLUGS = {
	product: 'a11y-sample',
	post: 'a11y-sample-post',
	page: 'a11y-sample',
	auction: 'a11y-sample-auction'
};

let seeded: Promise<SeedValues> | null = null;

export function ensureSeed(page: Page): Promise<SeedValues> {
	seeded ??= seed(page);
	return seeded;
}

async function seed(page: Page): Promise<SeedValues> {
	const api = page.request;
	await page.goto('/api/auth/dev-simulate?provider=github&role=superadmin');
	const headers = { origin: new URL(page.url()).origin, 'content-type': 'application/json' };
	const json = async <T>(res: { ok(): boolean; json(): Promise<unknown>; status(): number }) =>
		(res.ok() ? await res.json() : null) as T | null;

	// Product (physical, so checkout takes an address).
	const products = await json<{ products: { id: string; slug: string }[] }>(
		await api.get('/api/v1/products?all=1')
	);
	let product = products?.products.find((p) => p.slug === SLUGS.product);
	if (!product) {
		const made = await json<{ product: { id: string; slug: string } }>(
			await api.post('/api/v1/products', {
				headers,
				data: {
					name: 'Accessibility sample',
					slug: SLUGS.product,
					priceCents: 1999,
					currency: 'usd',
					description: 'A sample product for the accessibility audit.',
					active: true
				}
			})
		);
		product = made?.product;
	}

	// A published blog post.
	const posts = await json<{ items: { id: string; slug: string }[] }>(
		await api.get('/api/cms/blog')
	);
	let post = posts?.items.find((i) => i.slug === SLUGS.post);
	if (!post) {
		const made = await json<{ item: { id: string; slug: string } }>(
			await api.post('/api/cms/blog', {
				headers,
				data: {
					title: 'Accessibility sample post',
					slug: SLUGS.post,
					status: 'published',
					fields: {
						excerpt: 'A sample post.',
						body: '<p>Sample body with a <a href="/shop">link</a>.</p>'
					}
				}
			})
		);
		post = made?.item;
	}

	// A published builder page.
	await api.put(`/api/v1/pages/${SLUGS.page}`, {
		headers,
		data: {
			title: 'Accessibility sample',
			published: true,
			document: {
				version: 2,
				blocks: [
					{
						id: 'a11y-h1',
						type: 'heading',
						props: { text: 'Accessibility sample', level: 1, align: 'start' }
					}
				]
			}
		}
	});

	// A contact message.
	const contact = await json<{ values: { id: string; message: string }[] }>(
		await api.get('/api/contact-form-submissions')
	);
	let submission = contact?.values.find((v) => v.message.startsWith('Accessibility audit'));
	if (!submission) {
		const made = await json<{ submission: { id: string; message: string } }>(
			await api.post('/api/contact-form-submissions', {
				headers,
				data: {
					name: 'Audit',
					email: 'a11y@example.com',
					message: 'Accessibility audit sample message.'
				}
			})
		);
		submission = made?.submission;
	}

	// An order, paid for by nobody: the manual provider needs no payment keys.
	let orderId = '';
	if (product) {
		const orders = await json<{ orders: { id: string; email: string }[] }>(
			await api.get('/api/v1/orders')
		);
		orderId = orders?.orders.find((o) => o.email === 'a11y@example.com')?.id ?? '';
		if (!orderId) {
			const made = await json<{ order: { id: string } }>(
				await api.post('/api/v1/checkout', {
					headers,
					data: {
						lines: [{ productId: product.id, quantity: 1 }],
						email: 'a11y@example.com',
						shippingAddress: {
							name: 'Audit',
							line1: '1 Main Street',
							city: 'Lewiston',
							postalCode: '04240',
							country: 'US'
						}
					}
				})
			);
			orderId = made?.order.id ?? '';
		}
	}

	// A shared wishlist.
	const lists = await json<{ wishlists: { id: string; title: string; shareToken: string }[] }>(
		await api.get('/api/wishlists')
	);
	let list = lists?.wishlists.find((w) => w.title === 'Accessibility sample list');
	if (!list) {
		await api.post('/api/wishlists', {
			headers,
			data: { title: 'Accessibility sample list', visibility: 'link' }
		});
		const again = await json<{ wishlists: { id: string; title: string; shareToken: string }[] }>(
			await api.get('/api/wishlists')
		);
		list = again?.wishlists.find((w) => w.title === 'Accessibility sample list');
	}

	// An auction on the sample product (the admin form is a SvelteKit action).
	if (product) {
		const existing = await page.request.get(`/auctions/${SLUGS.auction}`);
		if (!existing.ok()) {
			const day = 24 * 3600 * 1000;
			const at = (ms: number) => new Date(Date.now() + ms).toISOString().slice(0, 16);
			await api.post('/admin/auctions?/create', {
				headers: { origin: headers.origin },
				form: {
					product_id: product.id,
					slug: SLUGS.auction,
					title: 'Accessibility sample auction',
					starting: '10.00',
					increment: '1.00',
					starts_at: at(-day),
					ends_at: at(30 * day)
				}
			});
		}
	}

	return {
		cmsItemId: post?.id ?? '',
		submissionId: submission?.id ?? '',
		orderId,
		wishlistId: list?.id ?? '',
		wishlistToken: list?.shareToken ?? ''
	};
}

/** Fill the `{placeholders}` of a sample URL from the seed. */
export function resolve(url: string, values: SeedValues): string {
	return url.replace(/\{(\w+)\}/g, (_, k: string) => {
		if (!values[k]) throw new Error(`seed did not produce ${k} for ${url}`);
		return values[k];
	});
}
