/**
 * Admin media upload API.
 * POST /api/admin/upload (multipart/form-data, field "file") → 201
 *   { url, key, size, contentType }
 * Stores images in the R2 BUCKET binding; served back via /media/[...key].
 *
 * The type is decided by the file's leading bytes, never by the declared MIME type: bytes that are
 * not png/jpeg/gif/webp are refused, and so is a file whose declared type disagrees with its bytes.
 * Metadata inside the image (EXIF, GPS, camera data) is stored as uploaded: the Worker does not
 * re-encode images, so strip it before upload if it must not be public.
 */
import { requireAdmin } from '$lib/server/auth-guards';
import {
	ALLOWED_IMAGE_TYPES,
	buildMediaKey,
	mediaUrlForKey,
	sniffImageType,
	validateUpload
} from '$lib/cms/upload';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, platform, request }) => {
	requireAdmin(locals);

	const bucket = platform?.env?.BUCKET;
	if (!bucket) {
		throw error(500, 'Storage not available');
	}

	const formData = await request.formData().catch(() => null);
	const file = formData?.get('file');
	if (!file || typeof file === 'string') {
		throw error(400, 'No file provided (multipart field "file")');
	}

	// Size and emptiness first, from the declared length, so a huge body is never read.
	const sizeCheck = validateUpload({ type: 'image/png', size: file.size });
	if (!sizeCheck.ok) throw error(400, sizeCheck.error);

	const bytes = new Uint8Array(await file.arrayBuffer());
	const sniffed = sniffImageType(bytes);
	if (!sniffed) {
		throw error(400, 'Unsupported file: the contents are not a png, jpeg, gif or webp image');
	}
	if (file.type !== sniffed) {
		throw error(400, `The file says "${file.type}" but its contents are ${sniffed}`);
	}

	const key = buildMediaKey(ALLOWED_IMAGE_TYPES[sniffed], crypto.randomUUID());
	await bucket.put(key, bytes, { httpMetadata: { contentType: sniffed } });

	return json(
		{ url: mediaUrlForKey(key), key, size: bytes.byteLength, contentType: sniffed },
		{ status: 201 }
	);
};
