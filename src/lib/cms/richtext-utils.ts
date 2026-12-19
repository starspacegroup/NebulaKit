/**
 * Rich text editor helpers (pure, unit-testable).
 */

/** Extract image Files from a DataTransfer-like object (drop or paste) */
export function extractImageFiles(
	dataTransfer: { files?: ArrayLike<File> } | null | undefined
): File[] {
	const files = dataTransfer?.files;
	if (!files || files.length === 0) {
		return [];
	}
	const images: File[] = [];
	for (let i = 0; i < files.length; i++) {
		const file = files[i];
		if (file && file.type.startsWith('image/')) {
			images.push(file);
		}
	}
	return images;
}

/** Upload one image to the admin upload endpoint; returns its public URL */
export async function uploadImage(
	file: File,
	fetchFn: typeof fetch = fetch
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
	const formData = new FormData();
	formData.append('file', file);

	try {
		const res = await fetchFn('/api/admin/upload', { method: 'POST', body: formData });
		const body = await res.json().catch(() => ({}));
		if (!res.ok) {
			return { ok: false, error: body.message || 'Upload failed' };
		}
		return { ok: true, url: body.url };
	} catch {
		return { ok: false, error: 'Upload failed' };
	}
}

/** The word an editor types to say an image is only decoration and needs no description. */
export const DECORATIVE_ALT = 'decorative';

/**
 * Alt text for a picture put into rich text (WCAG 1.1.1). An empty answer is refused with a
 * message; the word "decorative" means an empty `alt`, which tells a screen reader to skip the
 * image. Anything else is the description, trimmed.
 */
export function altTextProblem(input: string): string {
	return input.trim() ? '' : 'Describe the image, or type "decorative" if it adds nothing.';
}

export function altTextValue(input: string): string {
	const text = input.trim();
	return text.toLowerCase() === DECORATIVE_ALT ? '' : text;
}
