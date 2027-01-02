import { and, asc, eq, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { auditOf, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save, updateRow } from '../crud.ts';
import type { Reader, Tx } from '../db/index.ts';
import { bom_lines, item_processes, items, processes, standard_routing_lines, standard_routings } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input } from '../input.ts';
import { applyLines, readChanges, readLines } from './lines.ts';
import { loadRefs } from './refs.ts';

export const childItems = alias(items, 'child_items');

/** BOM과 공정의 저장은 차례로 한다. 단계의 순환과, 사용 공정이 어긋나는 것을 막는다. */
export const lockBom = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('makeerp.bom'))`);

// ── 품목에 적용되는 공정 ─────────────────────────────────────────────

export type Step = { id: number; seq: number; process_id: number; nth: number; process_name: string; inspect: boolean };
/** own은 품목별공정, standard는 표준공정, none은 둘 다 없음("생성공정" 하나로 본다). */
export type Routing = { source: 'own' | 'standard' | 'none'; standard_id: number | null; standard_name: string | null; steps: Step[] };

/** 품목별공정이 한 줄이라도 있으면 그것을, 없으면 표준공정을 쓴다. 이 차례는 여기에서만 정한다. */
export async function routingsOf(reader: Reader, itemIds: number[]): Promise<Map<number, Routing>> {
	if (itemIds.length === 0) return new Map();
	const rows = (await reader.execute(sql`
		select i.id::int as item_id, i.standard_routing_id::int as standard_id, r.name as standard_name, s.own,
			s.id::int as id, s.seq, s.process_id::int as process_id, p.name as process_name, s.inspect,
			(row_number() over (partition by i.id, s.process_id order by s.seq))::int as nth
		from items i left join standard_routings r on r.id = i.standard_routing_id
		left join lateral (
			select true as own, id, seq, process_id, inspect from item_processes where item_id = i.id
			union all
			select false, id, seq, process_id, inspect from standard_routing_lines
			where standard_routing_id = i.standard_routing_id and not exists (select 1 from item_processes where item_id = i.id)
		) s on true
		left join processes p on p.id = s.process_id
		where i.id in ${itemIds} order by i.id, s.seq
	`)) as unknown as (Step & { item_id: number; own: boolean | null; standard_id: number | null; standard_name: string | null })[];
	const found = new Map<number, Routing>();
	for (const { item_id, own, standard_id, standard_name, ...step } of rows) {
		if (!found.has(item_id)) found.set(item_id, { source: own === null ? 'none' : own ? 'own' : 'standard', standard_id, standard_name, steps: [] });
		if (own !== null) found.get(item_id)!.steps.push(step);
	}
	return found;
}

type Use = { process_id: number | null; process_nth: number | null };
export const stepOf = (steps: readonly Step[], use: Use) =>
	steps.findIndex((s) => s.process_id === use.process_id && s.nth === use.process_nth);

/** 공정을 고친 뒤 BOM의 사용 공정이 가리킬 곳. null이면 어느 것인지 알 수 없어 비운다. */
function follow(before: Routing, after: Routing, use: Use): Use | null {
	const old = before.steps[stepOf(before.steps, use)];
	if (!old) return use;
	const sameList = before.source === after.source && (before.source === 'own' || before.standard_id === after.standard_id);
	const kept = sameList && after.steps.find((s) => s.id === old.id);
	if (kept) return { process_id: kept.process_id, process_nth: kept.nth };
	// 그 줄이 없어졌다. 같은 공정이 여러 번 나오면 다른 공정으로 조용히 옮겨 갈 수 있으므로 비운다.
	const times = (r: Routing) => r.steps.filter((s) => s.process_id === old.process_id).length;
	if (times(before) === 1 || times(after) === 0 || (!sameList && times(before) === times(after))) return use;
	return null;
}

/**
 * 공정을 고치는 일을 하고, 그 품목들의 BOM에 지정한 사용 공정을 맞춘다.
 * 부르기 전에 lockBom을 잡는다. 이제 공정을 찾을 수 없는 부품은 notes에 알린다.
 */
export async function withBomSteps<R>(tx: Tx, actor: Actor, itemIds: number[], notes: string[], work: () => Promise<R>): Promise<R> {
	const before = await routingsOf(tx, itemIds);
	const result = await work();
	const after = await routingsOf(tx, itemIds);
	const lines = itemIds.length
		? await tx
				.select({ line: bom_lines, code: items.code })
				.from(bom_lines)
				.innerJoin(items, eq(items.id, bom_lines.parent_id))
				.where(and(inArray(bom_lines.parent_id, itemIds), isNotNull(bom_lines.process_id)))
				.orderBy(asc(items.code))
		: [];
	const lost = new Map<string, number>();
	for (const { line, code } of lines) {
		const [was, now] = [before.get(line.parent_id)!, after.get(line.parent_id)!];
		const use = follow(was, now, line) ?? { process_id: null, process_nth: null };
		if (use.process_id !== line.process_id || use.process_nth !== line.process_nth)
			await updateRow(tx, actor, bom_lines, line, { process_id: use.process_id, process_nth: use.process_nth });
		if (line.is_active && stepOf(was.steps, line) >= 0 && stepOf(now.steps, use) < 0) lost.set(code, (lost.get(code) ?? 0) + 1);
	}
	if (lost.size) {
		const list = [...lost].slice(0, 5).map(([code, n]) => `${code} ${n}개`);
		notes.push(`BOM등록에서 사용 공정을 다시 정할 부품이 있습니다: ${list.join(', ')}${lost.size > 5 ? ` 외 품목 ${lost.size - 5}개` : ''}.`);
	}
	return result;
}

// ── 품목별공정 ─────────────────────────────────────────────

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

const readSteps = (rows: Record<string, unknown>[]) =>
	readLines(rows, (row) => {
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

export function saveRouting(actor: Actor, data: Record<string, unknown>, notes: string[] = []) {
	const head = new Input(data);
	const itemId = head.id('item_id', '생산품');
	head.done();
	const { rows, removed } = readChanges(data);
	const lines = readSteps(rows);
	return save(async (tx) => {
		await lockBom(tx);
		const item = await lockRow(tx, items, itemId);
		if (item.procurement === 'buy')
			throw new AppError('조달구분이 구매인 품목에는 공정을 등록할 수 없습니다.');
		const old = await tx.select().from(item_processes).where(eq(item_processes.item_id, itemId));
		await loadRefs(tx, processes, lines.map((l) => l.values.process_id), old.map((o) => o.process_id));
		await withBomSteps(tx, actor, [itemId], notes, () =>
			applyLines(tx, actor, item_processes, lines, removed, { item_id: itemId })
		);
		return itemId;
	});
}

// ── 표준공정 ─────────────────────────────────────────────

export const listStandards = (reader: Reader) =>
	reader
		.select({
			id: standard_routings.id,
			version: standard_routings.version,
			name: standard_routings.name,
			steps: sql<string>`coalesce((select string_agg(p.name, ' > ' order by l.seq) from standard_routing_lines l
				join processes p on p.id = l.process_id where l.standard_routing_id = "standard_routings"."id"), '')`,
			item_count: sql<number>`(select count(*)::int from items i where i.standard_routing_id = "standard_routings"."id")`,
			is_active: standard_routings.is_active,
			remark: standard_routings.remark,
			audit: auditOf('standard_routings')
		})
		.from(standard_routings)
		.orderBy(asc(standard_routings.name));

export const listStandardLines = (reader: Reader, id?: number) =>
	reader
		.select({
			id: standard_routing_lines.id,
			version: standard_routing_lines.version,
			standard_name: standard_routings.name,
			seq: standard_routing_lines.seq,
			process_id: standard_routing_lines.process_id,
			process_code: processes.code,
			process_name: processes.name,
			inspect: standard_routing_lines.inspect,
			is_active: standard_routings.is_active,
			remark: standard_routing_lines.remark,
			audit: auditOf('standard_routing_lines')
		})
		.from(standard_routing_lines)
		.innerJoin(standard_routings, eq(standard_routings.id, standard_routing_lines.standard_routing_id))
		.innerJoin(processes, eq(processes.id, standard_routing_lines.process_id))
		.where(id ? eq(standard_routing_lines.standard_routing_id, id) : undefined)
		.orderBy(asc(standard_routings.name), asc(standard_routing_lines.seq));

export function saveStandard(actor: Actor, data: Record<string, unknown>, notes: string[] = []) {
	const head = new Input(data);
	const id = head.optionalId('id', '표준공정');
	const version = id ? head.int('version', '버전') : undefined;
	const fields = {
		name: head.text('name', '별칭', { required: true, max: 100 }),
		is_active: head.bool('is_active'),
		remark: head.text('remark', '비고')
	};
	head.done();
	const { rows, removed } = readChanges(data);
	const lines = readSteps(rows);
	return save(async (tx) => {
		await lockBom(tx);
		const before = id ? await lockRow(tx, standard_routings, id, version) : null;
		const row = before ? await updateRow(tx, actor, standard_routings, before, fields) : await insertRow(tx, actor, standard_routings, fields);
		const mine: SQL = eq(standard_routing_lines.standard_routing_id, row.id);
		const old = await tx.select().from(standard_routing_lines).where(mine);
		await loadRefs(tx, processes, lines.map((l) => l.values.process_id), old.map((o) => o.process_id));
		const users = await tx.select({ id: items.id }).from(items).where(eq(items.standard_routing_id, row.id));
		await withBomSteps(tx, actor, users.map((u) => u.id), notes, () =>
			applyLines(tx, actor, standard_routing_lines, lines, removed, { standard_routing_id: row.id })
		);
		if (!(await tx.$count(standard_routing_lines, mine))) throw new AppError('공정을 한 줄 이상 넣으세요.');
		return row.id;
	});
}

export function removeStandard(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.id('id', '표준공정');
	const version = input.int('version', '버전');
	input.done();
	return save(async (tx) => {
		const before = await lockRow(tx, standard_routings, id, version);
		const used = await tx.$count(items, eq(items.standard_routing_id, id));
		if (used) throw new AppError(`품목 ${used}개가 쓰고 있어 지울 수 없습니다. "사용"을 끄면 새로 고를 수 없습니다.`);
		for (const line of await tx.select().from(standard_routing_lines).where(eq(standard_routing_lines.standard_routing_id, id)))
			await deleteRow(tx, actor, standard_routing_lines, line);
		await deleteRow(tx, actor, standard_routings, before);
	});
}
