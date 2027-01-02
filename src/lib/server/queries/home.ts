import { SCREENS, screenPath, type ScreenId } from '../../screens.ts';
import type { Reader } from '../db/index.ts';
import { listOpenLines } from '../docs/queries.ts';
import { listPending } from '../docs/quality.ts';
import { today } from '../input.ts';
import type { Permissions } from '../permissions.ts';
import { listMinus, listShort } from '../stock/queries.ts';

export type Count = { label: string; count: number; href: string; bad: boolean };
const path = (id: ScreenId, rest = '') => screenPath(SCREENS.find((s) => s.id === id)!) + rest;

/** 홈의 할일. 누르면 저장 권한이 있으면 처리하는 화면으로, 없으면 조회하는 화면으로 간다. */
export async function homeCounts(reader: Reader, access: Permissions): Promise<Count[]> {
	const date = today();
	const counts: Count[] = [];
	const can = (view: ScreenId, work: ScreenId) => !!access[view].scope || access[work].scope === 'write';
	const go = (view: ScreenId, work: ScreenId, rest: string) => (access[work].scope === 'write' ? path(work, rest) : path(view));
	const orders = async (kind: 'sales_order' | 'purchase_order' | 'subcontract_order', view: ScreenId, work: ScreenId, label: string, late: string) => {
		if (!can(view, work)) return;
		const rows = await listOpenLines(reader, [kind], date, false);
		counts.push({ label, count: rows.length, href: go(view, work, '/batch'), bad: false });
		counts.push({ label: late, count: rows.filter((r) => r.alert === 'late').length, href: go(view, work, '/batch?late=1'), bad: true });
	};
	await orders('sales_order', 'due', 'shipments', '출고할 수주', '납기 지난 수주');
	await orders('purchase_order', 'open-orders', 'receipts', '미입고 자재', '납기 지난 자재');
	await orders('subcontract_order', 'open-orders', 'sub-receipts', '미입고 외주', '납기 지난 외주');
	if (access.inspections.scope) counts.push({ label: '검사 대기', count: (await listPending(reader)).length, href: path('inspections'), bad: false });
	if (can('on-hand', 'adjust')) {
		const rows = await listMinus(reader);
		const first = rows.find((r) => r.fixable);
		const view = access['on-hand'].scope ? path('on-hand') : path('adjust');
		counts.push({ label: '마이너스 재고', count: rows.length, href: first ? go('on-hand', 'adjust', `?fill=minus&warehouse=${first.warehouse_id}`) : view, bad: true });
	}
	if (can('on-hand', 'purchase-orders')) {
		const rows = await listShort(reader);
		const view = access['on-hand'].scope ? path('on-hand') : path('purchase-orders');
		counts.push({ label: '안전재고 부족', count: rows.length, href: rows.some((r) => r.procurement === 'buy') ? go('on-hand', 'purchase-orders', '?fill=short') : view, bad: true });
	}
	return counts;
}
