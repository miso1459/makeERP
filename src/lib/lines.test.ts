import { describe, expect, it } from 'vitest';
import { LineSet } from './lines.svelte.ts';

const loaded = () => {
	const lines = new LineSet();
	lines.load([{ id: 1, version: 1, qty: '1' }, { id: 2, version: 1, qty: '2' }, { id: 3, version: 1, qty: '3', source_line_id: 9 }]);
	return lines;
};

describe('여러 줄', () => {
	it('행취소는 고른 줄만 되돌리고 추가한 줄은 지운다', () => {
		const lines = loaded();
		lines.edit('1', 'qty', '10');
		lines.edit('2', 'qty', '20');
		lines.add({ qty: '4' });
		lines.picked = ['1', lines.rows[3].key];
		expect(lines.revertible).toBe(true);
		lines.revert();
		expect(lines.rows.map((r) => [r.key, r.qty, r.state])).toEqual([['1', '1', null], ['2', '20', 'changed'], ['3', '3', null]]);
	});
	it('행삭제와 행복사는 끌어 고른 줄 전부에, 없으면 지금 줄에 한다', () => {
		const lines = loaded();
		lines.picked = ['1', '3'];
		lines.copy();
		expect(lines.rows.map((r) => r.qty)).toEqual(['1', '2', '3', '1']);
		lines.picked = ['1', '2'];
		lines.remove();
		expect(lines.rows.map((r) => r.qty)).toEqual(['3', '1']);
		expect(lines.removed.map((r) => r.id)).toEqual([1, 2]);
		lines.selected = '3';
		lines.remove();
		expect(lines.rows.map((r) => r.qty)).toEqual(['1']);
	});
});
