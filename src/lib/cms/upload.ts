/**
 * Media upload validation and key helpers (pure, unit-testable).
 * Images only — SVG is deliberately excluded (stored-XSS vector when
 * served inline).
 */

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_IMAGE_TYPES: Record<string, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/gif': 'gif',
	'image/webp': 'webp'
};

/**
 * What these bytes really are. The declared `File.type` is a string the sender typed; only the
 * leading bytes (the format's magic number) decide. Returns the MIME type of an accepted image
 * format, or null for anything else. Pure.
 */
export function sniffImageType(bytes: Uint8Array): string | null {
	const starts = (sig: number[], at = 0) =>
		bytes.length >= at + sig.length && sig.every((b, i) => bytes[at + i] === b);
	if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
	if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
	if (starts([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || starts([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))
		return 'image/gif'; // GIF87a / GIF89a
	if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
	return null;
}

/**
 * Types the media route may show inline: the uploadable images plus audio and video, which the
 * route streams with byte ranges. Nothing here can run script when opened (no SVG, HTML, XML).
 */
const INLINE_MEDIA_TYPES = new Set([
	...Object.keys(ALLOWED_IMAGE_TYPES),
	'image/avif',
	'video/mp4',
	'video/webm',
	'video/quicktime',
	'audio/mpeg',
	'audio/mp4',
	'audio/ogg',
	'audio/wav',
	'audio/webm'
]);

/**
 * Headers that decide how the browser treats a stored object. Only the inline-safe image, audio and
 * video types are shown inline. Anything else (an object stored before magic-byte checks, or with odd metadata) is
 * served as an opaque download so it can never run as a page or a script.
 */
export function mediaTypeHeaders(contentType: string | undefined): Record<string, string> {
	const type = (contentType ?? '').toLowerCase();
	if (INLINE_MEDIA_TYPES.has(type)) return { 'Content-Type': type };
	return {
		'Content-Type': 'application/octet-stream',
		'Content-Disposition': 'attachment'
	};
}

export type UploadValidation = { ok: true; ext: string } | { ok: false; error: string };

export function validateUpload(input: { type: string; size: number }): UploadValidation {
	const ext = ALLOWED_IMAGE_TYPES[input.type];
	if (!ext) {
		return {
			ok: false,
			error: `Unsupported file type "${input.type}" — allowed: png, jpeg, gif, webp`
		};
	}
	if (!Number.isFinite(input.size) || input.size <= 0) {
		return { ok: false, error: 'Empty upload' };
	}
	if (input.size > MAX_UPLOAD_BYTES) {
		return {
			ok: false,
			error: `File too large (${Math.round(input.size / 1024 / 1024)} MB) — max 10 MB`
		};
	}
	return { ok: true, ext };
}

/** R2 object key for an upload */
export function buildMediaKey(ext: string, uuid: string): string {
	return `uploads/${uuid}.${ext}`;
}

/** Public URL for an R2 media key */
export function mediaUrlForKey(key: string): string {
	return `/media/${key}`;
}

/** Guard for the media-serving route: only uploads/, no traversal */
export function isValidMediaKey(key: string): boolean {
	return (
		key.startsWith('uploads/') &&
		!key.includes('..') &&
		!key.includes('//') &&
		/^[a-zA-Z0-9/_.-]+$/.test(key)
	);
}
