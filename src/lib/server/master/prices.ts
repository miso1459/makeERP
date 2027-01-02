import { asc, desc, eq, sql } from 'drizzle-orm';
import { DIRECTION, values } from '../../columns.ts';
import { auditOf, type Actor } from '../audit.ts';
import { insertRow, save } from '../crud.ts';
import type { Reader } from '../db/index.ts';
import { items, partners, prices } from '../db/schema.ts';
import { fieldError } from '../errors.ts';
import { Input } from '../input.ts';
import { lockPosting } from '../stock/post.ts';
import { removeMaster } from './codes.ts';
import { plain } from './items.ts';
import { loadRefs } from './refs.ts';
import { fit } from '../../formats.ts';
import { loadFormats } from '../settings.ts';
import { factorsOf } from './units.ts';

/** 단가를 읽는 조회는 이 파일에만 둔다. 적용종료일은 다음 이력의 전날이다. */
export const listPrices = (reader: Reader) =>
	reader
		.select({
			id: prices.id,
			version: prices.version,
			partner_id: prices.partner_id,
			partner_code: partners.code,
			partner_name: partners.name,
			item_id: prices.item_id,
			item_code: items.code,
			item_name: items.name,
			unit: prices.unit,
			direction: prices.direction,
			start_date: prices.start_date,
			end_date: sql<
				string | null
			>`(lead(${prices.start_date}) over (partition by ${prices.partner_id}, ${prices.item_id}, ${prices.unit}, ${prices.direction} order by ${prices.start_date}) - 1)::text`,
			price: plain(prices.price),
			remark: prices.remark,
			audit: auditOf('prices')
		})
		.from(prices)
		.innerJoin(partners, eq(partners.id, prices.partner_id))
		.innerJoin(items, eq(items.id, prices.item_id))
		.orderBy(asc(partners.code), asc(items.code), asc(prices.unit), desc(prices.start_date));

export function addPrice(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const row = {
		partner_id: input.id('partner_id', '거래처'),
		item_id: input.id('item_id', '품목'),
		unit: input.text('unit', '단위', { required: true, max: 20 }),
		direction: input.choice('direction', '거래구분', values(DIRECTION)),
		start_date: input.date('start_date', '적용시작일'),
		price: input.decimal('price', '단가', { scale: 6 }),
		remark: input.text('remark', '비고')
	};
	input.done();
	return save(async (tx) => {
		// 확인하는 동안 단위환산이 지워지지 않게 한다.
		await lockPosting(tx);
		const partner = (await loadRefs(tx, partners, [row.partner_id])).get(row.partner_id)!;
		const item = (await loadRefs(tx, items, [row.item_id])).get(row.item_id)!;
		if (row.direction === 'sale' && !partner.is_customer && !partner.is_subcontractor)
			throw fieldError('partner_id', '매출 단가는 고객이나, 유상사급을 하는 외주처에만 등록합니다.');
		if (row.direction === 'purchase' && !partner.is_supplier && !partner.is_subcontractor)
			throw fieldError('partner_id', '매입 단가는 공급처나 외주처에만 등록합니다.');
		const units = (await factorsOf(tx, [item])).get(item.id)!;
		if (!units.has(row.unit)) throw fieldError('unit', `등록하지 않은 단위입니다. 쓸 수 있는 단위: ${[...units.keys()].join(', ')}`);
		row.price = fit(row.price, (await loadFormats(tx)).price);
		return (await insertRow(tx, actor, prices, row)).id;
	});
}

export const removePrice = (actor: Actor, data: Record<string, unknown>) =>
	removeMaster(actor, prices, data);
