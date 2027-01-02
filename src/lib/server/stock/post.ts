import { and, eq, inArray, sql } from 'drizzle-orm';
import { abs, divide, fromQty, halfStep, min, toQty } from '../../qty.ts';
import { labelOf, STOCK_STATE } from '../../columns.ts';
import type { Reader, Tx } from '../db/index.ts';
import { docs, items, lots, stock_ledger, warehouses } from '../db/schema.ts';
import { AppError, fieldError } from '../errors.ts';
import { loadFormats } from '../settings.ts';

export type State = 'ok' | 'wait' | 'bad' | 'hold';
export type Item = typeof items.$inferSelect;
export type Doc = typeof docs.$inferSelect;
export type Move = {
	line_id: number | null;
	item_id: number;
	warehouse_id: number;
	state: State;
	lot_id: number | null;
	qty: bigint;
	offset_of?: number | null;
};
type Ledger = typeof stock_ledger.$inferSelect;
/** 나누어떨어지지 않는 환산(1 DOZEN = 12 EA)을 전표에 쓴 품목. loose는 끝수로 보는 가장 큰 차이 */
type Grain = { divisors: bigint[]; loose: bigint };
/** 나눗셈에서 생기는 끝수 */
const TINY = 20n;
const MILLION = 10n ** 6n;

/** 확정, 취소, 마감처럼 재고나 잔량을 읽고 바꾸는 일은 모두 이 잠금으로 차례를 지킨다. */
export const lockPosting = (tx: Tx) =>
	tx.execute(sql`select pg_advisory_xact_lock(hashtext('makeerp.posting'))`);

/** 마지막으로 마감한 달의 다음 날. 마감한 달이 없으면 null */
export async function openDay(reader: Reader): Promise<string | null> {
	const [row] = (await reader.execute(
		sql`select (max(month) + interval '1 month')::date::text as day from stock_closings`
	)) as unknown as { day: string | null }[];
	return row.day;
}

const active = sql`${stock_ledger.reverses} is null and not exists (
	select 1 from stock_ledger r where r.reverses = ${stock_ledger.id})`;

/** 로트별 날짜와 그날까지의 잔량 */
type Series = { date: string; balance: bigint }[];

/** 합격한 뒤 출고를 기다리는 수량(stock_kept)은 그 출고의 몫이라 없는 것으로 본다. */
const FREE = sql`id not in (select id from stock_kept)`;

async function loadSeries(tx: Tx, item: number, warehouse: number, state: State) {
	const rows = (await tx.execute(sql`
		select lot_id, date::text as date, sum(sum(qty)) over (partition by lot_id order by date)::text as balance
		from stock_ledger where item_id = ${item} and warehouse_id = ${warehouse} and state = ${state} and ${FREE}
		group by lot_id, date order by lot_id, date
	`)) as unknown as { lot_id: string | null; date: string; balance: string }[];
	const result = new Map<number | null, Series>();
	for (const row of rows) {
		const lot = row.lot_id === null ? null : Number(row.lot_id);
		if (!result.has(lot)) result.set(lot, []);
		result.get(lot)!.push({ date: row.date, balance: toQty(row.balance) });
	}
	return result;
}

/** 그날부터 앞으로의 날짜별 잔량 가운데 가장 적은 값 */
function usable(series: Series | undefined, date: string): bigint {
	let now = 0n;
	let least: bigint | null = null;
	for (const point of series ?? [])
		if (point.date <= date) now = point.balance;
		else least = least === null ? point.balance : min(least, point.balance);
	return least === null ? now : min(now, least);
}

const lotsOf = (tx: Tx, ids: number[]) =>
	ids.length
		? tx
				.select()
				.from(lots)
				.where(inArray(lots.id, ids))
				.orderBy(lots.made_date, lots.lot_no, lots.id)
		: Promise.resolve([]);

