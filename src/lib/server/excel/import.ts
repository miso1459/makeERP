import { sql } from 'drizzle-orm';
import readXlsxFile from 'read-excel-file/node';
import { SHEETS, type SheetSpec } from '../../excel-sheets.ts';
import type { ScreenId } from '../../screens.ts';
import type { Actor } from '../audit.ts';
import { db, type Tx } from '../db/index.ts';
import { items, standard_routings, warehouses } from '../db/schema.ts';
import { confirmIn, storeDoc, type Who } from '../docs/core.ts';
import { lockPosting } from '../stock/post.ts';
import { AppError, fieldError, translateDbError } from '../errors.ts';
import { insertItem, readItem } from '../master/items.ts';
import { readItemUnit, storeItemUnit } from '../master/units.ts';
import { readPartner, storePartner } from '../master/partners.ts';
import { readBomLine, storeBom } from '../master/bom.ts';

export const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 5000;
const MAX_ERRORS = 300;

export type ImportError = { sheet: string; row: number; column: string; message: string };
type SheetRow = { row: number; values: Record<string, unknown>; bad: boolean };
export type Parsed = { spec: SheetSpec; rows: SheetRow[] }[];

/** 파일을 읽어 시트마다 입력 값으로 바꾼다. 양식이 다르면 어디가 다른지 알린다. */
export async function parseWorkbook(file: Buffer): Promise<{ sheets: Parsed; errors: ImportError[] }> {
	let book: { sheet: string; data: unknown[][] }[];
	try {
		// 숫자도 글자로 읽어 소수 오차가 생기지 않게 한다.
		book = (await readXlsxFile(file, { parseNumber: (text: string) => text })) as typeof book;
	} catch {
		throw new AppError('엑셀 파일(.xlsx)을 읽을 수 없습니다. 양식을 내려받아 다시 저장해 보세요.');
	}
	const errors: ImportError[] = [];
	const sheets: Parsed = [];
	for (const spec of SHEETS) {
		const found = book.filter((s) => [spec.name, ...(spec.aliases ?? [])].includes(s.sheet.trim()) && s.data.length > 0);
		if (found.length > 1)
			errors.push({ sheet: spec.name, row: 1, column: '', message: `같은 시트가 두 개 있습니다: ${found.map((s) => s.sheet.trim()).join(', ')}. 하나로 합치세요.` });
		const [sheet] = found;
		if (!sheet || found.length > 1) continue;
		const header = sheet.data[0].map((cell) => String(cell ?? '').trim());
		const missing = spec.columns.filter((c) => !c.optional && !header.includes(c.header));
		for (const col of missing)
			errors.push({ sheet: spec.name, row: 1, column: col.header, message: '열이 없습니다. 양식의 열 이름을 그대로 두세요.' });
		const filled = sheet.data
			.slice(1)
			.map((cells, i) => ({ cells, row: i + 2 }))
			.filter(({ cells }) => cells.some((cell) => String(cell ?? '').trim() !== ''));
		if (filled.length > MAX_ROWS)
			errors.push({ sheet: spec.name, row: 1, column: '', message: `시트마다 ${MAX_ROWS.toLocaleString()}행까지 가져올 수 있습니다.` });
		if (missing.length > 0 || filled.length > MAX_ROWS || filled.length === 0) continue;

		const rows = filled.map(({ cells, row }) => {
			const values: Record<string, unknown> = { is_active: true };
			let bad = false;
			for (const col of spec.columns) {
				const text = cellText(cells[header.indexOf(col.header)]);
				if (!text) values[col.field] = col.empty ?? '';
				else if (col.choices) {
					const choice = col.choices.find((c) => c.label === text);
					if (!choice) {
						bad = true;
						errors.push({
							sheet: spec.name,
							row,
							column: col.header,
							message: `"${text}"은 쓸 수 없습니다. ${col.choices.map((c) => c.label).join(', ')} 중에서 입력하세요.`
						});
					}
					values[col.field] = choice?.value ?? '';
				} else values[col.field] = text;
			}
			return { row, values, bad };
		});
		sheets.push({ spec, rows });
	}
	if (sheets.length === 0 && errors.length === 0)
		throw new AppError('가져올 내용이 없습니다. 양식의 시트 이름을 바꾸지 않았는지 확인하세요.');
	return { sheets, errors };
}

