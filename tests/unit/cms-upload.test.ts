/**
 * Tests for the media upload validation helpers, the admin upload API,
 * and the public media serving route (R2 mocked).
 */
import fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
	ALLOWED_IMAGE_TYPES,
	buildMediaKey,
	isValidMediaKey,
	MAX_UPLOAD_BYTES,
	mediaUrlForKey,
	mediaTypeHeaders,
	sniffImageType,
	validateUpload
} from '../../src/lib/cms/upload';
import { extractImageFiles, uploadImage } from '../../src/lib/cms/richtext-utils';
import { POST as uploadPOST } from '../../src/routes/api/admin/upload/+server';
import { GET as mediaGET } from '../../src/routes/media/[...key]/+server';

describe('sniffImageType', () => {
	it.each([
		['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
		['image/jpeg', [0xff, 0xd8, 0xff]],
		['image/gif', [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]],
		['image/gif', [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]],
		['image/webp', [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]]
	])('recognises %s', (type, bytes) => {
		expect(sniffImageType(new Uint8Array(bytes))).toBe(type);
	});

	it('returns null for anything else, including short and RIFF-but-not-WebP input', () => {
		const enc = (t: string) => new TextEncoder().encode(t);
		expect(sniffImageType(new Uint8Array())).toBeNull();
		expect(sniffImageType(new Uint8Array([0x89, 0x50]))).toBeNull();
		expect(sniffImageType(enc('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
		expect(sniffImageType(enc('%PDF-1.7'))).toBeNull();
		expect(sniffImageType(enc('RIFF....WAVEfmt '))).toBeNull();
		expect(sniffImageType(enc('GIF90a'))).toBeNull();
	});

	it('property: the answer depends only on the leading bytes', () => {
		fc.assert(
			fc.property(fc.uint8Array({ maxLength: 40 }), fc.uint8Array({ maxLength: 40 }), (a, b) => {
				const joined = new Uint8Array([...a, ...b]);
				const kind = sniffImageType(a);
				if (kind !== null && a.length >= 12) expect(sniffImageType(joined)).toBe(kind);
				if (kind === null) expect(sniffImageType(a)).toBeNull();
			})
		);
	});
});

describe('mediaTypeHeaders', () => {
	it('shows images, audio and video inline', () => {
		for (const t of ['image/png', 'IMAGE/JPEG', 'video/mp4', 'audio/mpeg']) {
			expect(mediaTypeHeaders(t)).toEqual({ 'Content-Type': t.toLowerCase() });
		}
	});
	it.each([
		undefined,
		'',
		'text/html',
		'image/svg+xml',
		'application/xml',
		'application/pdf',
		'text/javascript'
	])('serves %s as a download-only opaque type', (t) => {
		expect(mediaTypeHeaders(t)).toEqual({
			'Content-Type': 'application/octet-stream',
			'Content-Disposition': 'attachment'
		});
	});
});

describe('upload validation', () => {
	it('accepts allowed image types under the size cap', () => {
		for (const [type, ext] of Object.entries(ALLOWED_IMAGE_TYPES)) {
			expect(validateUpload({ type, size: 1000 })).toEqual({ ok: true, ext });
		}
	});

	it('rejects disallowed types (including svg)', () => {
		expect(validateUpload({ type: 'image/svg+xml', size: 100 }).ok).toBe(false);
		expect(validateUpload({ type: 'application/pdf', size: 100 }).ok).toBe(false);
		expect(validateUpload({ type: '', size: 100 }).ok).toBe(false);
	});

	it('rejects oversized and empty uploads', () => {
		expect(validateUpload({ type: 'image/png', size: MAX_UPLOAD_BYTES + 1 }).ok).toBe(false);
		expect(validateUpload({ type: 'image/png', size: 0 }).ok).toBe(false);
		expect(validateUpload({ type: 'image/png', size: NaN }).ok).toBe(false);
	});

	it('builds keys and urls', () => {
		expect(buildMediaKey('png', 'abc')).toBe('uploads/abc.png');
		expect(mediaUrlForKey('uploads/abc.png')).toBe('/media/uploads/abc.png');
	});

	it('guards media keys', () => {
		expect(isValidMediaKey('uploads/abc.png')).toBe(true);
		expect(isValidMediaKey('uploads/../secret')).toBe(false);
		expect(isValidMediaKey('other/abc.png')).toBe(false);
		expect(isValidMediaKey('uploads//x')).toBe(false);
		expect(isValidMediaKey('uploads/a b.png')).toBe(false);
	});
});

describe('extractImageFiles', () => {
	function fakeFile(type: string): File {
		return { type, name: 'f' } as unknown as File;
	}

	it('keeps only image files', () => {
		const files = [fakeFile('image/png'), fakeFile('text/plain'), fakeFile('image/webp')];
		expect(extractImageFiles({ files: files as unknown as ArrayLike<File> })).toHaveLength(2);
	});

	it('handles missing input', () => {
		expect(extractImageFiles(null)).toEqual([]);
		expect(extractImageFiles({ files: [] as unknown as ArrayLike<File> })).toEqual([]);
	});
});

describe('uploadImage', () => {
	it('returns the url on success', async () => {
		const fetchFn = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ url: '/media/uploads/x.png' })
		});
		const result = await uploadImage(new File(['x'], 'x.png', { type: 'image/png' }), fetchFn);
		expect(result).toEqual({ ok: true, url: '/media/uploads/x.png' });
	});

	it('returns the API error message on failure', async () => {
		const fetchFn = vi.fn().mockResolvedValue({
			ok: false,
			json: async () => ({ message: 'File too large' })
		});
		const result = await uploadImage(new File(['x'], 'x.png', { type: 'image/png' }), fetchFn);
		expect(result).toEqual({ ok: false, error: 'File too large' });
	});

	it('degrades network errors', async () => {
		const fetchFn = vi.fn().mockRejectedValue(new Error('offline'));
		const result = await uploadImage(new File(['x'], 'x.png', { type: 'image/png' }), fetchFn);
		expect(result).toEqual({ ok: false, error: 'Upload failed' });
	});
});

