import writeXlsxFile, { type Row } from 'write-excel-file/node';
import { LIST_COLUMNS, labelOf, MONTH_END, type Col } from '../../columns.ts';
import { docListColumns } from '../../doc-columns.ts';
import { docKindOf } from '../../doc-kinds.ts';
import { readPeriod } from '../../period.ts';
import type { ScreenId } from '../../screens.ts';
import { VIEWS, viewColumns, type ViewId } from '../../views.ts';
import type { Formats } from '../../formats.ts';
import type { Reader } from '../db/index.ts';
import { loadFormats } from '../settings.ts';
import { listBom } from '../master/bom.ts';
import { defectCodes, processCodes } from '../master/codes.ts';
import { readCompany } from '../master/company.ts';
import { listItems } from '../master/items.ts';
import { listPartLines } from '../master/part-lists.ts';
import { listPartners } from '../master/partners.ts';
import { listPrices } from '../master/prices.ts';
import { listRouting, listStandardLines } from '../master/routing.ts';
import { listConversions, listItemUnits } from '../master/units.ts';
import { listWarehouses } from '../master/warehouses.ts';
import { listRoles } from '../system/roles.ts';
import { listUsers } from '../system/users.ts';
import { listDocs } from '../docs/queries.ts';
import { today } from '../input.ts';
import { listMonthEnd } from '../stock/closing.ts';
import { listNotices } from '../queries/notices.ts';
import { readView } from '../queries/views.ts';

type Rows = Record<string, unknown>[];
const SOURCES: Record<keyof typeof LIST_COLUMNS, (reader: Reader) => Promise<Rows>> = {
	items: listItems,
	'unit-conversions': listConversions,
	'item-units': listItemUnits,
	partners: listPartners,
	warehouses: listWarehouses,
	processes: processCodes.list,
	defects: defectCodes.list,
	company: async (reader) => [await readCompany(reader)].filter((r) => r !== null),
	notices: listNotices,
	routing: listRouting,
	'standard-routings': listStandardLines,
	bom: listBom,
	'part-lists': listPartLines,
	prices: listPrices,
	users: listUsers,
	roles: listRoles
};

const canExport = (screen: string): screen is keyof typeof SOURCES => screen in SOURCES;

/** 글자는 항상 문자열 셀로 써서 "="로 시작해도 수식이 되지 않는다. */
export function cellsOf(columns: readonly Col[], rows: Rows, formats: Formats): Row[] {
	return rows.map((row) =>
		columns.map((col) => {
			const value = row[col.field];
			if (value === null || value === undefined || value === '') return null;
			if (col.choices) return { type: String, value: labelOf(col.choices, value) };
			// 값은 자세한 그대로 쓰고 보이는 자릿수만 서식으로 맞춘다.
			if (col.type === 'number') return { type: Number, value: Number(value), ...(col.as && { format: `#,##0${formats[col.as] ? `.${'0'.repeat(formats[col.as])}` : ''}` }) };
			if (col.type === 'datetime')
				return { type: Date, value: seoul(new Date(value as Date | string)), format: 'yyyy-mm-dd hh:mm' };
			return { type: String, value: String(value) };
		})
	);
}

/** 엑셀에는 시간대가 없으므로 서울 시각이 그대로 보이게 옮긴다. */
const seoul = (at: Date) => new Date(at.getTime() + 9 * 60 * 60 * 1000);

export const headerRow = (columns: readonly Col[]): Row =>
	columns.map((col) => ({
		type: String,
		value: col.header,
		fontWeight: 'bold',
		backgroundColor: '#f4f4f5'
	}));

/** 화면의 목록을 엑셀로 만든다. 단가를 볼 수 없으면 그 열을 조회하지도 쓰지도 않는다. */
export async function exportScreen(reader: Reader, screen: ScreenId, url: URL, price: boolean): Promise<Buffer | null> {
	const formats = await loadFormats(reader);
	const toExcel = (columns: readonly Col[], rows: Rows) => writeList(columns, rows, formats);
	if (canExport(screen)) return toExcel(LIST_COLUMNS[screen], await SOURCES[screen](reader));
	const doc = docKindOf(screen);
	if (doc)
		return toExcel(
			docListColumns(doc.id, price),
			await listDocs(reader, doc.id, { ...readPeriod(url, today()), price })
		);
	if (screen in VIEWS) {
		const id = screen as ViewId;
		return toExcel(viewColumns(id, price), (await readView(reader, id, url, price)).rows);
	}
	if (screen === 'stock-closing') return toExcel(MONTH_END, await listMonthEnd(reader, Number(url.searchParams.get('id')) || 0));
	return null;
}

function writeList(columns: readonly Col[], rows: Rows, formats: Formats): Promise<Buffer> {
	return writeXlsxFile(
		[
			{
				sheet: '목록',
				data: [headerRow(columns), ...cellsOf(columns, rows, formats)],
				columns: columns.map((col) => ({ width: Math.round((col.width ?? 120) / 7) })),
				stickyRowsCount: 1
			}
		],
		{}
	).toBuffer();
}

export const xlsxResponse = (body: Buffer, name: string) =>
	new Response(new Uint8Array(body), {
		headers: {
			'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
			'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}.xlsx`
		}
	});
