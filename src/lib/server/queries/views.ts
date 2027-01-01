import { readPeriod } from '../../period.ts';
import { VIEWS, type View, type ViewId } from '../../views.ts';
import type { Reader } from '../db/index.ts';
import { listAmounts } from '../docs/closing.ts';
import { listOpenLines } from '../docs/queries.ts';
import { today } from '../input.ts';
import { listLedger, listLots, listOnHand } from '../stock/queries.ts';
import { listProgress } from './production.ts';

/** 조회 화면과 그 엑셀이 함께 쓰는 자료 */
export async function readView(reader: Reader, id: ViewId, url: URL, price: boolean) {
	const date = today();
	const unit = (VIEWS[id] as View).period;
	const period = unit ? readPeriod(url, date, unit) : null;
	const rows = async (): Promise<Record<string, unknown>[]> => {
		switch (id) {
			case 'on-hand':
				return listOnHand(reader);
			case 'sub-stock':
				return listOnHand(reader, { kind: 'subcontractor' });
			case 'ledger':
				return listLedger(reader, period!.from, period!.to);
			case 'lots':
				return listLots(reader, date);
			case 'open-orders':
				return listOpenLines(reader, ['purchase_order', 'subcontract_order'], date, price);
			case 'due':
				return listOpenLines(reader, ['sales_order'], date, price);
			case 'progress':
				return listProgress(reader);
			case 'purchase-amounts':
				return listAmounts(reader, ['purchase', 'subcontract'], `${period!.from}-01`, `${period!.to}-01`);
			case 'sales-amounts':
				return listAmounts(reader, ['sales'], `${period!.from}-01`, `${period!.to}-01`);
		}
	};
	return { period, rows: await rows() };
}
