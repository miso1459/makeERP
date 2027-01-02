import { asc, eq } from 'drizzle-orm';
import { auditOf, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save, updateRow } from '../crud.ts';
import type { Reader, Tx } from '../db/index.ts';
import { partners, warehouses } from '../db/schema.ts';
import { fieldError } from '../errors.ts';
import { Input } from '../input.ts';

export const listPartners = (reader: Reader) =>
	reader
		.select({
			id: partners.id,
			version: partners.version,
			code: partners.code,
			name: partners.name,
			biz_no: partners.biz_no,
			is_customer: partners.is_customer,
			is_supplier: partners.is_supplier,
			is_subcontractor: partners.is_subcontractor,
			no_return_free: partners.no_return_free,
			is_active: partners.is_active,
			remark: partners.remark,
			audit: auditOf('partners')
		})
		.from(partners)
		.orderBy(asc(partners.code));

export function readPartner(data: unknown) {
	const input = new Input(data);
	const id = input.optionalId('id', '거래처');
	const code = id ? '' : input.code('code', '거래처코드');
	const is_subcontractor = input.bool('is_subcontractor');
	const fields = {
		name: input.text('name', '거래처명', { required: true, max: 200 }),
		biz_no: input.text('biz_no', '사업자번호', { max: 20 }),
		is_customer: input.bool('is_customer'),
		is_supplier: input.bool('is_supplier'),
		is_subcontractor,
		no_return_free: is_subcontractor && input.bool('no_return_free'),
		is_active: input.bool('is_active'),
		remark: input.text('remark', '비고')
	};
	if (!fields.is_customer && !fields.is_supplier && !is_subcontractor)
		input.fail('is_customer', '고객, 공급처, 외주처 중 하나 이상을 고르세요.');
	const version = id ? input.int('version', '버전') : undefined;
	input.done();
	return { id, version, code, fields };
}

export const savePartner = (actor: Actor, data: Record<string, unknown>) => {
	const partner = readPartner(data);
	return save((tx) => storePartner(tx, actor, partner));
};

/** 외주처로 처음 저장하면 외주처 창고를 만들고, 외주처 구분에 따라 사용여부를 바꾼다. */
export async function storePartner(tx: Tx, actor: Actor, partner: ReturnType<typeof readPartner>) {
	const row = partner.id
		? await updateRow(
				tx,
				actor,
				partners,
				await lockRow(tx, partners, partner.id, partner.version),
				partner.fields
			)
		: await insertRow(tx, actor, partners, { code: partner.code, ...partner.fields });

	const [warehouse] = await tx.select().from(warehouses).where(eq(warehouses.partner_id, row.id));
	if (warehouse) {
		if (warehouse.is_active !== row.is_subcontractor)
			await updateRow(tx, actor, warehouses, warehouse, { is_active: row.is_subcontractor });
	} else if (row.is_subcontractor) {
		if (await tx.$count(warehouses, eq(warehouses.code, row.code)))
			throw fieldError(
				partner.id ? 'is_subcontractor' : 'code',
				`창고코드 ${row.code}를 이미 쓰고 있어 외주처 창고를 만들 수 없습니다.`
			);
		await insertRow(tx, actor, warehouses, {
			code: row.code,
			name: `${row.name} 창고`,
			kind: 'subcontractor',
			partner_id: row.id
		});
	}
	return row.id;
}

export function removePartner(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.id('id', '거래처');
	const version = input.int('version', '버전');
	input.done();
	return save(async (tx) => {
		const before = await lockRow(tx, partners, id, version);
		// 쓰지 않은 외주처 창고는 거래처와 함께 지운다.
		const [warehouse] = await tx.select().from(warehouses).where(eq(warehouses.partner_id, id));
		if (warehouse) await deleteRow(tx, actor, warehouses, warehouse);
		await deleteRow(tx, actor, partners, before);
	});
}
