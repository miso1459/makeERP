import writeXlsxFile, { type Row } from 'write-excel-file/node';
import { LIST_COLUMNS, labelOf, type Col } from '../../columns.ts';
import type { Reader } from '../db/index.ts';
import { listBom } from '../master/bom.ts';
import { defectCodes, processCodes } from '../master/codes.ts';
import { readCompany } from '../master/company.ts';
import { listItems } from '../master/items.ts';
import { listPartLines } from '../master/part-lists.ts';
import { listPartners } from '../master/partners.ts';
import { listPrices } from '../master/prices.ts';
import { listRouting } from '../master/routing.ts';
import { listWarehouses } from '../master/warehouses.ts';
import { listRoles } from '../system/roles.ts';
import { listUsers } from '../system/users.ts';

type Rows = Record<string, unknown>[];
const SOURCES: Record<keyof typeof LIST_COLUMNS, (reader: Reader) => Promise<Rows>> = {
	items: listItems,
	partners: listPartners,
	warehouses: listWarehouses,
	processes: processCodes.list,
	defects: defectCodes.list,
	company: async (reader) => [await readCompany(reader)].filter((r) => r !== null),
	routing: listRouting,
	bom: listBom,
	'part-lists': listPartLines,
	prices: listPrices,
	users: listUsers,
	roles: listRoles
};

export const canExport = (screen: string): screen is keyof typeof SOURCES => screen in SOURCES;

/** 글자는 항상 문자열 셀로 써서 "="로 시작해도 수식이 되지 않는다. */
export function cellsOf(columns: readonly Col[], rows: Rows): Row[] {
	return rows.map((row) =>
		columns.map((col) => {
			const value = row[col.field];
			if (value === null || value === undefined || value === '') return null;
			if (col.choices) return { type: String, value: labelOf(col.choices, value) };
			if (col.type === 'number') return { type: Number, value: Number(value) };
			if (col.type === 'datetime')
				return { type: Date, value: seoul(value as Date), format: 'yyyy-mm-dd hh:mm' };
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

export async function exportScreen(reader: Reader, screen: keyof typeof SOURCES): Promise<Buffer> {
	const columns: readonly Col[] = LIST_COLUMNS[screen];
	return writeXlsxFile(
		[
			{
				sheet: '목록',
				data: [headerRow(columns), ...cellsOf(columns, await SOURCES[screen](reader))],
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
