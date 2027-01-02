/** 그리드 하단 합계와 선택 집계. 소수 오차가 없게 정수(bigint)로 계산한다. */
import type { Col } from './columns.ts';
import { showNumber, type Formats } from './formats.ts';
import { divide, fromQty, scaled } from './qty.ts';

type Row = Record<string, unknown>;
/** 단위당 소요량은 소수 10자리까지 있다. */
const SCALE = 10;

const number = (value: unknown): bigint | null => {
	const text = String(value ?? '').replaceAll(',', '').trim();
	if (!text) return null;
	try {
		return scaled(text, SCALE);
	} catch {
		return null;
	}
};
const plain = (value: bigint) => fromQty(value, SCALE);

/**
 * sum을 켠 열의 합계. 수량은 단위별로 따로 더해 줄을 나눈다.
 * 한 행에 단위가 여럿인 전표 목록은 qty_units를 쓴다.
 */
export function columnTotals(rows: readonly Row[], columns: readonly Col[], formats: Formats): Record<string, string> {
	const totals: Record<string, string> = {};
	for (const col of columns) {
		if (!col.sum) continue;
		const byUnit = new Map<string, bigint>();
		for (const row of rows) {
			const parts =
				col.field === 'qty' && Array.isArray(row.qty_units)
					? (row.qty_units as { unit: string; qty: string }[])
					: [{ unit: col.as === 'qty' ? String(row.unit ?? '') : '', qty: row[col.field] }];
			for (const part of parts) {
				const value = number(part.qty);
				if (value !== null) byUnit.set(part.unit, (byUnit.get(part.unit) ?? 0n) + value);
			}
		}
		totals[col.field] = [...byUnit]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([unit, total]) => {
				const shown = showNumber(plain(total), col.as && formats[col.as]);
				return byUnit.size > 1 && unit ? `${shown} ${unit}` : shown;
			})
			.join('\n');
	}
	return totals;
}

/** 고른 칸 하나 */
export type Picked = { col: Col; value: unknown };

/** 고른 칸의 개수와, 숫자 열의 합계·평균·최소·최대. 두 칸 미만이면 null. */
export function selectionStats(cells: readonly Picked[], formats: Formats) {
	if (cells.length < 2) return null;
	const numbers: bigint[] = [];
	const cols: Col[] = [];
	for (const { col, value } of cells) {
		const n = col.type === 'number' ? number(value) : null;
		if (n === null) continue;
		numbers.push(n);
		cols.push(col);
	}
	const items: [string, string][] = [['개수', showNumber(cells.length)]];
	if (numbers.length) {
		// 포맷이 없는 열(소요량 등)이 섞이면 있는 그대로, 아니면 가장 자세한 자릿수로 보인다.
		const scale = cols.every((c) => c.as) ? Math.max(...cols.map((c) => formats[c.as!])) : undefined;
		const sum = numbers.reduce((a, b) => a + b, 0n);
		const show = (v: bigint) => showNumber(plain(v), scale);
		items.push(
			['합계', show(sum)],
			['평균', show(divide(sum, BigInt(numbers.length)))],
			['최소', show(numbers.reduce((a, b) => (b < a ? b : a)))],
			['최대', show(numbers.reduce((a, b) => (b > a ? b : a)))]
		);
	}
	return items;
}
