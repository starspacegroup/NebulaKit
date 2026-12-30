/**
 * Client-side image prep for uploads.
 *
 * - `stripMetadata` re-draws a photo on a canvas and re-encodes it, which drops EXIF (GPS
 *   position, camera, time). The browser applies the EXIF rotation first, so the picture still
 *   looks the same. PNG stays PNG, JPEG stays JPEG, WebP stays WebP (the server checks the
 *   declared type against the bytes). GIF is left alone: a canvas would flatten the animation.
 * - `makeThumbnail` gives a small JPEG preview.
 * - `inlineKind` is the allowlist of types shown inside the app; everything else downloads.
 * - `safeDownloadName` makes a file name safe to hand to a download link.
 *
 * Failure never blocks an upload: the original file comes back.
 */

export const MAX_STRIP_BYTES = 40 * 1024 * 1024;
export const THUMB_SIZE = 320;

const STRIPPABLE = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function canStrip(mime: string, size: number): boolean {
	return STRIPPABLE.has(mime) && size <= MAX_STRIP_BYTES;
}

/** Only these open inside the app. Everything else (SVG, HTML, PDF …) downloads. */
export function inlineKind(mime: string): 'image' | 'video' | 'audio' | null {
	const m = mime.toLowerCase();
	if (/^image\/(png|jpeg|gif|webp|avif)$/.test(m)) return 'image';
	if (/^video\/(mp4|webm|quicktime)$/.test(m)) return 'video';
	if (/^audio\/(webm|ogg|mpeg|mp4|wav|x-m4a)$/.test(m)) return 'audio';
	return null;
}

/** Scale `w` x `h` down so the longer side is at most `max`. Never scales up; never below 1. */
export function fitSize(w: number, h: number, max: number): { width: number; height: number } {
	const scale = Math.min(1, max / Math.max(w, h));
	return {
		width: Math.max(1, Math.round(w * scale)),
		height: Math.max(1, Math.round(h * scale))
	};
}

/** A name that is safe as a download: no path parts, no reserved characters, never empty. */
export function safeDownloadName(name: string, fallback = 'download'): string {
	const cleaned = name
		.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '_')
		.replace(/^[\s.]+/, '')
		.slice(0, 120)
		.trimEnd();
	return /[^_.\s]/.test(cleaned) ? cleaned : fallback;
}

export interface Encoder {
	/** Decode `file`, scale so the longer side is at most `max`, encode as `type`. */
	encode(file: Blob, max: number, type: string, quality: number): Promise<Blob>;
}

/** The real encoder: createImageBitmap and a canvas. Needs a browser. */
export const canvasEncoder: Encoder = {
	async encode(file, max, type, quality) {
		const bitmap = await createImageBitmap(file);
		try {
			const { width, height } = fitSize(bitmap.width, bitmap.height, max);
			const canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height;
			const ctx = canvas.getContext('2d');
			if (!ctx) throw new Error('no canvas');
			ctx.drawImage(bitmap, 0, 0, width, height);
			return await new Promise<Blob>((resolve, reject) =>
				canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), type, quality)
			);
		} finally {
			bitmap.close?.();
		}
	}
};

/** Re-encode to drop location and camera data. Returns the original on any trouble. */
export async function stripMetadata(file: File, encoder: Encoder = canvasEncoder): Promise<File> {
	if (!canStrip(file.type, file.size)) return file;
	try {
		const blob = await encoder.encode(file, Number.MAX_SAFE_INTEGER, file.type, 0.92);
		if (blob.type !== file.type) return file; // the browser could not make this type
		return new File([blob], file.name, { type: file.type, lastModified: file.lastModified });
	} catch {
		return file;
	}
}

/** A small JPEG preview of an image, or `undefined` when there is none. */
export async function makeThumbnail(
	file: File,
	encoder: Encoder = canvasEncoder
): Promise<Blob | undefined> {
	if (!inlineKind(file.type) || !file.type.startsWith('image/')) return undefined;
	try {
		return await encoder.encode(file, THUMB_SIZE, 'image/jpeg', 0.7);
	} catch {
		return undefined;
	}
}
