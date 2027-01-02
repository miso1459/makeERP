import type { DocKindId } from '../../doc-kinds.ts';
import type { Reader } from '../db/index.ts';
import { today } from '../input.ts';
import { listMinus, listShort } from '../stock/queries.ts';
import { listSources } from './queries.ts';

export type Fill = { warehouse_id: number | null; lines: Record<string, unknown>[]; notice: string };

/** 홈의 할일에서 온 새 전표를 미리 채운다. 저장은 사용자가 한다. */
export async function fillDoc(reader: Reader, kind: DocKindId, query: URLSearchParams): Promise<Fill | null> {
	const fill = query.get('fill');
	if (!fill || query.get('id')) return null;
	if (kind === 'stock_adjust' && fill === 'minus') {
		const all = (await listMinus(reader)).filter((r) => r.fixable);
		const warehouse_id = Number(query.get('warehouse'));
		const mine = all.filter((r) => r.warehouse_id === warehouse_id);
		if (mine.length === 0) return { warehouse_id: null, lines: [], notice: '조정할 마이너스 재고가 없습니다.' };
		// 마이너스 품목의 로트를 모두 보여야 조정한 뒤의 합계를 알 수 있다.
		const lines = (await listSources(reader, kind, { partner_id: null, warehouse_id, date: today(), price: false })).filter(
			(r) => r.stock_state === 'ok' && mine.some((m) => m.item_id === r.item_id)
		);
		const rest = all.length - mine.length;
		return {
			warehouse_id,
			lines,
			notice: lines.length
				? `${mine[0].warehouse_name}에서 마이너스인 품목을 불러와 마이너스를 0으로 채웠습니다. 실제 수량으로 고치고 사유를 입력해 저장하세요.${rest ? ` 다른 창고에도 ${rest}건 있습니다.` : ''}`
				: `${mine[0].warehouse_name}의 마이너스는 오늘보다 뒤 날짜의 전표 때문입니다. 수불이력조회에서 확인하세요.`
		};
	}
	if (kind === 'purchase_order' && fill === 'short') {
		const all = await listShort(reader);
		const lines = all.filter((r) => r.procurement === 'buy').map(({ procurement: _, ...r }) => r);
		const rest = all.length - lines.length;
		return {
			warehouse_id: null,
			lines,
			notice: lines.length
				? `안전재고보다 모자란 구매 품목과 수량을 채웠습니다. 공급처를 고르고, 다른 공급처에서 사는 품목은 행삭제한 뒤 저장하세요.${rest ? ` 생산·외주 품목 ${rest}건은 제조오더나 외주발주로 처리하세요.` : ''}`
				: '안전재고보다 모자란 구매 품목이 없습니다. 이미 발주한 수량은 빼고 계산합니다.'
		};
	}
	return null;
}