/** 전표 하나가 쌓는 수불을 모아 처리한다. 마지막에 finish()를 반드시 부른다. */
export class Posting {
	tx: Tx;
	doc: Doc;
	userId: number | null;
	/** 바뀐 품목과 창고, 그중 가장 이른 날짜 */
	#touched = new Map<string, { item: number; warehouse: number; date: string }>();
	#items = new Map<number, Item>();
	#grains = new Map<number, Grain | null>();
	#half: bigint | undefined;
	/** 재고 단위가 아닌 단위로 입력한 이 전표의 줄과 그 품목 */
	#converted: Map<number, number> | undefined;

	constructor(tx: Tx, doc: Doc, userId: number | null) {
		this.tx = tx;
		this.doc = doc;
		this.userId = userId;
	}

	async item(id: number): Promise<Item> {
		if (!this.#items.has(id)) {
			const [row] = await this.tx.select().from(items).where(eq(items.id, id));
			this.#items.set(id, row);
		}
		return this.#items.get(id)!;
	}

	async #grain(itemId: number): Promise<Grain | null> {
		if (!this.#grains.has(itemId)) {
			const rows = (await this.tx.execute(sql`
				select distinct divisor::text as divisor from doc_lines where item_id = ${itemId} and mod(1000000, divisor) <> 0 order by 1
			`)) as unknown as { divisor: string }[];
			const divisors = rows.map((r) => toQty(r.divisor));
			const most = divisors.reduce((a, b) => (a > b ? a : b), 0n);
			this.#grains.set(itemId, rows.length ? { divisors, loose: min(await this.#display(), (MILLION * MILLION) / most / 4n) } : null);
		}
		return this.#grains.get(itemId)!;
	}
	async #display() {
		return (this.#half ??= halfStep((await loadFormats(this.tx)).qty));
	}

	/** 환산에서 생긴 끝수로 볼 차이. 나누어떨어지는 품목은 0이다. */
	async looseOf(itemId: number): Promise<bigint> {
		return (await this.#grain(itemId))?.loose ?? 0n;
	}

	/** 입력한 수량과 재고가 이만큼 다르면 같은 것으로 본다. 재고 단위로 입력한 줄은 화면에 보이는 값끼리 비교한다. */
	async #slack(itemId: number, lineId: number | null): Promise<bigint> {
		return (await this.#isConverted(itemId, lineId)) ? this.looseOf(itemId) : this.#display();
	}

	async #isConverted(itemId: number, lineId: number | null) {
		if (!this.#converted) {
			const rows = (await this.tx.execute(
				sql`select id::int as id, item_id::int as item from doc_lines where doc_id = ${this.doc.id} and factor <> divisor`
			)) as unknown as { id: number; item: number }[];
			this.#converted = new Map(rows.map((r) => [r.id, r.item]));
		}
		return lineId !== null && this.#converted.get(lineId) === itemId;
	}

	/**
	 * 잔량이 전표 단위의 배수에서 끝수만큼 벗어났으면 그 배수를 돌려준다.
	 * 재고 단위로 입력한 수량(0.17 DOZEN)은 이미 반올림한 값이므로 가까운 정수 배수(2 EA)를 먼저 찾는다.
	 */
	#settled({ divisors, loose }: Grain, balance: bigint, converted: boolean): bigint {
		const steps = [[1n, TINY], [10n, TINY], [100n, TINY]];
		for (const [times, limit] of converted ? [...steps, [1n, loose]] : [[1n, loose], ...steps])
			for (const d of divisors) {
				const near = divide(divide(balance * d * times, MILLION * MILLION) * MILLION * MILLION, d * times);
				if (abs(near - balance) <= min(limit, loose)) return near;
			}
		return balance;
	}

	#touch(item: number, warehouse: number, date: string) {
		const key = `${item}/${warehouse}`;
		const old = this.#touched.get(key);
		if (!old || date < old.date) this.#touched.set(key, { item, warehouse, date });
	}

	/**
	 * 수불을 쌓는다. 나누어떨어지지 않는 환산을 쓰는 품목은 쌓은 뒤의 가용과 불량이 전표 단위의 배수가 되게 끝수를 맞춘다.
	 * exact이면(출하검사처럼 들어온 만큼 나가야 하는 수불) 그대로 쌓는다.
	 */
	async add(moves: Move[], date = this.doc.doc_date, { exact = false } = {}) {
		const rows: Move[] = [];
		const balances = new Map<string, bigint>();
		for (const m of moves) {
			const grain = m.qty === 0n || exact || m.offset_of || !['ok', 'bad'].includes(m.state) ? null : await this.#grain(m.item_id);
			if (!grain || (m.lot_id === null && (await this.item(m.item_id)).lot_mode !== 'none')) {
				if (m.qty !== 0n) rows.push(m);
				continue;
			}
			const key = `${m.item_id}/${m.warehouse_id}/${m.state}/${m.lot_id}`;
			const before = balances.get(key) ?? (await this.#balance(m));
			const after = this.#settled(grain, before + m.qty, await this.#isConverted(m.item_id, m.line_id));
			balances.set(key, after);
			if (after !== before) rows.push({ ...m, qty: after - before });
		}
		if (rows.length === 0) return;
		for (let i = 0; i < rows.length; i += 1000)
			await this.tx.insert(stock_ledger).values(
				rows.slice(i, i + 1000).map((m) => ({
					...m,
					qty: fromQty(m.qty),
					date,
					doc_id: this.doc.id,
					created_by: this.userId
				}))
			);
		for (const m of rows) this.#touch(m.item_id, m.warehouse_id, date);
	}

	async #balance({ item_id, warehouse_id, state, lot_id }: Move) {
		const [row] = (await this.tx.execute(sql`
			select qty::text as qty from stock
			where item_id = ${item_id} and warehouse_id = ${warehouse_id} and state = ${state} and lot_id is not distinct from ${lot_id}
		`)) as unknown as { qty: string }[];
		return toQty(row?.qty);
	}

	/** 이만큼 뺄 때 재고와의 차이가 끝수이면 재고를 모두 뺀다. */
	async whole(move: Omit<Move, 'qty'>, qty: bigint): Promise<bigint> {
		const all = usable((await loadSeries(this.tx, move.item_id, move.warehouse_id, move.state)).get(move.lot_id), this.doc.doc_date);
		return all > 0n && abs(all - qty) <= (await this.#slack(move.item_id, move.line_id)) ? all : qty;
	}

	/**
	 * 차감할 수량을 로트로 나눈다. 모자라면 마이너스를 허용한 가용 재고만 로트 미지정으로 나눈다.
	 * exact이면(받는 쪽 로트를 알아야 하는 이동) 있는 로트만 쓴다.
	 */
	async allocate(
		itemId: number,
		warehouse_id: number,
		qty: bigint,
		{ line = null, state = 'ok', prefer = null, exact = false }: { line?: number | null; state?: State; prefer?: number | null; exact?: boolean } = {}
	): Promise<{ lot_id: number | null; qty: bigint }[]> {
		const item = await this.item(itemId);
		if (item.lot_mode === 'none')
			return [{ lot_id: null, qty: await this.whole({ line_id: line, item_id: itemId, warehouse_id, state, lot_id: null }, qty) }];
		const slack = await this.#slack(itemId, line);
		const date = this.doc.doc_date;
		const series = await loadSeries(this.tx, itemId, warehouse_id, state);
		const known = await lotsOf(this.tx, [...series.keys()].filter((id) => id !== null));
		const order = [
			...known.filter((l) => l.id === prefer),
			...known.filter((l) => l.id !== prefer && (state !== 'ok' || !l.expiry || l.expiry >= date))
		];
		const result: { lot_id: number | null; qty: bigint }[] = [];
		let left = qty;
		for (const lot of order) {
			const free = usable(series.get(lot.id), date);
			if (left <= 0n) break;
			if (free <= 0n) continue;
			const all = abs(free - left) <= slack;
			result.push({ lot_id: lot.id, qty: all ? free : min(left, free) });
			left = all ? 0n : left - min(left, free);
			if (left <= slack) left = 0n;
		}
		if (left > 0n) {
			if (exact || state !== 'ok' || !item.allow_negative) {
				const expired = known.some((l) => l.expiry && l.expiry < date && usable(series.get(l.id), date) > 0n);
				throw new AppError(
					`${item.code} ${item.name}: ${await this.#warehouse(warehouse_id)}에 쓸 수 있는 ${labelOf(STOCK_STATE, state)} 로트가 ${fromQty(left)} ${item.unit} 모자랍니다.${expired && state === 'ok' ? ' 유효기한이 지난 로트는 직접 골라야 쓸 수 있습니다.' : ''}${await this.#kept(itemId, warehouse_id)}`
				);
			}
			result.push({ lot_id: null, qty: left });
		}
		return result;
	}

	/** 현재고에는 보이지만 쓸 수 없는 수량이 있으면 그 까닭 */
	async #kept(item: number, warehouse: number) {
		const [row] = (await this.tx.execute(
			sql`select trim_scale(sum(qty))::text as qty from stock_kept where item_id = ${item} and warehouse_id = ${warehouse} having sum(qty) > 0`
		)) as unknown as { qty: string }[];
		return row ? ` 출하검사에 합격해 출고를 기다리는 ${row.qty}은 다른 전표에 쓸 수 없습니다.` : '';
	}

	async #warehouse(id: number) {
		const [row] = await this.tx.select({ name: warehouses.name }).from(warehouses).where(eq(warehouses.id, id));
		return row.name;
	}

	/** 재고가 생길 때 품목 설정에 맞는 로트를 만들거나 찾는다. */
	async makeLot(itemId: number, given: { lot_no?: string | null; expiry?: string | null } = {}) {
		const item = await this.item(itemId);
		if (item.lot_mode === 'none') return { lot_id: null, lot_no: '', expiry: null };
		const date = this.doc.doc_date;
		let lot_no = given.lot_no?.trim() ?? '';
		if (!lot_no) {
			if (item.lot_mode === 'manual')
				throw fieldError('lot_no', `${item.code} ${item.name}: 로트번호를 입력하세요.`);
			const digits = date.replaceAll('-', '');
			const day = item.lot_date_format === 'YYMMDD' ? digits.slice(2) : digits;
			lot_no = item.lot_use_seq ? `${day}-${await this.#nextSeq(itemId, day)}` : day;
		}
		let expiry = given.expiry || null;
		if (!expiry && item.shelf_days) {
			const end = new Date(`${date}T00:00:00Z`);
			end.setUTCDate(end.getUTCDate() + item.shelf_days);
			expiry = end.toISOString().slice(0, 10);
		}
		const [lot] = await this.tx
			.insert(lots)
			.values({ item_id: itemId, lot_no, made_date: date, expiry })
			.onConflictDoUpdate({
				target: [lots.item_id, lots.lot_no],
				set: { made_date: sql`least(${lots.made_date}, excluded.made_date)` }
			})
			.returning();
		return { lot_id: lot.id, lot_no, expiry };
	}

	async #nextSeq(itemId: number, day: string): Promise<string> {
		const [row] = await this.tx
			.select({ last: sql<number>`coalesce(max(substring(${lots.lot_no} from '-(\\d{3,9})$')::int), 0)` })
			.from(lots)
			.where(and(eq(lots.item_id, itemId), sql`${lots.lot_no} ~ ${`^${day}-\\d{3,9}$`}`));
		return String(row.last + 1).padStart(3, '0');
	}

	/** 아직 메우지 않은 미지정 차감. 차감한 차례대로 준다. */
	async openShortages(item: number, warehouse: number, until = '9999-12-31') {
		const tiny = min(TINY, await this.looseOf(item));
		const rows = (await this.tx.execute(sql`
			select l.id, l.date::text as date, l.doc_id, l.line_id, (-l.qty - coalesce((
				select sum(o.qty) from stock_ledger o where o.offset_of = l.id and o.lot_id is null
					and o.reverses is null and not exists (select 1 from stock_ledger r where r.reverses = o.id)
			), 0))::text as qty
			from stock_ledger l
			where l.item_id = ${item} and l.warehouse_id = ${warehouse} and l.state = 'ok' and l.lot_id is null
				and l.qty < 0 and l.reverses is null and l.offset_of is null and l.date <= ${until}
				and not exists (select 1 from stock_ledger r where r.reverses = l.id)
			order by l.date, l.id
		`)) as unknown as { id: string; date: string; doc_id: string; line_id: string | null; qty: string }[];
		return rows
			.map((r) => ({
				id: Number(r.id),
				date: r.date,
				doc_id: Number(r.doc_id),
				line_id: r.line_id === null ? null : Number(r.line_id),
				qty: toQty(r.qty)
			}))
			.filter((r) => r.qty > tiny);
	}

	/** 미지정 차감에 붙는 수불(미지정 조정, 외주 반품의 되돌림)을 쌓고 남은 수량을 돌려준다. */
	async fillShortages(itemId: number, warehouse: number, qty: bigint, line_id: number, only?: number[]) {
		await this.undoOffsets(itemId, warehouse, this.doc.doc_date);
		let left = qty;
		for (const open of await this.openShortages(itemId, warehouse, this.doc.doc_date)) {
			if (left === 0n) break;
			if (only && !only.includes(open.id)) continue;
			const take = min(left, open.qty);
			await this.add([
				{ line_id, item_id: itemId, warehouse_id: warehouse, state: 'ok', lot_id: null, qty: take, offset_of: open.id }
			]);
			left -= take;
		}
		return left;
	}

	async #reverseRows(given: Ledger[], late: string | null = null) {
		const rows = given.map((r) => (late && r.date < late ? { ...r, date: late } : r));
		if (rows.length === 0) return;
		for (let i = 0; i < rows.length; i += 1000)
			await this.tx.insert(stock_ledger).values(
				rows.slice(i, i + 1000).map(({ id, created_at: _, qty, ...row }) => ({
					...row,
					qty: fromQty(-toQty(qty)),
					reverses: id,
					created_by: this.userId
				}))
			);
		for (const r of rows) this.#touch(r.item_id, r.warehouse_id, r.date);
	}

	/** 이 날짜보다 뒤에 한 상계를 되돌린다. finish()가 차감한 차례대로 다시 메운다. */
	async undoOffsets(item: number, warehouse: number, after: string, lot?: number) {
		await this.#reverseRows(
			await this.tx
				.select()
				.from(stock_ledger)
				.where(
					and(
						eq(stock_ledger.item_id, item),
						eq(stock_ledger.warehouse_id, warehouse),
						sql`${stock_ledger.offset_lot_id} is not null and ${stock_ledger.date} > ${after}`,
						lot ? eq(stock_ledger.offset_lot_id, lot) : undefined,
						active
					)
				)
		);
	}

	/** 전표의 수불을 되돌린다. 모자라게 된 로트는 최근 상계부터 필요한 만큼 되돌린다. late보다 앞선 수불은 그날 되돌린다. */
	async reverse(late: string | null = null) {
		const mine = await this.tx
			.select()
			.from(stock_ledger)
			.where(and(eq(stock_ledger.doc_id, this.doc.id), active))
			.orderBy(stock_ledger.id);
		await this.#reverseRows(mine, late);
		const grown = new Map(
			mine
				.filter((r) => r.state === 'ok' && r.lot_id !== null && Number(r.qty) > 0)
				.map((r) => [`${r.item_id}/${r.warehouse_id}/${r.lot_id}`, r])
		);
		for (const { item_id, warehouse_id, lot_id } of grown.values())
			for (;;) {
				const series = (await loadSeries(this.tx, item_id, warehouse_id, 'ok')).get(lot_id);
				if (!series?.some((p) => p.balance < 0n)) break;
				const [last] = await this.tx
					.select()
					.from(stock_ledger)
					.where(
						and(
							eq(stock_ledger.item_id, item_id),
							eq(stock_ledger.warehouse_id, warehouse_id),
							eq(stock_ledger.offset_lot_id, lot_id!),
							active
						)
					)
					.orderBy(sql`${stock_ledger.date} desc, ${stock_ledger.id} desc`)
					.limit(1);
				if (!last) break; // 직접 쓴 전표가 있다. finish()의 검사가 막는다.
				await this.#reverseRows(
					await this.tx
						.select()
						.from(stock_ledger)
						.where(
							and(
								eq(stock_ledger.offset_of, last.offset_of!),
								eq(stock_ledger.offset_lot_id, lot_id!),
								active
							)
						)
				);
			}
	}

	/** 미지정으로 차감한 수량을 있는 로트로 메운다. */
	async #settle(itemId: number, warehouse: number, date: string) {
		const item = await this.item(itemId);
		if (item.lot_mode === 'none') return;
		await this.undoOffsets(itemId, warehouse, date);
		const open = await this.openShortages(itemId, warehouse);
		if (open.length === 0) return;
		const series = await loadSeries(this.tx, itemId, warehouse, 'ok');
		const known = await lotsOf(this.tx, [...series.keys()].filter((id) => id !== null));
		for (const short of open) {
			let left = short.qty;
			for (const lot of known) {
				if (left === 0n) break;
				if (lot.expiry && lot.expiry < short.date) continue;
				const points = series.get(lot.id)!;
				const day = [short.date, ...points.map((p) => p.date).filter((d) => d > short.date)].find(
					(d) => usable(points, d) > 0n
				);
				if (!day) continue;
				const take = min(left, usable(points, day));
				left -= take;
				const row = {
					date: day,
					item_id: itemId,
					warehouse_id: warehouse,
					state: 'ok',
					doc_id: short.doc_id,
					line_id: short.line_id,
					offset_of: short.id,
					offset_lot_id: lot.id,
					created_by: this.userId
				};
				await this.tx.insert(stock_ledger).values([
					{ ...row, lot_id: null, qty: fromQty(take) },
					{ ...row, lot_id: lot.id, qty: fromQty(-take) }
				]);
				// 읽어 둔 잔량에도 반영한다.
				if (!points.some((p) => p.date === day)) {
					const before = points.filter((p) => p.date < day).at(-1)?.balance ?? 0n;
					points.push({ date: day, balance: before });
					points.sort((a, b) => (a.date < b.date ? -1 : 1));
				}
				for (const p of points) if (p.date >= day) p.balance -= take;
			}
		}
	}

	/** 취소하거나 상계한 뒤 끝수만 남은 재고를 0으로 만든다. */
	async #sweep(item_id: number, warehouse_id: number, date: string) {
		const tiny = min(TINY, await this.looseOf(item_id));
		if (tiny === 0n) return;
		const rows = (await this.tx.execute(sql`
			select s.state, s.lot_id::int as lot_id, s.qty::text as qty, greatest(${date}::date,
				(select max(g.date) from stock_ledger g where g.doc_id = ${this.doc.id} and g.item_id = s.item_id and g.warehouse_id = s.warehouse_id))::text as date
			from stock s where s.item_id = ${item_id} and s.warehouse_id = ${warehouse_id} and s.state in ('ok', 'bad') and s.qty <> 0 and abs(s.qty) <= ${fromQty(tiny)}
		`)) as unknown as { state: State; lot_id: number | null; qty: string; date: string }[];
		for (const r of rows)
			await this.add([{ line_id: null, item_id, warehouse_id, state: r.state, lot_id: r.lot_id, qty: -toQty(r.qty) }], r.date, { exact: true });
	}

	/** 상계하고, 하루라도 0보다 작은 재고가 생겼는지 검사한다. */
	async finish() {
		for (const { item, warehouse, date } of [...this.#touched.values()]) await this.#settle(item, warehouse, date);
		for (const { item, warehouse, date } of [...this.#touched.values()]) await this.#sweep(item, warehouse, date);
		const problems: string[] = [];
		for (const { item, warehouse, date } of this.#touched.values()) {
			const rows = (await this.tx.execute(sql`
				select distinct on (b.state, b.lot_id) b.state, l.lot_no, b.date::text as date, trim_scale(-b.balance)::text as short
				from (
					select state, lot_id, date, sum(sum(qty)) over (partition by state, lot_id order by date) as balance
					from stock_ledger where item_id = ${item} and warehouse_id = ${warehouse} and ${FREE}
					group by state, lot_id, date
				) b left join lots l on l.id = b.lot_id join items i on i.id = ${item}
				where b.balance < ${fromQty(-min(TINY, await this.looseOf(item)))} and b.date >= ${date} and not (b.state = 'ok' and b.lot_id is null and i.allow_negative)
				order by b.state, b.lot_id, b.balance
			`)) as unknown as { state: string; lot_no: string | null; date: string; short: string }[];
			const info = await this.item(item);
			for (const row of rows)
				problems.push(
					`${info.code} ${info.name}: ${await this.#warehouse(warehouse)}의 ${labelOf(STOCK_STATE, row.state)} 재고${row.lot_no ? `(로트 ${row.lot_no})` : ''}가 ${row.date}에 ${row.short} ${info.unit} 모자랍니다.${row.state === 'ok' ? await this.#kept(item, warehouse) : ''}`
				);
		}
		if (problems.length)
			throw new AppError(
				problems.slice(0, 5).join(' ') + (problems.length > 5 ? ` 그 밖에 ${problems.length - 5}건이 더 있습니다.` : '')
			);
		await this.#refreshExpiry();
	}

	/** 로트의 유효기한은 그 로트로 확정된 입고·실적 줄 가운데 가장 이른 날짜다. */
	async #refreshExpiry() {
		await this.tx.execute(sql`
			update lots set expiry = e.expiry from (
				select d.lot_id, min(d.expiry) as expiry from doc_lines d join docs h on h.id = d.doc_id
				where h.status = 'confirmed' and d.expiry is not null
					and d.lot_id in (select lot_id from doc_lines where doc_id = ${this.doc.id} and expiry is not null)
				group by d.lot_id
			) e where e.lot_id = lots.id and lots.expiry is distinct from e.expiry
		`);
	}

	/** 줄마다 로트별 순 증감. 반품할 로트와 남은 출하대기를 찾을 때 쓴다. */
	async netOf(lineIds: number[], state: State, item?: number) {
		if (lineIds.length === 0) return [];
		const rows = (await this.tx.execute(sql`
			select warehouse_id, lot_id, sum(qty)::text as qty, max(id) as last
			from stock_ledger where line_id in ${lineIds} and state = ${state}
				${item ? sql`and item_id = ${item}` : sql``}
			group by warehouse_id, lot_id having sum(qty) <> 0 order by max(id) desc
		`)) as unknown as { warehouse_id: string; lot_id: string | null; qty: string }[];
		return rows.map((r) => ({
			warehouse_id: Number(r.warehouse_id),
			lot_id: r.lot_id === null ? null : Number(r.lot_id),
			qty: toQty(r.qty)
		}));
	}
}
