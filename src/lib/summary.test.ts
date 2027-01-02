import { describe, expect, it } from 'vitest';
import type { Col } from './columns.ts';
import { DEFAULT_FORMATS } from './formats.ts';
import { columnTotals, selectionStats } from './summary.ts';

const qty: Col = { field: 'qty', header: '수량', type: 'number', as: 'qty', sum: true };
const amount: Col = { field: 'amount', header: '금액', type: 'number', as: 'amount', sum: true };
const price: Col = { field: 'price', header: '단가', type: 'number', as: 'price' };

describe('합계', () => {
	it('수량은 단위별로, 금액은 하나로 더한다', () => {
		const rows = [
			{ unit: 'EA', qty: '0.1', amount: '1000', price: '5' },
			{ unit: 'KG', qty: '3.5', amount: '-200', price: '5' },
			{ unit: 'EA', qty: '0.2', amount: null, price: '5' },
			{ unit: 'EA', qty: '', amount: 'abc' }
		];
		expect(columnTotals(rows, [qty, amount, price], DEFAULT_FORMATS)).toEqual({ qty: '0.30 EA\n3.50 KG', amount: '800' });
	});
	it('단위가 하나면 숫자만 보이고, 전표 목록은 단위별 수량을 쓴다', () => {
		expect(columnTotals([{ unit: 'EA', qty: '1000' }], [qty], DEFAULT_FORMATS)).toEqual({ qty: '1,000.00' });
		const docs = [
			{ qty: null, qty_units: [{ unit: 'EA', qty: '2' }, { unit: 'KG', qty: '1' }] },
			{ qty: '3', qty_units: [{ unit: 'EA', qty: '3' }] }
		];
		expect(columnTotals(docs, [qty], DEFAULT_FORMATS)).toEqual({ qty: '5.00 EA\n1.00 KG' });
	});
	it('고른 칸이 둘 이상일 때만 집계하고, 숫자 열만 더한다', () => {
		const text: Col = { field: 'code', header: '코드' };
		expect(selectionStats([{ col: qty, value: '1' }], DEFAULT_FORMATS)).toBeNull();
		expect(selectionStats([{ col: text, value: '0001' }, { col: text, value: '0002' }], DEFAULT_FORMATS)).toEqual([['개수', '2']]);
		expect(
			selectionStats([{ col: qty, value: '1' }, { col: amount, value: '2' }, { col: text, value: '9' }], DEFAULT_FORMATS)
		).toEqual([['개수', '3'], ['합계', '3.00'], ['평균', '1.50'], ['최소', '1.00'], ['최대', '2.00']]);
	});
});