// ── API routes ────────────────────────────────────────────────────────────

const adminUser = { id: 'u1', isOwner: true, isAdmin: true };
const plainUser = { id: 'u2', isOwner: false, isAdmin: false };

function makeBucket() {
	return {
		put: vi.fn().mockResolvedValue({}),
		get: vi.fn()
	};
}

function makeUploadEvent(options: { user?: unknown; bucket?: unknown; file?: File | null }) {
	const formData = new FormData();
	if (options.file) {
		formData.append('file', options.file);
	}
	return {
		locals: { user: options.user },
		platform: options.bucket === undefined ? undefined : { env: { BUCKET: options.bucket } },
		request: { formData: async () => formData }
	} as never;
}

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe('POST /api/admin/upload', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('401 without a user, 403 for non-admins, 500 without a bucket', async () => {
		await expect(
			uploadPOST(makeUploadEvent({ user: undefined, bucket: makeBucket() }))
		).rejects.toMatchObject({ status: 401 });
		await expect(
			uploadPOST(makeUploadEvent({ user: plainUser, bucket: makeBucket() }))
		).rejects.toMatchObject({ status: 403 });
		await expect(uploadPOST(makeUploadEvent({ user: adminUser }))).rejects.toMatchObject({
			status: 500
		});
	});

	it('400 without a file or with a bad type', async () => {
		await expect(
			uploadPOST(makeUploadEvent({ user: adminUser, bucket: makeBucket(), file: null }))
		).rejects.toMatchObject({ status: 400 });

		await expect(
			uploadPOST(
				makeUploadEvent({
					user: adminUser,
					bucket: makeBucket(),
					file: new File(['x'], 'x.svg', { type: 'image/svg+xml' })
				})
			)
		).rejects.toMatchObject({ status: 400 });
	});

	it('stores the file in R2 and returns its public URL', async () => {
		// Pin the UUID so this test is hermetic regardless of any global
		// crypto.randomUUID stubs left behind by other suites.
		const uuid = '0123abcd-1234-5678-9abc-def012345678';
		vi.spyOn(crypto, 'randomUUID').mockReturnValue(uuid);

		const bucket = makeBucket();
		const response = await uploadPOST(
			makeUploadEvent({
				user: adminUser,
				bucket,
				file: new File([PNG_BYTES], 'photo.png', { type: 'image/png' })
			})
		);

		expect(response.status).toBe(201);
		const body = await response.json();
		expect(body.url).toBe(`/media/uploads/${uuid}.png`);
		expect(body.contentType).toBe('image/png');
		expect(bucket.put).toHaveBeenCalledWith(
			body.key,
			expect.anything(),
			expect.objectContaining({ httpMetadata: { contentType: 'image/png' } })
		);
	});
});

describe('GET /media/[...key]', () => {
	function makeMediaEvent(options: { bucket?: unknown; key: string; ifNoneMatch?: string }) {
		return {
			platform: options.bucket === undefined ? undefined : { env: { BUCKET: options.bucket } },
			params: { key: options.key },
			request: {
				headers: {
					get: (name: string) => (name === 'If-None-Match' ? (options.ifNoneMatch ?? null) : null)
				}
			}
		} as never;
	}

	it('500 without a bucket, 404 for bad keys and missing objects', async () => {
		await expect(mediaGET(makeMediaEvent({ key: 'uploads/x.png' }))).rejects.toMatchObject({
			status: 500
		});

		const bucket = makeBucket();
		await expect(mediaGET(makeMediaEvent({ bucket, key: 'uploads/../etc' }))).rejects.toMatchObject(
			{ status: 404 }
		);

		bucket.get.mockResolvedValue(null);
		await expect(
			mediaGET(makeMediaEvent({ bucket, key: 'uploads/missing.png' }))
		).rejects.toMatchObject({ status: 404 });
	});

	it('streams the object with immutable cache headers', async () => {
		const bucket = makeBucket();
		bucket.get.mockResolvedValue({
			body: 'stream',
			httpEtag: '"abc"',
			httpMetadata: { contentType: 'image/png' }
		});

		const response = await mediaGET(makeMediaEvent({ bucket, key: 'uploads/x.png' }));

		expect(response.headers.get('Content-Type')).toBe('image/png');
		expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
		expect(response.headers.get('ETag')).toBe('"abc"');
	});

	it('returns 304 on a matching If-None-Match', async () => {
		const bucket = makeBucket();
		bucket.get.mockResolvedValue({
			body: 'stream',
			httpEtag: '"abc"',
			httpMetadata: { contentType: 'image/png' }
		});

		const response = await mediaGET(
			makeMediaEvent({ bucket, key: 'uploads/x.png', ifNoneMatch: '"abc"' })
		);

		expect(response.status).toBe(304);
	});
});
