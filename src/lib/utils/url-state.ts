/**
 * The URL is the one source of truth for view state (filters, page, selection, open item), so
 * Back, Forward, reload and a pasted link all show the same view.
 *
 *   const schema = defineUrlState({
 *     q: { type: 'string' },
 *     status: { type: 'enum', values: ['paid', 'pending'] },
 *     page: { type: 'int', default: 1, min: 1 },
 *     open: { type: 'string' }
 *   });
 *   const view = useUrlState(schema, { getUrl: () => $page.url, goto });
 *   view.get().q;              // typed, always valid
 *   view.set({ status: 'paid', page: 1 });
 *
 * A value that is missing or invalid reads as its default, and a default is left out of the URL.
 * Typing (`string` fields) replaces the history entry so the search box does not bury Back; every
 * other change pushes one. Parameters the schema does not know are kept as they are.
 */

export type FieldSpec =
	| { type: 'string'; default?: string; maxLength?: number; history?: 'push' | 'replace' }
	| { type: 'int'; default?: number; min?: number; max?: number; history?: 'push' | 'replace' }
	| { type: 'enum'; values: readonly string[]; default?: string; history?: 'push' | 'replace' }
	| { type: 'bool'; history?: 'push' | 'replace' };

export type Schema = Record<string, FieldSpec>;

export type ValueOf<F extends FieldSpec> = F extends { type: 'int' }
	? number
	: F extends { type: 'bool' }
		? boolean
		: string;

export type UrlValues<S extends Schema> = { [K in keyof S]: ValueOf<S[K]> };

export function defineUrlState<S extends Schema>(schema: S): S {
	return schema;
}

function defaultOf(spec: FieldSpec): string | number | boolean {
	switch (spec.type) {
		case 'string':
			return spec.default ?? '';
		case 'int':
			return spec.default ?? spec.min ?? 0;
		case 'enum':
			return spec.default ?? '';
		case 'bool':
			return false;
	}
}

function parseField(spec: FieldSpec, raw: string | null): string | number | boolean {
	if (raw === null) return defaultOf(spec);
	switch (spec.type) {
		case 'string':
			return spec.maxLength !== undefined ? raw.slice(0, spec.maxLength) : raw;
		case 'int': {
			if (!/^-?\d{1,15}$/.test(raw)) return defaultOf(spec);
			const n = Number(raw);
			if (spec.min !== undefined && n < spec.min) return defaultOf(spec);
			if (spec.max !== undefined && n > spec.max) return defaultOf(spec);
			return n;
		}
		case 'enum':
			return spec.values.includes(raw) ? raw : defaultOf(spec);
		case 'bool':
			return raw === '1' || raw === 'true';
	}
}

/** Read every field from the URL's query string. Never throws; bad values become defaults. */
export function parseUrlState<S extends Schema>(
	schema: S,
	params: URLSearchParams | string
): UrlValues<S> {
	const p = typeof params === 'string' ? new URLSearchParams(params) : params;
	const out: Record<string, string | number | boolean> = {};
	for (const key of Object.keys(schema)) out[key] = parseField(schema[key], p.get(key));
	return out as UrlValues<S>;
}

/**
 * The query string (without `?`) for `values`, on top of `base`. Defaults are left out, schema keys
 * come first in schema order, and parameters the schema does not own are kept.
 */
export function serializeUrlState<S extends Schema>(
	schema: S,
	values: Partial<UrlValues<S>>,
	base: URLSearchParams | string = ''
): string {
	const baseParams = new URLSearchParams(typeof base === 'string' ? base : base.toString());
	const current = parseUrlState(schema, baseParams) as Record<string, unknown>;
	const merged = { ...current, ...values } as Record<string, string | number | boolean>;
	const out = new URLSearchParams();
	for (const key of Object.keys(schema)) {
		const spec = schema[key];
		// Round-trip through the parser so an invalid value can never reach the address bar.
		const raw = spec.type === 'bool' ? (merged[key] ? '1' : null) : String(merged[key]);
		const value = parseField(spec, raw);
		if (value === defaultOf(spec) || raw === null) continue;
		out.set(key, spec.type === 'bool' ? '1' : String(value));
	}
	for (const [k, v] of baseParams) if (!(k in schema)) out.append(k, v);
	return out.toString();
}

/** What a change should do to history: nothing, replace the entry, or push a new one. */
export function historyMode<S extends Schema>(
	schema: S,
	before: UrlValues<S>,
	patch: Partial<UrlValues<S>>
): 'none' | 'push' | 'replace' {
	let mode: 'none' | 'push' | 'replace' = 'none';
	for (const key of Object.keys(patch)) {
		const spec = schema[key];
		if (!spec || patch[key] === before[key]) continue;
		const kind = spec.history ?? (spec.type === 'string' ? 'replace' : 'push');
		if (kind === 'push') return 'push';
		mode = 'replace';
	}
	return mode;
}

export interface UrlStateDeps {
	getUrl: () => URL;
	goto: (
		url: string,
		opts: { replaceState: boolean; noScroll: boolean; keepFocus: boolean }
	) => Promise<unknown> | unknown;
}

export interface UrlState<S extends Schema> {
	get(): UrlValues<S>;
	/** Change some fields. Resolves when navigation is done. */
	set(patch: Partial<UrlValues<S>>): Promise<void>;
	/** The link for a view, for `href`. */
	href(patch: Partial<UrlValues<S>>): string;
}

export function useUrlState<S extends Schema>(schema: S, deps: UrlStateDeps): UrlState<S> {
	const hrefFor = (patch: Partial<UrlValues<S>>) => {
		const url = deps.getUrl();
		const qs = serializeUrlState(schema, patch, url.searchParams);
		return `${url.pathname}${qs ? `?${qs}` : ''}${url.hash}`;
	};
	return {
		get: () => parseUrlState(schema, deps.getUrl().searchParams),
		href: hrefFor,
		async set(patch) {
			const mode = historyMode(schema, parseUrlState(schema, deps.getUrl().searchParams), patch);
			if (mode === 'none') return;
			await deps.goto(hrefFor(patch), {
				replaceState: mode === 'replace',
				noScroll: true,
				keepFocus: true
			});
		}
	};
}
