/**
 * Toasts — brief, non-blocking messages.
 *
 * A store, so anything can raise one (`toast.success('Saved')`) and one
 * `<Toaster />` in the layout shows them all. Each closes itself after
 * `duration` ms; 0 keeps it until it is dismissed. With no duration, the tone decides: a failure
 * stays longer than a confirmation, and a toast with an action (Undo) stays long enough to use it.
 *
 *   toast.success('Deleted', { action: { label: 'Undo', onClick: restore } });
 */
import { writable } from 'svelte/store';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface Toast {
	id: number;
	message: string;
	tone: ToastTone;
	duration: number;
	action?: ToastAction;
}

export interface ToastAction {
	label: string;
	/** Runs when pressed; the toast then closes. */
	onClick: () => void;
}

export interface ToastOptions {
	/** Milliseconds; 0 keeps it until dismissed. Defaults by tone. */
	duration?: number;
	action?: ToastAction;
}

/** How long each tone stays when the caller does not say. Failures are read slowest. */
export const TOAST_DURATIONS: Record<ToastTone, number> = {
	success: 3000,
	info: 4000,
	warning: 6000,
	danger: 8000
};

/** A toast with an action never closes faster than this: time to notice it and press it. */
export const TOAST_ACTION_MIN = 8000;

/** The time a toast stays: an explicit duration wins (0 = sticky), else the tone's, else the action floor. */
export function toastDuration(tone: ToastTone, options: ToastOptions = {}): number {
	if (typeof options.duration === 'number') return Math.max(0, options.duration);
	const base = TOAST_DURATIONS[tone] ?? TOAST_DURATIONS.info;
	return options.action ? Math.max(base, TOAST_ACTION_MIN) : base;
}

const { subscribe, update, set } = writable<Toast[]>([]);
let next = 0;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function dismiss(id: number): void {
	const timer = timers.get(id);
	if (timer) clearTimeout(timer);
	timers.delete(id);
	update((all) => all.filter((t) => t.id !== id));
}

function push(
	message: string,
	tone: ToastTone = 'info',
	options: number | ToastOptions = {}
): number {
	const opts: ToastOptions = typeof options === 'number' ? { duration: options } : options;
	const duration = toastDuration(tone, opts);
	next += 1;
	const id = next;
	update((all) => [...all, { id, message, tone, duration, action: opts.action }]);
	if (duration > 0)
		timers.set(
			id,
			setTimeout(() => dismiss(id), duration)
		);
	return id;
}

function clear(): void {
	for (const timer of timers.values()) clearTimeout(timer);
	timers.clear();
	set([]);
}

export const toast = {
	subscribe,
	push,
	dismiss,
	clear,
	info: (message: string, options?: number | ToastOptions) => push(message, 'info', options),
	success: (message: string, options?: number | ToastOptions) => push(message, 'success', options),
	warning: (message: string, options?: number | ToastOptions) => push(message, 'warning', options),
	danger: (message: string, options?: number | ToastOptions) => push(message, 'danger', options)
};
