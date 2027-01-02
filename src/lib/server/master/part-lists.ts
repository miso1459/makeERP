import { asc, eq } from 'drizzle-orm';
import { SUPPLY, values } from '../../columns.ts';
import { auditOf, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save, updateRow } from '../crud.ts';
import type { Reader } from '../db/index.ts';
import { items, part_list_lines, part_lists, partners } from '../db/schema.ts';
import { fieldError } from '../errors.ts';
import { Input } from '../input.ts';
import { lossPct, realQty } from './bom.ts';
import { plain } from './items.ts';
import { applyLines, readChanges, readLines } from './lines.ts';
import { loadRefs } from './refs.ts';
import { childItems } from './routing.ts';

export const listPartLists = (reader: Reader) =>
	reader
		.select({
			id: part_lists.id,
			version: part_lists.version,
			partner_id: part_lists.partner_id,
			partner_code: partners.code,
			partner_name: partners.name,
			partner_no_return: partners.no_return_free,
			item_id: part_lists.item_id,
			item_code: items.code,
			item_name: items.name,
			no_return_free: part_lists.no_return_free,
			is_active: part_lists.is_active,
			remark: part_lists.remark,
			audit: auditOf('part_lists')
		})
		.from(part_lists)
		.innerJoin(partners, eq(partners.id, part_lists.partner_id))
		.innerJoin(items, eq(items.id, part_lists.item_id))
		.orderBy(asc(partners.code), asc(items.code));

export const listPartLines = (reader: Reader, partListId?: number) =>
	reader
		.select({
			id: part_list_lines.id,
			version: part_list_lines.version,
			part_list_id: part_list_lines.part_list_id,
			partner_code: partners.code,
			partner_name: partners.name,
			item_code: items.code,
			item_name: items.name,
			child_id: part_list_lines.child_id,
			child_code: childItems.code,
			child_name: childItems.name,
			unit: childItems.unit,
			qty: plain(part_list_lines.qty),
			loss_pct: lossPct(part_list_lines.loss_rate),
			real_qty: realQty(part_list_lines.qty, part_list_lines.loss_rate),
			supply: part_list_lines.supply,
			start_date: part_list_lines.start_date,
			end_date: part_list_lines.end_date,
			remark: part_list_lines.remark,
			audit: auditOf('part_list_lines')
		})
		.from(part_list_lines)
		.innerJoin(part_lists, eq(part_lists.id, part_list_lines.part_list_id))
		.innerJoin(partners, eq(partners.id, part_lists.partner_id))
		.innerJoin(items, eq(items.id, part_lists.item_id))
		.innerJoin(childItems, eq(childItems.id, part_list_lines.child_id))
		.where(partListId ? eq(part_list_lines.part_list_id, partListId) : undefined)
		.orderBy(asc(partners.code), asc(items.code), asc(childItems.code), asc(part_list_lines.start_date));

export function savePartList(actor: Actor, data: Record<string, unknown>) {
	const head = new Input(data);
	const id = head.optionalId('id', 'part list');
	const version = id ? head.int('version', '버전') : undefined;
	const partner_id = head.id('partner_id', '외주처');
	const item_id = head.id('item_id', '가공 품목');
	const fields = {
		no_return_free: head.bool('no_return_free'),
		is_active: head.bool('is_active'),
		remark: head.text('remark', '비고')
	};
	head.done();
	const { rows, removed } = readChanges(data);
	const lines = readLines(rows, (row) => {
		const input = new Input(row);
		const line = {
			id: input.optionalId('id', '줄'),
			version: input.optionalInt('version', '버전') ?? undefined,
			values: {
				child_id: input.id('child_id', '자재'),
				qty: input.decimal('qty', '소요량', { positive: true }),
				loss_rate: input.percent('loss_pct', '로스율(%)'),
				supply: input.choice('supply', '사급구분', values(SUPPLY)),
				...input.period(),
				remark: input.text('remark', '비고')
			}
		};
		if (line.values.child_id === item_id) input.fail('child_code', '가공 품목 자신은 지급할 수 없습니다.');
		input.done();
		return line;
	});

	return save(async (tx) => {
		let listId = id;
		if (id) {
			const before = await lockRow(tx, part_lists, id, version);
			await updateRow(tx, actor, part_lists, before, fields);
		} else {
			const partner = (await loadRefs(tx, partners, [partner_id])).get(partner_id)!;
			const item = (await loadRefs(tx, items, [item_id])).get(item_id)!;
			if (!partner.is_subcontractor) throw fieldError('partner_id', '외주처인 거래처만 고를 수 있습니다.');
			if (item.procurement !== 'outsource')
				throw fieldError('item_id', '조달구분이 외주인 품목만 고를 수 있습니다.');
			listId = (await insertRow(tx, actor, part_lists, { partner_id, item_id, ...fields })).id;
		}
		const old = await tx
			.select()
			.from(part_list_lines)
			.where(eq(part_list_lines.part_list_id, listId!));
		await loadRefs(tx, items, lines.map((l) => l.values.child_id), old.map((o) => o.child_id));
		await applyLines(tx, actor, part_list_lines, lines, removed, { part_list_id: listId! });
		return listId!;
	});
}

export function removePartList(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.id('id', 'part list');
	const version = input.int('version', '버전');
	input.done();
	return save(async (tx) => {
		const before = await lockRow(tx, part_lists, id, version);
		const lines = await tx.select().from(part_list_lines).where(eq(part_list_lines.part_list_id, id));
		for (const line of lines) await deleteRow(tx, actor, part_list_lines, line);
		await deleteRow(tx, actor, part_lists, before);
	});
}