const cellText = (cell: unknown) =>
	cell instanceof Date ? cell.toISOString().slice(0, 10) : String(cell ?? '').trim();

/** 전표의 줄 번호는 엑셀의 행과 다르므로 뺀다. */
const withoutLine = (message: string) => message.replace(/^\d+번 줄[: ]*/, '');

class Rollback extends Error {}

/**
 * 모든 행을 화면과 같은 함수로 저장해 보고, 오류가 하나라도 있으면 전부 되돌린다.
 * 행마다 저장점을 두어 한 번에 모든 오류를 찾는다.
 */
export async function importWorkbook(
	actor: Actor,
	file: Buffer,
	canWrite: (screen: ScreenId) => boolean
): Promise<{ errors: ImportError[]; counts: Record<string, number> }> {
	const { sheets, errors } = await parseWorkbook(file);
	for (const { spec } of sheets)
		if (!canWrite(spec.screen))
			throw new AppError(`"${spec.name}" 시트를 저장할 권한이 없습니다.`, {}, 403);

	try {
		await db().transaction(async (tx) => {
			if (sheets.some((s) => ['adjust', 'item-units'].includes(s.spec.screen))) await lockPosting(tx);
			await tx.execute(sql`set constraints all immediate`);
			const failedCodes = new Set<string>();
			const attempt = async (spec: SheetSpec, { row, bad }: SheetRow, work: (tx: Tx) => Promise<unknown>) => {
				if (bad) return false; // 이미 오류를 알린 줄
				try {
					await tx.transaction(work);
					return true;
				} catch (problem) {
					const error = translateDbError(problem);
					if (!(error instanceof AppError)) throw problem;
					const fields = Object.entries(error.fields);
					const header = (field: string) => spec.columns.find((c) => c.field === field)?.header ?? '';
					if (fields.length === 0)
						errors.push({ sheet: spec.name, row, column: '', message: withoutLine(error.message) });
					for (const [field, message] of fields)
						errors.push({ sheet: spec.name, row, column: header(field), message: withoutLine(message) });
					return false;
				}
			};
			const rowsOf = (name: string) => sheets.find((s) => s.spec.name === name);

			const itemSheet = rowsOf('품목');
			const standards = new Map((await tx.select().from(standard_routings)).map((s) => [s.name, s.id]));
			const addItem = (t: Tx, { values }: SheetRow) => {
				const name = String(values.standard_routing_id);
				const standard_routing_id = name ? standards.get(name) : '';
				if (standard_routing_id === undefined) throw fieldError('standard_routing_id', `"${name}"은 없는 표준공정입니다.`);
				return insertItem(t, actor, readItem({ ...values, standard_routing_id }));
			};
			for (const row of itemSheet?.rows ?? [])
				if (!(await attempt(itemSheet!.spec, row, async (t) => addItem(t, row))))
					failedCodes.add(String(row.values.code));

			const partnerSheet = rowsOf('거래처');
			for (const row of partnerSheet?.rows ?? [])
				await attempt(partnerSheet!.spec, row, (t) => storePartner(t, actor, readPartner(row.values)));

			const all = new Map(
				(await tx.select({ id: items.id, code: items.code, unit: items.unit }).from(items)).map((i) => [i.code, i])
			);
			/** 이 파일에서 이미 오류를 알린 품목은 다시 알리지 않는다. */
			const known = (code: unknown, field: string) => {
				const item = all.get(String(code));
				if (!item && !failedCodes.has(String(code)))
					throw new AppError('없는 품목입니다.', { [field]: code ? `"${code}"는 없는 품목코드입니다.` : '품목코드를 입력하세요.' });
				return item;
			};

			const unitSheet = rowsOf('품목별 단위환산');
			for (const row of unitSheet?.rows ?? [])
				await attempt(unitSheet!.spec, row, async (t) => {
					const item = known(row.values.item_code, 'item_code');
					const line = readItemUnit({ ...row.values, item_id: item?.id ?? 1 });
					if (item) await storeItemUnit(t, actor, line);
				});

			const bomSheet = rowsOf('BOM');
			const store = async (t: Tx, rows: SheetRow[]) => {
				const parent = known(rows[0].values.parent_code, 'parent_code');
				const lines = rows.flatMap(({ values }) => {
					const child = known(values.child_code, 'child_code');
					const line = readBomLine({ ...values, child_id: child?.id ?? 1 });
					return child ? [line] : [];
				});
				if (parent) await storeBom(t, actor, parent.id, lines);
			};
			for (const rows of Map.groupBy(bomSheet?.rows ?? [], (r) => String(r.values.parent_code)).values()) {
				// 생산품마다 한 번에 저장하고, 안 되면 한 줄씩 저장해 틀린 줄을 찾는다.
				const before = errors.length;
				if (!rows.some((r) => r.bad) && (await attempt(bomSheet!.spec, rows[0], (t) => store(t, rows)))) continue;
				errors.length = before;
				for (const row of rows) await attempt(bomSheet!.spec, row, (t) => store(t, [row]));
			}

			// 창고와 날짜마다 확정된 재고 조정 전표를 만든다.
			const stockSheet = rowsOf('기초재고');
			const who: Who = { actor, access: { scope: 'write', price: false, confirm: true, close: true, editOthers: false } };
			const places = new Map((await tx.select().from(warehouses)).map((w) => [w.code, w.id]));
			const count = async (t: Tx, rows: SheetRow[]) => {
				const { doc_date, warehouse_code } = rows[0].values;
				const warehouse_id = places.get(String(warehouse_code));
				if (!warehouse_id)
					throw new AppError('없는 창고입니다.', { warehouse_code: warehouse_code ? `"${warehouse_code}"는 없는 창고코드입니다.` : '창고코드를 입력하세요.' });
				const lines = rows.flatMap(({ values }) => {
					const item = known(values.item_code, 'item_code');
					return item ? [{ item_id: item.id, qty: values.qty, lot_no: values.lot_no, expiry: values.expiry, reason: '기초재고' }] : [];
				});
				if (lines.length === 0) return;
				const doc = await storeDoc(t, who, 'stock_adjust', { doc_date, warehouse_id, remark: '기초재고', lines });
				await confirmIn(t, who, 'stock_adjust', doc.id, undefined);
			};
			const groups = Map.groupBy(stockSheet?.rows ?? [], (r) => `${r.values.doc_date}/${r.values.warehouse_code}`);
			for (const group of groups.values())
				for (let i = 0; i < group.length; i += 1000) {
					const rows = group.slice(i, i + 1000);
					const before = errors.length;
					if (!rows.some((r) => r.bad) && (await attempt(stockSheet!.spec, rows[0], (t) => count(t, rows)))) continue;
					errors.length = before;
					for (const row of rows) await attempt(stockSheet!.spec, row, (t) => count(t, [row]));
					// 한 줄씩은 되는데 함께는 안 되면 같은 품목과 로트가 두 번 들어 있는 것이다.
					if (errors.length === before)
						errors.push({ sheet: stockSheet!.spec.name, row: rows[0].row, column: '', message: '같은 날짜와 창고에 같은 품목과 로트가 두 번 들어 있습니다.' });
				}
			if (errors.length > 0) throw new Rollback();
		});
	} catch (problem) {
		if (!(problem instanceof Rollback)) throw translateDbError(problem);
	}
	return {
		errors: errors.slice(0, MAX_ERRORS),
		counts: errors.length ? {} : Object.fromEntries(sheets.map((s) => [s.spec.name, s.rows.length]))
	};
}
