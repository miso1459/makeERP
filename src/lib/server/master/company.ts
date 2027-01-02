import type { Actor } from '../audit.ts';
import { insertRow, lockRow, save, updateRow } from '../crud.ts';
import type { Reader } from '../db/index.ts';
import { company } from '../db/schema.ts';
import { conflict } from '../errors.ts';
import { Input } from '../input.ts';

export async function readCompany(reader: Reader) {
	const [row] = await reader
		.select({
			id: company.id,
			version: company.version,
			name: company.name,
			biz_no: company.biz_no,
			ceo: company.ceo,
			address: company.address,
			phone: company.phone,
			remark: company.remark
		})
		.from(company);
	return row ?? null;
}

export function saveCompany(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.optionalId('id', '회사');
	const fields = {
		name: input.text('name', '회사명', { required: true, max: 100 }),
		biz_no: input.text('biz_no', '사업자번호', { max: 20 }),
		ceo: input.text('ceo', '대표자', { max: 50 }),
		address: input.text('address', '주소', { max: 300 }),
		phone: input.text('phone', '연락처', { max: 50 }),
		remark: input.text('remark', '비고')
	};
	const version = id ? input.int('version', '버전') : undefined;
	input.done();
	return save(async (tx) => {
		if (id)
			return (await updateRow(tx, actor, company, await lockRow(tx, company, id, version), fields)).id;
		if (await readCompany(tx)) throw conflict();
		return (await insertRow(tx, actor, company, fields)).id;
	});
}
