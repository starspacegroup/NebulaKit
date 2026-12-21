import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import fc from 'fast-check';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import DialogHost from './DialogHost.svelte';
import {
	activeDialog,
	alertDialog,
	confirmDialog,
	confirmTextMatches,
	promptDialog,
	resetDialogs,
	settleDialog
} from './dialogs';

afterEach(() => resetDialogs());

describe('dialog service', () => {
	it('resolves confirm true/false, prompt string/null, alert undefined', async () => {
		const a = confirmDialog('Sure?');
		settleDialog(true);
		expect(await a).toBe(true);
		const b = confirmDialog({ title: 'Sure?' });
		settleDialog(false);
		expect(await b).toBe(false);
		const c = promptDialog('Name?');
		settleDialog('Ada');
		expect(await c).toBe('Ada');
		const d = promptDialog('Name?');
		settleDialog(null);
		expect(await d).toBeNull();
		const e = alertDialog('Oops');
		settleDialog(undefined);
		expect(await e).toBeUndefined();
	});

	it('shows requests one at a time, in order', async () => {
		let shown: string[] = [];
		const stop = activeDialog.subscribe((d) => d && shown.push(d.title));
		const first = confirmDialog('one');
		const second = confirmDialog('two');
		expect(shown).toEqual(['one']);
		settleDialog(true);
		await first;
		expect(shown).toEqual(['one', 'two']);
		settleDialog(false);
		expect(await second).toBe(false);
		stop();
		shown = [];
	});

	it('ignores a settle with nothing open, and reset cancels everything', async () => {
		settleDialog(true);
		const a = confirmDialog('a');
		const b = promptDialog('b');
		const c = alertDialog('c');
		resetDialogs();
		expect(await a).toBe(false);
		expect(await b).toBeNull();
		expect(await c).toBeUndefined();
	});

	it('type-to-confirm matches exactly after trimming (property)', () => {
		fc.assert(
			fc.property(fc.string({ minLength: 1 }), fc.string(), (required, typed) => {
				expect(confirmTextMatches(required, typed)).toBe(typed.trim() === required);
			})
		);
		expect(confirmTextMatches(undefined, '')).toBe(true);
	});
});

describe('DialogHost', () => {
	it('confirms a danger dialog from the button', async () => {
		render(DialogHost);
		const result = confirmDialog({ title: 'Delete it?', tone: 'danger', confirmLabel: 'Delete' });
		const button = await screen.findByRole('button', { name: 'Delete' });
		expect(button.className).toContain('alert-dialog__button--danger');
		await fireEvent.click(button);
		expect(await result).toBe(true);
	});

	it('cancels with the Cancel button', async () => {
		render(DialogHost);
		const result = confirmDialog('Sure?');
		await fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
		expect(await result).toBe(false);
	});

	it('keeps Confirm off until the name is typed', async () => {
		render(DialogHost);
		const result = confirmDialog({
			title: 'Delete?',
			confirmLabel: 'Delete',
			confirmText: 'Aurora'
		});
		const button = (await screen.findByRole('button', { name: 'Delete' })) as HTMLButtonElement;
		expect(button.disabled).toBe(true);
		const input = screen.getByLabelText(/Type/) as HTMLInputElement;
		await fireEvent.input(input, { target: { value: 'Auror' } });
		expect(button.disabled).toBe(true);
		await fireEvent.input(input, { target: { value: 'Aurora' } });
		expect(button.disabled).toBe(false);
		await fireEvent.click(button);
		expect(await result).toBe(true);
	});

	it('prompts, submits on Enter, but not during IME composition', async () => {
		render(DialogHost);
		const result = promptDialog({ title: 'Rename', label: 'Name', defaultValue: 'old' });
		const input = (await screen.findByLabelText('Name')) as HTMLInputElement;
		expect(input.value).toBe('old');
		await fireEvent.input(input, { target: { value: 'にほん' } });
		await fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
		expect(await Promise.race([result, Promise.resolve('pending')])).toBe('pending');
		await fireEvent.keyDown(input, { key: 'Enter' });
		expect(await result).toBe('にほん');
	});

	it('refuses an invalid prompt value', async () => {
		render(DialogHost);
		const result = promptDialog({
			title: 'Rename',
			label: 'Name',
			defaultValue: 'x',
			validate: (v) => (v.length < 2 ? 'Too short' : '')
		});
		const input = (await screen.findByLabelText('Name')) as HTMLInputElement;
		expect(await screen.findByRole('alert')).toHaveTextContent('Too short');
		await fireEvent.keyDown(input, { key: 'Enter' });
		await fireEvent.input(input, { target: { value: 'xy' } });
		await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
		await fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
		expect(await result).toBe('xy');
	});

	it('cancels a prompt to null, and an alert has one OK button', async () => {
		render(DialogHost);
		const p = promptDialog('Name?');
		await fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
		expect(await p).toBeNull();
		const a = alertDialog({ title: 'Heads up' });
		await screen.findByRole('button', { name: 'OK' });
		expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'OK' }));
		expect(await a).toBeUndefined();
	});
});

describe('no native dialogs', () => {
	const ROOT = join(__dirname, '../../..');
	const CALL = /(?<![.\w$])(?:window\.|globalThis\.)?(alert|confirm|prompt)\s*\(/;

	function walk(dir: string, out: string[] = []): string[] {
		for (const name of readdirSync(dir)) {
			const full = join(dir, name);
			if (statSync(full).isDirectory()) walk(full, out);
			else if (/\.(svelte|ts)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(full);
		}
		return out;
	}

	it('src never calls the browser alert(), confirm() or prompt()', () => {
		const bad: string[] = [];
		for (const f of walk(join(ROOT, 'src'))) {
			const text = readFileSync(f, 'utf8');
			// A component's own function called confirm() is not the browser's.
			const own = /function\s+(alert|confirm|prompt)\b|const\s+(alert|confirm|prompt)\s*=/.exec(
				text
			);
			text.split('\n').forEach((line, i) => {
				const m = CALL.exec(line);
				if (!m || /function\s/.test(line) || /^\s*(\/\/|\*|<!--)/.test(line)) return;
				if (own && own.slice(1).includes(m[1])) return;
				bad.push(`${relative(ROOT, f)}:${i + 1} ${line.trim()}`);
			});
		}
		expect(bad).toEqual([]);
	});
});
