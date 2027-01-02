import type { DocKindId } from '../../doc-kinds.ts';
import type { Handler } from './core.ts';
import { purchase_order, purchase_return, receipt } from './purchase.ts';
import { disposal, inspection } from './quality.ts';
import { production_order, production_result } from './production.ts';
import { sales_order, sales_return, shipment } from './sales.ts';
import { stock_adjust, stock_count, stock_move } from './stock.ts';
import { subcontract_order, subcontract_receipt, supply_issue } from './subcontract.ts';

/** 전표 종류마다 다른 처리. 서로 부르는 파일이 있어 쓸 때 모은다. */
const all = (): Record<DocKindId, Handler> => ({
	stock_adjust,
	stock_count,
	stock_move,
	purchase_order,
	receipt,
	purchase_return,
	subcontract_order,
	supply_issue,
	subcontract_receipt,
	production_order,
	production_result,
	inspection,
	disposal,
	sales_order,
	shipment,
	sales_return
});
export const handlerOf = (kind: DocKindId) => all()[kind];
