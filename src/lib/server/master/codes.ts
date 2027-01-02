import { asc, getTableName } from 'drizzle-orm';
import { auditOf, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save, updateRow } from '../crud.ts';
import type { Reader, Tx } from '../db/index.ts';
import { defect_types, processes } from '../db/schema.ts';
import { Input } from '../input.ts';

/** 코드와 이름만 있는 기준정보: 공정, 불량 유형 */
function codeTable(table: typeof processes | typeof defect_types, label: string) {
	return {
		list: (reader: Reader) =>
			reader
				.select({
					id: table.id,
					version: table.version,
					code: table.code,
					name: table.name,
					is_active: table.is_active,
					remark: table.remark,
					audit: auditOf(getTableName(table))
				})
				.from(table)
				.orderBy(asc(table.code)),
		save(actor: Actor, data: Record<string, unknown>) {
			const input = new Input(data);
			const id = input.optionalId('id', label);
			const code = id ? '' : input.code('code', `${label}코드`);
			const name = input.text('name', `${label}명`, { required: true, max: 100 });
			const is_active = input.bool('is_active');
			const remark = input.text('remark', '비고');
			const version = id ? input.int('version', '버전') : undefined;
			input.done();
			return save(async (tx: Tx) => {
				if (!id)
					return (await insertRow(tx, actor, table, { code, name, is_active, remark })).id;
				const before = await lockRow(tx, table, id, version);
				return (await updateRow(tx, actor, table, before, { name, is_active, remark })).id;
			});
		},
		remove: (actor: Actor, data: Record<string, unknown>) => removeMaster(actor, table, data)
	};
}

/** 쓰이지 않는 기준정보만 지워진다. 쓰이고 있으면 DB가 막고 이유를 보인다. */
export function removeMaster(
	actor: Actor,
	table: Parameters<typeof lockRow>[1],
	data: Record<string, unknown>
) {
	const input = new Input(data);
	const id = input.id('id', '지울 자료');
	const version = input.int('version', '버전');
	input.done();
	return save(async (tx) => deleteRow(tx, actor, table, await lockRow(tx, table, id, version)));
}

export const processCodes = codeTable(processes, '공정');
export const defectCodes = codeTable(defect_types, '불량');
