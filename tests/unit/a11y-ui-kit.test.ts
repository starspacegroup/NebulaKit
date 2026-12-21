import { render } from '@testing-library/svelte';
import { configureAxe } from 'vitest-axe';
import { afterEach, describe, expect, it } from 'vitest';
import { toast } from '../../src/lib/ui';
import Actions from '../../src/routes/components/groups/Actions.svelte';
import DataDisplay from '../../src/routes/components/groups/DataDisplay.svelte';
import Feedback from '../../src/routes/components/groups/Feedback.svelte';
import Forms from '../../src/routes/components/groups/Forms.svelte';
import Layout from '../../src/routes/components/groups/Layout.svelte';
import Navigation from '../../src/routes/components/groups/Navigation.svelte';
import Overlays from '../../src/routes/components/groups/Overlays.svelte';
import Widgets from '../../src/routes/components/groups/Widgets.svelte';
import { AXE_TAGS } from '../a11y/axe';

/**
 * The fast layer of the accessibility gate (docs/ACCESSIBILITY.md): axe over every
 * $lib/ui element and widget, as the /components page demos them, with no browser.
 *
 * Two rules cannot run without a layout engine, so they stay with the other layers:
 *  - `color-contrast`: validate:contrast checks the tokens, and the Playwright gate
 *    checks the rendered pages in both themes.
 *  - `region`: each group is a fragment of a page, and the page owns the landmarks.
 * Nothing else is switched off.
 */
const axe = configureAxe({
	runOnly: { type: 'tag', values: AXE_TAGS },
	rules: { 'color-contrast': { enabled: false }, region: { enabled: false } }
});

const groups = { Actions, DataDisplay, Feedback, Forms, Layout, Navigation, Overlays, Widgets };

afterEach(() => toast.clear());

describe('$lib/ui and widgets pass axe (WCAG 2.2 AA tags)', () => {
	for (const [name, component] of Object.entries(groups)) {
		it(name, async () => {
			const { container } = render(component as never);
			const results = await axe(container);
			const report = results.violations
				.map(
					(v) => `${v.id}: ${v.help}\n  ${v.nodes.map((n) => n.html.slice(0, 120)).join('\n  ')}`
				)
				.join('\n');
			expect(results.violations, report).toEqual([]);
		});
	}
});

describe('the unit layer can fail', () => {
	it('flags an image without alt text and a button without a name', async () => {
		const host = document.createElement('div');
		host.innerHTML = '<img src="x.png"><button></button>';
		document.body.append(host);
		const ids = (await axe(host)).violations.map((v) => v.id);
		host.remove();
		expect(ids).toEqual(expect.arrayContaining(['image-alt', 'button-name']));
	});
});
