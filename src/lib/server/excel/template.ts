import writeXlsxFile from 'write-excel-file/node';
import { SHEETS } from '../../excel-sheets.ts';

/** 첫 시트는 설명, 나머지는 빈 양식이다. */
export const buildTemplate = (): Promise<Buffer> =>
	writeXlsxFile(
		[
			{
				sheet: '설명',
				columns: [{ width: 12 }, { width: 26 }, { width: 8 }, { width: 44 }, { width: 20 }],
				data: [
					['시트', '열', '필수', '입력할 값', '예'].map((value) => ({ type: String, value, fontWeight: 'bold' as const })),
					...SHEETS.flatMap((sheet) =>
						sheet.columns.map((col) =>
							[
								sheet.name,
								col.header,
								col.required ? '필수' : '',
								[col.choices?.map((c) => c.label).join(', '), col.note].filter(Boolean).join(' / '),
								col.example
							].map((value) => ({ type: String, value }))
						)
					)
				]
			},
			...SHEETS.map((sheet) => ({
				sheet: sheet.name,
				stickyRowsCount: 1,
				columns: sheet.columns.map((col) => ({ width: Math.max(14, col.header.length * 2 + 2) })),
				data: [
					sheet.columns.map((col) => ({
						type: String,
						value: col.header,
						fontWeight: 'bold' as const,
						backgroundColor: col.required ? '#fbf0dd' : '#f4f4f5'
					}))
				]
			}))
		],
		{}
	).toBuffer();
