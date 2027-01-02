import { asc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { auditOf, type Actor } from '../audit.ts';
import { lockRow, save } from '../crud.ts';
import type { Reader } from '../db/index.ts';
import { item_processes, items, processes } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input } from '../input.ts';
import { applyLines, readChanges, readLines } from './lines.ts';
import { loadRefs } from './refs.ts';

export const listRouting = (reader: Reader, itemId?: number) =>
	reader
		.select({
			id: item_processes.id,
			version: item_processes.version,
			item_id: item_processes.item_id,
			item_code: items.code,
			item_name: items.name,
			seq: item_processes.seq,
			process_id: item_processes.process_id,
			process_code: processes.code,
			process_name: processes.name,
			inspect: item_processes.inspect,
			remark: item_processes.remark,
			audit: auditOf('item_processes')
		})
		.from(item_processes)
		.innerJoin(items, eq(items.id, item_processes.item_id))
		.innerJoin(processes, eq(processes.id, item_processes.process_id))
		.where(itemId ? eq(item_processes.item_id, itemId) : undefined)
		.orderBy(asc(items.code), asc(item_processes.seq));

export function saveRouting(actor: Actor, data: Record<string, unknown>) {
	const head = new Input(data);
	const itemId = head.id('item_id', '생산품');
	head.done();
	const { rows, removed } = readChanges(data);
	const lines = readLines(rows, (row) => {
		const input = new Input(row);
		const line = {
			id: input.optionalId('id', '줄'),
			version: input.optionalInt('version', '버전') ?? undefined,
			values: {
				seq: input.int('seq', '순서', { min: 1, max: 999 }),
				process_id: input.id('process_id', '공정'),
				inspect: input.bool('inspect'),
				remark: input.text('remark', '비고')
			}
		};
		input.done();
		return line;
	});
	return save(async (tx) => {
		const item = await lockRow(tx, items, itemId);
		if (item.procurement === 'buy')
			throw new AppError('조달구분이 구매인 품목에는 공정을 등록할 수 없습니다.');
		const old = await tx.select().from(item_processes).where(eq(item_processes.item_id, itemId));
		await loadRefs(
			tx,
			processes,
			lines.map((l) => l.values.process_id),
			old.map((o) => o.process_id)
		);
		await applyLines(tx, actor, item_processes, lines, removed, { item_id: itemId });
		return itemId;
	});
}

export const childItems = alias(items, 'child_items');
