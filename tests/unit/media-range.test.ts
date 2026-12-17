import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { etagMatches, parseByteRange } from '../../src/lib/server/media-range';

describe('parseByteRange', () => {
	it.each([
		['bytes=0-99', 1000, { offset: 0, length: 100 }],
		['bytes=500-', 1000, { offset: 500, length: 500 }],
		['bytes=-100', 1000, { offset: 900, length: 100 }],
		['bytes=-5000', 1000, { offset: 0, length: 1000 }],
		['bytes=900-5000', 1000, { offset: 900, length: 100 }]
	])('%s of %i bytes', (header, size, expected) => {
		expect(parseByteRange(header, size)).toEqual(expected);
	});

	it.each([[null], [''], ['items=0-1'], ['bytes=-'], ['bytes=0-1,4-5'], ['bytes=9-2']])(
		'ignores %s',
		(header) => {
			expect(parseByteRange(header as string | null, 1000)).toBeNull();
		}
	);

	it.each([['bytes=1000-'], ['bytes=2000-3000'], ['bytes=-0']])('refuses %s', (header) => {
		expect(parseByteRange(header, 1000)).toBe('unsatisfiable');
	});
});

describe('etagMatches', () => {
	it.each([
		['"a"', '"a"', true],
		['W/"a"', '"a"', true],
		['"a"', 'W/"a"', true],
		['"x", W/"a" , "y"', '"a"', true],
		['*', '"a"', true],
		[' * ', '"a"', true],
		['"b"', '"a"', false],
		['"x","y"', '"a"', false],
		['"a,b"', '"a"', false],
		['"a,b"', '"a,b"', true],
		['', '"a"', false],
		[null, '"a"', false],
		['"a"', '', false],
		['"a"', null, false],
		['*', '', false]
	])('%s vs %s -> %s', (header, etag, expected) => {
		expect(etagMatches(header, etag)).toBe(expected);
	});

	const tag = fc.stringMatching(/^[A-Za-z0-9._-]{1,12}$/).map((v) => `"${v}"`);
	it('property: weak/strong and list position never change the answer', () => {
		fc.assert(
			fc.property(
				tag,
				fc.array(tag, { maxLength: 4 }),
				fc.array(tag, { maxLength: 4 }),
				(t, a, b) => {
					const header = [...a, `W/${t}`, ...b].join(', ');
					expect(etagMatches(header, t)).toBe(true);
					expect(etagMatches('*', t)).toBe(true);
					const others = a.filter((x) => x !== t);
					expect(etagMatches(others.join(', '), t)).toBe(false);
				}
			)
		);
	});
});
