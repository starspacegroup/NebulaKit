import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import {
	MAX_STRIP_BYTES,
	canStrip,
	canvasEncoder,
	fitSize,
	inlineKind,
	makeThumbnail,
	safeDownloadName,
	stripMetadata,
	type Encoder
} from './image-prep';

const file = (type: string, name = 'a.jpg', bytes = 'abc') => new File([bytes], name, { type });
const encoderOf = (type: string, out = 'clean'): Encoder => ({
	encode: vi.fn(async () => new Blob([out], { type }))
});

describe('inlineKind', () => {
	it('allows only the listed types', () => {
		expect(inlineKind('image/png')).toBe('image');
		expect(inlineKind('IMAGE/JPEG')).toBe('image');
		expect(inlineKind('video/mp4')).toBe('video');
		expect(inlineKind('audio/ogg')).toBe('audio');
		for (const m of ['image/svg+xml', 'text/html', 'application/pdf', 'image/png; x=1', ''])
			expect(inlineKind(m)).toBeNull();
	});
});

describe('fitSize', () => {
	it('scales the long side down, never up', () => {
		expect(fitSize(1000, 500, 100)).toEqual({ width: 100, height: 50 });
		expect(fitSize(50, 20, 100)).toEqual({ width: 50, height: 20 });
		expect(fitSize(10000, 1, 100)).toEqual({ width: 100, height: 1 });
	});
	it('property: within the limit, at least 1, and the shape is kept', () => {
		fc.assert(
			fc.property(
				fc.integer({ min: 1, max: 20000 }),
				fc.integer({ min: 1, max: 20000 }),
				fc.integer({ min: 1, max: 5000 }),
				(w, h, max) => {
					const r = fitSize(w, h, max);
					expect(Math.max(r.width, r.height)).toBeLessThanOrEqual(Math.max(max, 1));
					expect(r.width).toBeGreaterThanOrEqual(1);
					expect(r.height).toBeGreaterThanOrEqual(1);
					if (w >= h) expect(r.width).toBeGreaterThanOrEqual(r.height);
				}
			)
		);
	});
});

describe('safeDownloadName', () => {
	it('removes path and reserved characters and leading dots', () => {
		expect(safeDownloadName('../../etc/passwd')).toBe('_.._etc_passwd');
		expect(safeDownloadName('a:b*c?.png')).toBe('a_b_c_.png');
		expect(safeDownloadName('.htaccess')).toBe('htaccess');
		expect(safeDownloadName('   ')).toBe('download');
		expect(safeDownloadName('///', 'x')).toBe('x');
		expect(safeDownloadName('a'.repeat(300)).length).toBe(120);
		expect(safeDownloadName(' .#')).toBe('#');
		expect(safeDownloadName(' . .env')).toBe('env');
	});
	it('property: no separators, control characters, or leading dot; never empty', () => {
		fc.assert(
			fc.property(fc.string(), (name) => {
				const out = safeDownloadName(name);
				expect(out).not.toMatch(/[\\/:*?"<>|\u0000-\u001f]/);
				expect(out.startsWith('.')).toBe(false);
				expect(out.length).toBeGreaterThan(0);
				expect(out.length).toBeLessThanOrEqual(120);
			})
		);
	});
});

describe('stripMetadata', () => {
	it('re-encodes jpeg, png and webp, keeping name and type', async () => {
		for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
			const enc = encoderOf(type);
			const out = await stripMetadata(file(type, 'p.x'), enc);
			expect(await out.text()).toBe('clean');
			expect(out.type).toBe(type);
			expect(out.name).toBe('p.x');
		}
	});
	it('leaves gif, svg, other types and huge files alone', async () => {
		const enc = encoderOf('image/png');
		for (const type of ['image/gif', 'image/svg+xml', 'application/pdf']) {
			const f = file(type);
			expect(await stripMetadata(f, enc)).toBe(f);
		}
		const big = file('image/jpeg');
		Object.defineProperty(big, 'size', { value: MAX_STRIP_BYTES + 1 });
		expect(await stripMetadata(big, enc)).toBe(big);
		expect(enc.encode).not.toHaveBeenCalled();
		expect(canStrip('image/png', 10)).toBe(true);
	});
	it('returns the original when encoding fails or gives another type', async () => {
		const f = file('image/png');
		const failing: Encoder = { encode: async () => Promise.reject(new Error('x')) };
		expect(await stripMetadata(f, failing)).toBe(f);
		expect(await stripMetadata(f, encoderOf('image/jpeg'))).toBe(f);
	});
});

describe('makeThumbnail', () => {
	it('makes a jpeg for images only', async () => {
		const enc = encoderOf('image/jpeg', 'thumb');
		const t = await makeThumbnail(file('image/png'), enc);
		expect(await t!.text()).toBe('thumb');
		expect(enc.encode).toHaveBeenCalledWith(expect.anything(), 320, 'image/jpeg', 0.7);
		expect(await makeThumbnail(file('video/mp4'), enc)).toBeUndefined();
		expect(await makeThumbnail(file('image/svg+xml'), enc)).toBeUndefined();
		expect(
			await makeThumbnail(file('image/png'), { encode: async () => Promise.reject(new Error('x')) })
		).toBeUndefined();
	});
});

describe('canvasEncoder', () => {
	it('draws the bitmap scaled and encodes the canvas', async () => {
		const close = vi.fn();
		vi.stubGlobal('createImageBitmap', async () => ({ width: 1000, height: 500, close }));
		const drawImage = vi.fn();
		const canvas = {
			width: 0,
			height: 0,
			getContext: () => ({ drawImage }),
			toBlob: (cb: (b: Blob | null) => void, type: string) => cb(new Blob(['x'], { type }))
		};
		vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLElement);
		const blob = await canvasEncoder.encode(new Blob(['a']), 100, 'image/jpeg', 0.5);
		expect(blob.type).toBe('image/jpeg');
		expect(canvas.width).toBe(100);
		expect(canvas.height).toBe(50);
		expect(drawImage).toHaveBeenCalled();
		expect(close).toHaveBeenCalled();

		canvas.getContext = () => null as never;
		await expect(canvasEncoder.encode(new Blob(['a']), 100, 'image/jpeg', 0.5)).rejects.toThrow(
			'no canvas'
		);
		canvas.getContext = () => ({ drawImage }) as never;
		canvas.toBlob = (cb) => cb(null);
		await expect(canvasEncoder.encode(new Blob(['a']), 100, 'image/jpeg', 0.5)).rejects.toThrow(
			'encode failed'
		);
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});
});
