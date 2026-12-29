import { fireEvent, render, screen } from '@testing-library/svelte';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import Harness from '../../../tests/fixtures/UiKitFormHarness.svelte';
import { isImeComposing } from './ime';

describe('isImeComposing', () => {
	it('is true while composing or for the Safari 229 keydown', () => {
		expect(isImeComposing({ isComposing: true })).toBe(true);
		expect(isImeComposing({ isComposing: false, keyCode: 229 })).toBe(true);
		expect(isImeComposing({ keyCode: 229 })).toBe(true);
	});
	it('is false for a normal Enter', () => {
		expect(isImeComposing({ isComposing: false, keyCode: 13 })).toBe(false);
		expect(isImeComposing({})).toBe(false);
	});
});

function mount(which: 'tags' | 'combobox', extra: Record<string, unknown> = {}) {
	render(Harness, { props: { which, onEvent: vi.fn(), ...extra } });
	return () => JSON.parse(screen.getByTestId('state').textContent ?? '{}');
}

describe('Enter during IME composition', () => {
	it('TagInput does not add a tag, then adds it on a real Enter', async () => {
		const state = mount('tags');
		const field = screen.getByLabelText('Topics') as HTMLInputElement;
		await fireEvent.input(field, { target: { value: 'にほん' } });
		await fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
		await fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 });
		expect(state().tags).toEqual([]);
		await fireEvent.keyDown(field, { key: 'Enter' });
		expect(state().tags).toEqual(['にほん']);
	});

	it('Combobox does not pick the highlighted option', async () => {
		const state = mount('combobox');
		const input = screen.getByRole('combobox', { name: 'City' }) as HTMLInputElement;
		await fireEvent.input(input, { target: { value: 'b' } });
		await fireEvent.keyDown(input, { key: 'ArrowDown' });
		await fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
		expect(state().value).not.toBe('ber');
		await fireEvent.keyDown(input, { key: 'Enter' });
		expect(state().value).toBe('ber');
	});
});

/**
 * Every component that acts on Enter must guard IME composition. A handler that reads
 * `key === 'Enter'` in a file with no `isImeComposing` is a bug waiting for a Japanese user.
 */
const ROOT = join(__dirname, '../../..');
/** file -> why Enter there is not text entry. */
const NOT_TEXT_ENTRY: Record<string, string> = {
	'src/lib/ui/Pagination.svelte': 'Enter on a link/button, no text field',
	'src/lib/ui/Resizable.svelte': 'Enter on a separator handle, no text field',
	'src/lib/ui/Calendar.svelte': 'Enter on a date grid cell, no text field',
	'src/lib/actions/draggable.ts': 'Enter grabs a draggable handle, no text field',
	'src/lib/ui/layout-logic.ts': 'pure key table for tabs/menus, callers are buttons',
	'src/lib/modules/data/tree-logic.ts': 'pure key table for a tree, callers are tree items'
};

function walk(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) walk(full, out);
		else if (/\.(svelte|ts)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(full);
	}
	return out;
}

describe('IME guard coverage', () => {
	it('every Enter handler guards composition or says why not', () => {
		const bad: string[] = [];
		for (const f of walk(join(ROOT, 'src'))) {
			const rel = relative(ROOT, f);
			const text = readFileSync(f, 'utf8');
			if (!/key\s*===\s*'Enter'|case 'Enter'|'Enter'\s*\|\|/.test(text)) continue;
			if (rel in NOT_TEXT_ENTRY || rel === 'src/lib/ui/ime.ts') continue;
			if (!text.includes('isImeComposing')) bad.push(rel);
		}
		expect(bad).toEqual([]);
	});
});
