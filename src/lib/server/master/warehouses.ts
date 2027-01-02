import { asc, eq } from 'drizzle-orm';
import { auditOf, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save, updateRow } from '../crud.ts';
import type { Reader } from '../db/index.ts';
import { partners, warehouses } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input } from '../input.ts';

export const listWarehouses = (reader: Reader) =>
	reader
		.select({
			id: warehouses.id,
			version: warehouses.version,
			code: warehouses.code,
			name: warehouses.name,
			kind: warehouses.kind,
			partner_name: partners.name,
			is_active: warehouses.is_active,
			remark: warehouses.remark,
			audit: auditOf('warehouses')
		})
		.from(warehouses)
		.leftJoin(partners, eq(partners.id, warehouses.partner_id))
		.orderBy(asc(warehouses.kind), asc(warehouses.code));

export function saveWarehouse(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.optionalId('id', '창고');
	const code = id ? '' : input.code('code', '창고코드');
	const name = input.text('name', '창고명', { required: true, max: 200 });
	const is_active = input.bool('is_active');
	const remark = input.text('remark', '비고');
	const version = id ? input.int('version', '버전') : undefined;
	input.done();
	return save(async (tx) => {
		if (!id) return (await insertRow(tx, actor, warehouses, { code, name, is_active, remark })).id;
		const before = await lockRow(tx, warehouses, id, version);
		if (before.kind === 'subcontractor' && before.is_active !== is_active)
			throw new AppError('외주처 창고의 사용여부는 거래처등록의 외주처 구분을 따릅니다.');
		return (await updateRow(tx, actor, warehouses, before, { name, is_active, remark })).id;
	});
}

export function removeWarehouse(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.id('id', '창고');
	const version = input.int('version', '버전');
	input.done();
	return save(async (tx) => {
		const before = await lockRow(tx, warehouses, id, version);
		if (before.kind === 'subcontractor')
			throw new AppError('외주처 창고는 지울 수 없습니다. 거래처등록에서 외주처 구분을 끄세요.');
		await deleteRow(tx, actor, warehouses, before);
	});
}
