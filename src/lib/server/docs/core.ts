import { and, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { docKind, isAuto, type DocKindId } from '../../doc-kinds.ts';
import { fit } from '../../formats.ts';
import { amountOf, fromQty, halfStep, toBase, toQty } from '../../qty.ts';
import { DISPOSAL, PRICE_KIND, SUPPLY, values } from '../../columns.ts';
import { audit, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save, updateRow } from '../crud.ts';
import { db, type Reader, type Tx } from '../db/index.ts';
import { doc_lines, docs, items, lots, partners, stock_ledger, warehouses } from '../db/schema.ts';
import { AppError, fieldError } from '../errors.ts';
import { Input } from '../input.ts';
import { loadRefs } from '../master/refs.ts';
import { factorsOf } from '../master/units.ts';
import { readLines } from '../master/lines.ts';
import type { ScreenAccess } from '../permissions.ts';
import { loadFormats, loadSettings } from '../settings.ts';
import { lockPosting, openDay, Posting, type Doc, type Item } from '../stock/post.ts';
import { priceOn } from './pricing.ts';
import { handlerOf } from './handlers.ts';

export type Line = typeof doc_lines.$inferSelect;
export type LineInput = Omit<typeof doc_lines.$inferInsert, 'doc_id'>;
export type Source = { line: Line; doc: Doc };
/** 저장하기 전에 종류별로 줄을 채울 때 쓰는 것 */
export type Prepare = {
	tx: Tx;
	actor: Actor;
	doc: Doc;
	lines: LineInput[];
	sources: Map<number, Source>;
	items: Map<number, Item>;
};
export type Context = { tx: Tx; actor: Actor; doc: Doc; lines: Line[]; post: Posting; items: Map<number, Item> };
export type Handler = {
	/** 불러온 재고나 대기 수량을 고치지 않은 줄인지. 그런 줄은 반올림하지 않고 모두 처리한다. */
	untouched?(p: Pick<Prepare, 'tx' | 'doc'> & { line: Pick<LineInput, 'item_id' | 'source_line_id' | 'lot_no' | 'stock_state' | 'qty' | 'bad_qty'>; item: Item }): Promise<boolean>;
	prepare?(p: Prepare): Promise<void> | void;
	confirm(c: Context): Promise<string | void>;
	/** 수불을 되돌리기 전 */
	cancel?(c: Context): Promise<string | void>;
	/** 수불을 되돌린 뒤 */
	canceled?(c: Context): Promise<void>;
};
/** 전표를 다루는 사람: 누구이고 이 화면에서 무엇을 할 수 있는지 */
export type Who = { actor: Actor; access: ScreenAccess };

function readLine(row: Record<string, unknown>) {
	const input = new Input(row);
	const line = {
		/** 옛 줄과 짝지을 때만 쓴다. */
		id: input.optionalId('id', '줄'),
		item_id: input.id('item_id', '품목'),
		qty: input.decimal('qty', '수량'),
		bad_qty: input.optionalDecimal('bad_qty', '불량'),
		unit: input.text('unit', '단위', { max: 20 }),
		price: input.optionalDecimal('price', '단가'),
		price_kind: input.optionalChoice('price_kind', '단가구분', values(PRICE_KIND)),
		due_date: input.optionalDate('due_date', '납기'),
		source_line_id: input.optionalId('source_line_id', '원전표'),
		part_id: input.optionalId('part_id', '사급대상'),
		step_id: input.optionalId('step_id', '공정'),
		stock_state: input.optionalChoice('stock_state', '재고 상태', ['ok', 'bad']),
		lot_no: input.text('lot_no', '로트번호', { max: 50 }),
		lot_picks: readPicks(row.lot_picks),
		vendor_lot: input.text('vendor_lot', '업체 로트번호', { max: 50 }),
		expiry: input.optionalDate('expiry', '유효기한'),
		supply: input.optionalChoice('supply', '사급구분', values(SUPPLY)),
		disposal: input.optionalChoice('disposal', '처리 방법', values(DISPOSAL)),
		defect_type_id: input.optionalId('defect_type_id', '불량 유형'),
		reason: input.text('reason', '사유'),
		remark: input.text('remark', '비고')
	};
	input.done();
	return line;
}

function readPicks(value: unknown): Record<string, number> | null {
	if (!value || typeof value !== 'object') return null;
	const picks = Object.entries(value).filter(([item, lot]) => Number(item) > 0 && Number(lot) > 0);
	return picks.length ? Object.fromEntries(picks.map(([item, lot]) => [item, Number(lot)])) : null;
}

function own(who: Who, doc: Doc) {
	if (doc.created_by !== who.actor.userId && !who.access.editOthers)
		throw new AppError('다른 사람이 만든 전표입니다. 모듈 관리자에게 요청하세요.', {}, 403);
}

/** 확정 권한이 있거나, 자동확정이 켜진 전표이면 확정할 수 있다. */
export async function needConfirm(tx: Reader, who: Who, doc: Doc) {
	if (who.access.confirm) return;
	if (!isAuto(doc.kind as DocKindId, (await loadSettings(tx)).auto_confirm))
		throw new AppError('확정할 권한이 없습니다. 확정 권한이 있는 사람에게 요청하세요.', {}, 403);
	own(who, doc);
}

const linesOf = (tx: Tx, docId: number) =>
	tx.select().from(doc_lines).where(eq(doc_lines.doc_id, docId)).orderBy(doc_lines.seq);

/** 불러온 줄과 그 전표. 화면이 보낸 번호를 믿지 않고 다시 읽는다. */
export async function loadSources(tx: Tx, ids: (number | null | undefined)[]): Promise<Map<number, Source>> {
	const wanted = [...new Set(ids.filter((id) => id != null))];
	if (wanted.length === 0) return new Map();
	const rows = await tx
		.select({ line: doc_lines, doc: docs })
		.from(doc_lines)
		.innerJoin(docs, eq(docs.id, doc_lines.doc_id))
		.where(inArray(doc_lines.id, wanted));
	if (rows.length !== wanted.length) throw new AppError('불러온 전표를 찾을 수 없습니다. 다시 불러오세요.');
	return new Map(rows.map((r) => [r.line.id, r]));
}

async function nextNo(tx: Tx, kind: DocKindId, date: string) {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext('makeerp.doc_no'))`);
	const head = `${docKind(kind).prefix}${date.slice(2).replaceAll('-', '')}-`;
	const [row] = await tx
		.select({ last: sql<number>`coalesce(max(substring(${docs.no} from 10)::int), 0)` })
		.from(docs)
		.where(sql`starts_with(${docs.no}, ${head})`);
	return head + String(row.last + 1).padStart(3, '0');
}

/** 전표를 저장한다. 작성 상태의 줄은 아무것도 가리키지 않으므로 지우고 다시 넣는다. */
export async function storeDoc(tx: Tx, who: Who, kind: DocKindId, data: Record<string, unknown>): Promise<Doc> {
	const { actor } = who;
	const def = docKind(kind);
	const input = new Input(data);
	const id = input.optionalId('id', '전표');
	const version = id ? input.int('version', '버전', { max: 2 ** 31 }) : undefined;
	const two = !!def.warehouses?.[1];
	const head = {
		doc_date: input.date('doc_date', def.date),
		partner_id: def.partner ? input.id('partner_id', def.partner.label) : null,
		warehouse_id: def.warehouses ? input.id('warehouse_id', def.warehouses[0]) : null,
		to_warehouse_id: two ? input.id('to_warehouse_id', def.warehouses![1]!) : null,
		remark: input.text('remark', '비고')
	};
	input.done();
	const rows = Array.isArray(data.lines) ? (data.lines as Record<string, unknown>[]) : [];
	if (rows.length === 0) throw new AppError('품목을 한 줄 이상 넣으세요.');
	if (rows.length > 2000) throw new AppError('전표 하나에 2,000줄까지 넣을 수 있습니다.');
	const given = readLines(rows, readLine);

	let before: Doc | null = null;
	if (id) {
		before = await lockRow(tx, docs, id, version);
		if (before.kind !== kind) throw new AppError('다른 종류의 전표입니다.');
		if (before.status !== 'draft') throw new AppError('작성 상태인 전표만 고칠 수 있습니다.');
		own(who, before);
	}
	const sources = await loadSources(tx, given.map((l) => l.source_line_id));
	// 불러온 줄의 품목과 단위는 원전표를 따른다.
	for (const line of given) {
		const source = line.source_line_id ? sources.get(line.source_line_id) : undefined;
		if (source && !line.part_id) line.item_id = source.line.item_id;
	}
	const old = before ? await linesOf(tx, before.id) : [];
	/** 줄마다 고치기 전의 줄. 이 전표에 없거나 이미 짝지은 번호는 새 줄로 본다. */
	const unpaired = new Map(old.map((l) => [l.id, l]));
	const pairs = given.map(({ id }) => {
		const pair = id ? unpaired.get(id) : undefined;
		if (pair) unpaired.delete(pair.id);
		return pair;
	});
	const itemMap = (await loadRefs(
		tx,
		items,
		given.map((l) => l.item_id),
		[...old.map((l) => l.item_id), ...given.filter((l) => l.source_line_id).map((l) => l.item_id)]
	)) as Map<number, Item>;
	if (head.partner_id) {
		const partner = (await loadRefs(tx, partners, [head.partner_id], before?.partner_id ? [before.partner_id] : [])).get(head.partner_id)!;
		const roles = def.partner!.role.split(',') as ('customer' | 'supplier' | 'subcontractor')[];
		if (!roles.some((r) => partner[`is_${r}`]) && before?.partner_id !== head.partner_id)
			throw fieldError('partner_id', `${def.partner!.label}로 등록한 거래처만 고를 수 있습니다.`);
	}
	const places = [head.warehouse_id, head.to_warehouse_id].filter((w) => w !== null);
	if (places.length) await loadRefs(tx, warehouses, places, [before?.warehouse_id ?? 0, before?.to_warehouse_id ?? 0]);
	if (two && head.warehouse_id === head.to_warehouse_id && kind === 'stock_move')
		throw fieldError('to_warehouse_id', '보내는 창고와 받는 창고가 같습니다.');

	const doc = before
		? await updateRow(tx, actor, docs, before, head)
		: await insertRow(tx, actor, docs, {
				...head,
				kind,
				no: await nextNo(tx, kind, head.doc_date),
				copied_from: input.optionalId('copied_from', '복사한 전표')
			});

	// 입력한 수량과 단가는 시스템설정의 자릿수로 저장한다.
	const formats = await loadFormats(tx);
	for (const line of given) {
		const [qty, bad_qty] = [fit(line.qty, formats.qty), line.bad_qty && fit(line.bad_qty, formats.qty)];
		if (line.price) line.price = fit(line.price, formats.price);
		if (toQty(qty) === toQty(line.qty) && toQty(bad_qty) === toQty(line.bad_qty)) continue;
		if (await handlerOf(kind).untouched?.({ tx, doc, line, item: itemMap.get(line.item_id)! })) continue;
		Object.assign(line, { qty, bad_qty });
	}
	const units = def.price ? await factorsOf(tx, [...itemMap.values()]) : null;
	const lines: LineInput[] = [];
	for (const [i, { id: _, ...line }] of given.entries()) {
		const item = itemMap.get(line.item_id)!;
		const source = line.source_line_id ? sources.get(line.source_line_id) : undefined;
		const unit = def.price && line.unit ? line.unit : item.unit;
		const ratio =
			source && !line.part_id && def.price
				? { factor: source.line.factor, divisor: source.line.divisor }
				: unit === item.unit
					? { factor: '1', divisor: '1' }
					: units?.get(item.id)!.get(unit);
		if (!ratio)
			throw new AppError(`${i + 1}번 줄: ${item.code}에 등록하지 않은 단위입니다. 단위환산이나 품목별 단위환산에 먼저 등록하세요.`, { unit: '단위환산을 먼저 등록하세요.' });
		lines.push({
			...line,
			seq: i + 1,
			unit: source && !line.part_id && def.price ? source.line.unit : unit,
			...ratio,
			base_qty: '0',
			lot_id: null
		});
	}
	const p: Prepare = { tx, actor, doc, lines, sources, items: itemMap };
	if (def.price) await fillPrices(p, who, def.price, old, pairs);
	else for (const line of lines) Object.assign(line, { price: null, price_kind: null });
	await handlerOf(kind).prepare?.(p);
	for (const [i, line] of lines.entries()) {
		const item = itemMap.get(line.item_id)!;
		const at = `${i + 1}번 줄 ${item.code}: `;
		line.base_qty = fromQty(toBase(toQty(line.qty), line));
		const zeroOk = kind === 'stock_adjust' || kind === 'stock_count' || toQty(line.bad_qty) > 0n;
		if (!zeroOk && toQty(line.base_qty) === 0n) throw new AppError(`${at}수량은 0보다 커야 합니다.`, { qty: '0보다 커야 합니다.' });
		line.amount = line.price != null ? amountOf(line.qty, line.price, formats.amount) : null;
		if (line.lot_no && item.lot_mode === 'none') line.lot_no = '';
	}
	await tx.delete(doc_lines).where(eq(doc_lines.doc_id, doc.id));
	for (let i = 0; i < lines.length; i += 500)
		await tx.insert(doc_lines).values(
			lines.slice(i, i + 500).map((l, j) => ({ ...l, doc_id: doc.id, ...stamps(actor, l, pairs[i + j]) }))
		);
	await audit(tx, actor, {
		table: 'docs',
		rowId: doc.id,
		action: 'save_lines',
		before: old.length ? { lines: old.map(brief) } : null,
		after: { lines: lines.map(brief) }
	});
	return doc;
}

/** 등록 정보는 옛 줄의 것을 이어받고, 수정 정보는 내용이 바뀐 줄만 새로 남긴다. */
function stamps({ userId }: Actor, line: LineInput, pair: Line | undefined) {
	if (!pair) return { created_by: userId, modified_by: userId };
	const { created_by, created_at, modified_by, modified_at } = pair;
	return sameLine(line, pair)
		? { created_by, created_at, modified_by, modified_at }
		: { created_by, created_at, modified_by: userId, modified_at: sql`now()` };
}
/** 줄 순서와 프로그램이 채우는 칸은 비교하지 않는다. 숫자는 10과 10.000000이 같다. */
function sameLine(line: LineInput, pair: Line) {
	const columns = getTableColumns(doc_lines);
	return (Object.keys(line) as (keyof LineInput & keyof Line)[]).every((key) => {
		if (key === 'seq' || key === 'lot_id' || key === 'system_qty') return true;
		const text = (value: unknown) => {
			if (value === null || value === undefined) return '';
			if (columns[key].columnType === 'PgNumeric') return fromQty(toQty(value));
			return typeof value === 'object' ? JSON.stringify(value) : String(value);
		};
		return text(line[key]) === text(pair[key]);
	});
}

const brief = (line: Partial<Line>) =>
	Object.fromEntries(
		Object.entries(line).filter(
			([key, value]) =>
				value !== null && value !== '' && !/^(id|doc_id|version|(created|modified)_(by|at))$/.test(key)
		)
	);

/** 불러온 줄은 원전표의 단가를, 아니면 입력한 단가나 그날 유효한 단가를 쓴다. */
async function fillPrices({ tx, doc, lines, sources }: Prepare, who: Who, direction: 'purchase' | 'sale', old: Line[], pairs: (Line | undefined)[]) {
	const { order } = docKind(doc.kind);
	for (const [i, line] of lines.entries()) {
		if (doc.kind === 'supply_issue') continue; // 사급출고는 prepare에서 정한다.
		const source = line.source_line_id ? sources.get(line.source_line_id) : undefined;
		if (source) {
			line.price = source.line.price;
			line.price_kind = source.line.price_kind;
			continue;
		}
		if (!who.access.price) {
			// 단가를 볼 수 없는 사람이 보낸 단가는 쓰지 않는다.
			const match = (o: Line | undefined) => o?.item_id === line.item_id && o.unit === line.unit;
			const same = match(pairs[i]) ? pairs[i] : old.find(match);
			line.price = same?.price ?? null;
			line.price_kind = same?.price_kind ?? null;
		}
		line.price ??= await priceOn(tx, doc.partner_id!, line.item_id, line.unit, direction, doc.doc_date);
		line.price_kind = order ? (line.price_kind ?? 'final') : 'final';
	}
}

/** 로트번호로 로트를 찾는다. 비어 있으면 null. */
export async function findLot(tx: Tx, item: Item, lot_no: string | null | undefined): Promise<number | null> {
	if (!lot_no || item.lot_mode === 'none') return null;
	const [lot] = await tx
		.select({ id: lots.id })
		.from(lots)
		.where(and(eq(lots.item_id, item.id), eq(lots.lot_no, lot_no)));
	if (!lot) throw fieldError('lot_no', `${item.code}에 로트 ${lot_no}이 없습니다.`);
	return lot.id;
}

async function contextOf(tx: Tx, actor: Actor, doc: Doc): Promise<Context> {
	const lines = await linesOf(tx, doc.id);
	const rows = await tx.select().from(items).where(inArray(items.id, lines.map((l) => l.item_id)));
	return { tx, actor, doc, lines, post: new Posting(tx, doc, actor.userId), items: new Map(rows.map((i) => [i.id, i])) };
}

/** 확정한다. 알릴 내용을 돌려준다. saved는 저장하면서 저절로 확정하는 것이다. */
export async function confirmIn(tx: Tx, who: Who, kind: DocKindId, id: number, version: number | undefined, saved = false): Promise<string> {
	const before = await lockRow(tx, docs, id, version);
	assertKind(before, kind);
	await needConfirm(tx, who, before);
	if (before.status !== 'draft' && before.status !== 'waiting')
		throw new AppError('작성 상태인 전표만 확정할 수 있습니다.');
	const c = await contextOf(tx, who.actor, before);
	const { price } = docKind(kind);
	if (price)
		for (const line of c.lines)
			if (line.price === null && line.supply !== 'free')
				throw new AppError(`${line.seq}번 줄 ${c.items.get(line.item_id)!.code}: 단가가 없습니다.`, { price: '단가를 입력하세요.' });
	const waiting = kind === 'shipment' && before.status === 'draft' && [...c.items.values()].some((i) => i.inspect_ship);
	c.doc = await updateRow(tx, who.actor, docs, before, {
		status: waiting ? 'waiting' : 'confirmed',
		auto_confirmed: saved || !who.access.confirm,
		...(!waiting && { confirmed_by: who.actor.userId, confirmed_at: sql`now()` as never })
	});
	c.post.doc = c.doc;
	const note = await handlerOf(kind).confirm(c);
	await c.post.finish();
	return [note, await adjustedLater(tx, c.doc)].filter(Boolean).join(' ');
}

/** 그 뒤에 확정한 조정이나 실사가 있으면 같은 수량이 두 번 반영될 수 있다. */
async function adjustedLater(tx: Tx, doc: Doc): Promise<string | undefined> {
	const [row] = (await tx.execute(sql`
		select d.no, i.code from stock_ledger l
		join stock_ledger a on a.item_id = l.item_id and a.warehouse_id = l.warehouse_id and a.date >= l.date
		join docs d on d.id = a.doc_id and d.kind in ('stock_adjust', 'stock_count') and d.status = 'confirmed' and d.id <> ${doc.id}
		join items i on i.id = l.item_id
		where l.doc_id = ${doc.id} and l.date < (now() at time zone 'Asia/Seoul')::date limit 1
	`)) as unknown as { no: string; code: string }[];
	return row && `${row.code}는 이 날짜 뒤에 ${row.no}으로 조정했습니다. 이미 조정한 수량과 겹치지 않는지 확인하세요.`;
}

/** 저장하고, 늘 확정하는 전표이거나 자동확정이 켜져 있으면 확정 권한이 없어도 확정한다. */
export async function saveDoc(who: Who, kind: DocKindId, data: Record<string, unknown>) {
	if (!docKind(kind).auto)
		return save(async (tx) => {
			await lockPosting(tx);
			const doc = await storeDoc(tx, who, kind, data);
			return { id: doc.id, no: doc.no, note: await confirmIn(tx, who, kind, doc.id, undefined, true), confirmed: true };
		});
	const doc = await save((tx) => storeDoc(tx, who, kind, data));
	const result = { id: doc.id, no: doc.no, note: '', confirmed: false };
	if (!isAuto(kind, (await loadSettings(db())).auto_confirm)) return result;
	try {
		return { ...result, note: await confirmDoc(who, kind, doc.id, doc.version, true), confirmed: true };
	} catch (problem) {
		if (!(problem instanceof AppError)) throw problem;
		return { ...result, note: `확정하지 못해 작성 상태로 두었습니다. ${problem.message}` };
	}
}

/** 권한을 검사한 화면의 전표인지 확인한다. */
const assertKind = (doc: Doc, kind: DocKindId) => {
	if (doc.kind !== kind) throw new AppError('다른 종류의 전표입니다.', {}, 403);
};

export const confirmDoc = (who: Who, kind: DocKindId, id: number, version: number | undefined, saved = false) =>
	save(async (tx) => {
		await lockPosting(tx);
		return confirmIn(tx, who, kind, id, version, saved);
	});

/** 확정을 취소한다. 수불은 반대 수량을 더해 되돌린다. */
export const cancelDoc = (who: Who, kind: DocKindId, id: number, version: number | undefined) =>
	save(async (tx) => {
		await lockPosting(tx);
		const before = await lockRow(tx, docs, id, version);
		assertKind(before, kind);
		await needConfirm(tx, who, before);
		if (!who.access.confirm && docKind(kind).auto && !before.auto_confirmed)
			throw new AppError('확정 권한이 있는 사람이 확정한 전표입니다. 그 사람에게 취소를 요청하세요.', {}, 403);
		if (before.status !== 'confirmed' && before.status !== 'waiting')
			throw new AppError('확정한 전표만 취소할 수 있습니다.');
		const c = await contextOf(tx, who.actor, before);
		if (c.lines.some((l) => l.closing_id !== null))
			throw new AppError('매입·매출 마감에 들어간 전표입니다. 마감을 먼저 취소하세요.');
		const ids = c.lines.map((l) => l.id);
		const next = (await tx.execute(sql`
			select distinct d.no from docs d join doc_lines l on l.doc_id = d.id
			where d.status in ('waiting', 'confirmed') and l.source_line_id in ${ids}
				and not (d.kind = 'inspection' and ${kind} = 'shipment')
			union
			select distinct d.no from stock_ledger mine join stock_ledger o on o.offset_of = mine.id and o.doc_id <> mine.doc_id
				join docs d on d.id = o.doc_id
			where mine.doc_id = ${id} and o.reverses is null
				and not exists (select 1 from stock_ledger r where r.reverses = o.id)
			limit 6
		`)) as unknown as { no: string }[];
		if (next.length)
			throw new AppError(`이 전표로 만든 전표를 먼저 취소하세요: ${next.map((n) => n.no).join(', ')}`);
		const notes = [await handlerOf(kind).cancel?.(c)];
		c.doc = await updateRow(tx, who.actor, docs, before, { status: 'canceled' });
		await c.post.reverse(kind === 'shipment' ? await lateDay(c) : null);
		await handlerOf(kind).canceled?.(c);
		await c.post.finish();
		notes.push(await adjustedLater(tx, c.doc));
		return notes.filter(Boolean).join(' ');
	});

/**
 * 출하검사를 거친 출고는 검사를 요청한 달을 마감한 뒤에도 취소할 수 있다.
 * 마감한 달의 수불을 대신 되돌릴 날짜를 돌려준다. 마감하기 전에 나간 출고는 취소할 수 없다.
 */
async function lateDay({ tx, doc, lines }: Context): Promise<string | null> {
	const open = await openDay(tx);
	const checking = lines.some((l) => l.request_qty !== null) && !(doc.confirmed_at && open && doc.doc_date < open);
	return checking ? open : null;
}

/** 한 번도 확정하지 않은 전표만 지운다. */
export const removeDoc = (who: Who, kind: DocKindId, id: number, version: number | undefined) =>
	save(async (tx) => {
		const before = await lockRow(tx, docs, id, version);
		assertKind(before, kind);
		own(who, before);
		if (before.status !== 'draft') throw new AppError('확정한 적이 있는 전표는 지울 수 없습니다.');
		await deleteRow(tx, who.actor, docs, before);
	});

/** 잔량이 남은 발주, 수주, 제조오더를 끝내거나 끝냄을 푼다. */
export const closeDoc = (who: Who, kind: DocKindId, id: number, version: number | undefined, closed: boolean) =>
	save(async (tx) => {
		await lockPosting(tx);
		const before = await lockRow(tx, docs, id, version);
		assertKind(before, kind);
		if (!who.access.close) throw new AppError('끝낼 권한이 없습니다.', {}, 403);
		if (!docKind(before.kind).order || before.status !== 'confirmed')
			throw new AppError('확정한 오더만 끝낼 수 있습니다.');
		await updateRow(tx, who.actor, docs, before, { is_closed: closed });
	});

/**
 * 불러온 줄의 잔량을 넘지 않는지 검사한다. 이 전표를 확정 상태로 바꾼 뒤에 부르므로
 * 확정한 전표의 합계만 보면 된다.
 */
export async function checkRemaining(c: Context, { sameKindOnly = true } = {}) {
	const sources = await loadSources(c.tx, c.lines.map((l) => l.source_line_id));
	if (sources.size === 0) return sources;
	const sums = (await c.tx.execute(sql`
		select l.source_line_id::int as id, sum(l.qty)::text as done from doc_lines l join docs d on d.id = l.doc_id
		where l.source_line_id in ${[...sources.keys()]} and d.status in ('waiting', 'confirmed')
			${sameKindOnly ? sql`and d.kind = ${c.doc.kind}` : sql``}
		group by l.source_line_id
	`)) as unknown as { id: number; done: string }[];
	const half = halfStep((await loadFormats(c.tx)).qty);
	for (const { line, doc } of sources.values()) {
		const item = c.items.get(line.item_id) ?? (await c.post.item(line.item_id));
		if (doc.status !== 'confirmed') throw new AppError(`${doc.no}은 확정된 전표가 아닙니다.`);
		if (docKind(doc.kind).order && doc.is_closed) throw new AppError(`${doc.no}은 끝낸 전표입니다. 끝냄을 먼저 푸세요.`);
		if (docKind(c.doc.kind).partner && doc.partner_id !== c.doc.partner_id)
			throw new AppError(`${doc.no}은 다른 거래처의 전표입니다.`);
		if (doc.doc_date > c.doc.doc_date)
			throw new AppError(`${doc.no}의 날짜(${doc.doc_date})보다 빠른 날짜로는 처리할 수 없습니다.`);
		// 불러온 줄은 원전표와 단위가 같으므로 전표 수량으로 비교한다.
		const over = toQty(sums.find((s) => s.id === line.id)?.done) - toQty(line.qty);
		if (over > half)
			throw new AppError(`${doc.no} ${item.code}: 남은 수량보다 ${fromQty(over)} ${line.unit} 많습니다.`, { qty: '잔량을 넘었습니다.' });
	}
	return sources;
}

/** 지금까지 쌓은 수불이 있는 품목인지 */
export const hasLedger = (tx: Tx, item: number) => tx.$count(stock_ledger, eq(stock_ledger.item_id, item));
