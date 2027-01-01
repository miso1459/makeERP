import type { ScreenId } from '../../screens.ts';
import type { Reader } from '../db/index.ts';
import { listOpenLines } from '../docs/queries.ts';
import { listPending } from '../docs/quality.ts';
import { today } from '../input.ts';
import { listOnHand } from '../stock/queries.ts';

export type Count = { label: string; count: number; screen: ScreenId; bad: boolean };

/** 첫 화면에 보일 건수. 열 수 있는 화면의 것만 센다. */
export async function homeCounts(reader: Reader, can: (screen: ScreenId) => boolean): Promise<Count[]> {
	const date = today();
	const counts: Count[] = [];
	const add = (label: string, count: number, screen: ScreenId, bad = false) => counts.push({ label, count, screen, bad });
	if (can('due')) {
		const rows = await listOpenLines(reader, ['sales_order'], date, false);
		add('출고할 수주', rows.length, 'due');
		add('납기 지난 수주', rows.filter((r) => r.alert === 'late').length, 'due', true);
	}
	if (can('open-orders')) {
		const rows = await listOpenLines(reader, ['purchase_order', 'subcontract_order'], date, false);
		add('미입고', rows.length, 'open-orders');
		add('납기 지난 발주', rows.filter((r) => r.alert === 'late').length, 'open-orders', true);
	}
	if (can('inspections')) add('검사 대기', (await listPending(reader)).length, 'inspections');
	if (can('on-hand')) {
		const rows = await listOnHand(reader);
		add('마이너스 재고', rows.filter((r) => r.alert === 'minus').length, 'on-hand', true);
		add('안전재고 부족', rows.filter((r) => r.alert === 'short').length, 'on-hand', true);
	}
	return counts;
}
