import { asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { auditOf, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save, updateRow } from '../crud.ts';
import type { Reader, Tx } from '../db/index.ts';
import { item_units, items, unit_conversions } from '../db/schema.ts';
import { AppError, fieldError } from '../errors.ts';
import { Input } from '../input.ts';
import { lockPosting } from '../stock/post.ts';
import { plain } from './items.ts';
import { loadRefs } from './refs.ts';

/** 품목에 쓸 수 있는 단위와 환산값: 재고 단위, 품목별 단위환산, 단위환산의 차례로 찾는다. */
export async function factorsOf(reader: Reader, list: { id: number; unit: string }[]) {
	const found = new Map(list.map((i) => [i.id, new Map([[i.unit, '1']])]));
	if (list.length === 0) return found;
	const own = await reader.select().from(item_units).where(inArray(item_units.item_id, [...found.keys()])).orderBy(asc(item_units.unit));
	const common = await reader
		.select()
		.from(unit_conversions)
		.where(inArray(unit_conversions.base_unit, [...new Set(list.map((i) => i.unit))]))
		.orderBy(asc(unit_conversions.unit));
	const put = (units: Map<string, string>, unit: string, factor: string) => units.has(unit) || units.set(unit, factor);
	for (const u of own) put(found.get(u.item_id)!, u.unit, u.factor);
	for (const item of list)
		for (const c of common) if (c.base_unit === item.unit) put(found.get(item.id)!, c.unit, c.factor);
	return found;
}

/** 환산을 고친 뒤에도 단가 이력의 단위를 찾을 수 있어야 한다. 환산값이 달라지면 notes에 알린다. */
async function keepPrices<R>(tx: Tx, where: SQL, notes: string[], work: () => Promise<R>): Promise<R> {
	const priced = async () =>
		(await tx.execute(sql`
			select i.code, p.unit, count(*)::int as n, coalesce(
				(select u.factor from item_units u where u.item_id = i.id and u.unit = p.unit),
				(select c.factor from unit_conversions c where c.base_unit = i.unit and c.unit = p.unit))::text as factor
			from prices p join items i on i.id = p.item_id where p.unit <> i.unit and ${where}
			group by i.id, p.unit order by i.code, p.unit
		`)) as unknown as { code: string; unit: string; n: number; factor: string | null }[];
	const before = await priced();
	const result = await work();
	const after = await priced();
	const changed = after.filter((a, i) => before[i].factor !== null && a.factor !== before[i].factor);
	const lost = changed.find((c) => c.factor === null);
	if (lost) throw new AppError(`${lost.code}의 단위 ${lost.unit}: 단가 이력에서 쓰고 있어 바꾸거나 지울 수 없습니다.`);
	if (changed.length)
		notes.push(`환산값이 달라진 단위의 단가가 ${changed.reduce((sum, c) => sum + c.n, 0)}건 있습니다(${changed[0].code} ${changed[0].unit}${changed.length > 1 ? ' 등' : ''}). 단가도 확인하세요.`);
	return result;
}

function readHead(input: Input) {
	const id = input.optionalId('id', '단위환산');
	return { id, version: id ? input.int('version', '버전') : undefined };
}
const readUnit = (input: Input) => ({
	unit: input.text('unit', '단위', { required: true, max: 20 }),
	factor: input.decimal('factor', '환산값', { positive: true }),
	remark: input.text('remark', '비고')
});

// ── 단위환산: 재고 단위가 같은 모든 품목 ─────────────────────────────────────────────

export const listConversions = (reader: Reader) =>
	reader
		.select({
			id: unit_conversions.id,
			version: unit_conversions.version,
			unit: unit_conversions.unit,
			factor: plain(unit_conversions.factor),
			base_unit: unit_conversions.base_unit,
			item_count: sql<number>`(select count(*)::int from items i where i.unit = "unit_conversions"."base_unit"
				and not exists (select 1 from item_units u where u.item_id = i.id and u.unit = "unit_conversions"."unit"))`,
			remark: unit_conversions.remark,
			audit: auditOf('unit_conversions')
		})
		.from(unit_conversions)
		.orderBy(asc(unit_conversions.base_unit), asc(unit_conversions.unit));

/** 품목에 등록된 재고 단위 */
export const baseUnits = async (reader: Reader) =>
	(await reader.selectDistinct({ unit: items.unit }).from(items).orderBy(asc(items.unit))).map((r) => r.unit);

const pairOf = (c: { unit: string; base_unit: string }) => sql`(p.unit = ${c.unit} and i.unit = ${c.base_unit})`;

export function saveConversion(actor: Actor, data: Record<string, unknown>, notes: string[] = []) {
	const input = new Input(data);
	const { id, version } = readHead(input);
	const row = { ...readUnit(input), base_unit: input.text('base_unit', '재고 단위', { required: true, max: 20 }) };
	if (row.unit && row.unit === row.base_unit) input.fail('unit', '재고 단위와 다른 단위를 입력하세요.');
	input.done();
	return save(async (tx) => {
		await lockPosting(tx);
		const before = id ? await lockRow(tx, unit_conversions, id, version) : null;
		if (row.base_unit !== before?.base_unit && !(await tx.$count(items, eq(items.unit, row.base_unit))))
			throw fieldError('base_unit', `재고 단위가 ${row.base_unit}인 품목이 없습니다.`);
		const saved = await keepPrices(tx, before ? sql`(${pairOf(before)} or ${pairOf(row)})` : pairOf(row), notes, () =>
			before ? updateRow(tx, actor, unit_conversions, before, row) : insertRow(tx, actor, unit_conversions, row)
		);
		const [back] = (await tx.execute(sql`
			select trim_scale(factor)::text as factor from unit_conversions
			where unit = ${row.base_unit} and base_unit = ${row.unit} and abs(factor * ${row.factor}::numeric - 1) > 0.001
		`)) as unknown as { factor: string }[];
		if (back) notes.push(`거꾸로 등록한 환산과 맞지 않습니다: 1 ${row.base_unit} = ${back.factor} ${row.unit}. 둘 중 하나를 확인하세요.`);
		return saved.id;
	});
}

export function removeConversion(actor: Actor, data: Record<string, unknown>, notes: string[] = []) {
	const input = new Input(data);
	const [id, version] = [input.id('id', '단위환산'), input.int('version', '버전')];
	input.done();
	return save(async (tx) => {
		await lockPosting(tx);
		const before = await lockRow(tx, unit_conversions, id, version);
		await keepPrices(tx, pairOf(before), notes, () => deleteRow(tx, actor, unit_conversions, before));
	});
}

// ── 품목별 단위환산 ─────────────────────────────────────────────

export const listItemUnits = (reader: Reader) =>
	reader
		.select({
			id: item_units.id,
			version: item_units.version,
			item_id: item_units.item_id,
			item_code: items.code,
			item_name: items.name,
			unit: item_units.unit,
			factor: plain(item_units.factor),
			base_unit: items.unit,
			remark: item_units.remark,
			audit: auditOf('item_units')
		})
		.from(item_units)
		.innerJoin(items, eq(items.id, item_units.item_id))
		.orderBy(asc(items.code), asc(item_units.unit));

const itemIs = (id: number) => sql`p.item_id = ${id}`;

export function readItemUnit(data: Record<string, unknown>) {
	const input = new Input(data);
	const line = { ...readHead(input), item_id: input.id('item_id', '품목'), fields: readUnit(input) };
	input.done();
	return line;
}

/** 엑셀 가져오기도 이 함수를 쓴다. 부르기 전에 lockPosting을 잡는다. */
export async function storeItemUnit(tx: Tx, actor: Actor, { id, version, item_id, fields }: ReturnType<typeof readItemUnit>, notes: string[] = []) {
	const before = id ? await lockRow(tx, item_units, id, version) : null;
	const itemId = before?.item_id ?? item_id;
	const item = (await loadRefs(tx, items, [itemId], before ? [itemId] : [])).get(itemId)!;
	if (fields.unit === item.unit) throw fieldError('unit', '재고 단위와 같은 단위는 환산값을 등록할 수 없습니다.');
	const row = await keepPrices(tx, itemIs(itemId), notes, () =>
		before ? updateRow(tx, actor, item_units, before, fields) : insertRow(tx, actor, item_units, { item_id, ...fields })
	);
	return row.id;
}

export function saveItemUnit(actor: Actor, data: Record<string, unknown>, notes: string[] = []) {
	const line = readItemUnit(data);
	return save(async (tx) => {
		await lockPosting(tx);
		return storeItemUnit(tx, actor, line, notes);
	});
}

export function removeItemUnit(actor: Actor, data: Record<string, unknown>, notes: string[] = []) {
	const input = new Input(data);
	const [id, version] = [input.id('id', '단위환산'), input.int('version', '버전')];
	input.done();
	return save(async (tx) => {
		await lockPosting(tx);
		const before = await lockRow(tx, item_units, id, version);
		await keepPrices(tx, itemIs(before.item_id), notes, () => deleteRow(tx, actor, item_units, before));
	});
}
