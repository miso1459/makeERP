import { asc, sql, type SQL } from 'drizzle-orm';
import type { Formats } from '../formats.ts';
import type { Reader } from './db/index.ts';
import { allowed_networks, settings } from './db/schema.ts';

export async function loadSettings(reader: Reader) {
	const [row] = await reader.select().from(settings);
	if (!row) throw new Error('시스템 설정이 없습니다. npm run seed를 실행하세요.');
	return row;
}

/** 숫자 포맷: 수량, 단가, 금액의 소수 자릿수 */
export async function loadFormats(reader: Reader): Promise<Formats> {
	const { qty_scale: qty, price_scale: price, amount_scale: amount } = await loadSettings(reader);
	return { qty, price, amount };
}
/** SQL에서 쓰는 수량 자릿수 */
export const QTY_SCALE = sql`(select qty_scale from settings)`;
/** 보이는 자릿수보다 작은 끝수만 남았으면 남은 것이 없다고 본다. */
export const remains = (qty: SQL) => sql`round(${qty}, greatest(${QTY_SCALE}, 2)) > 0`;

export const listNetworks = (reader: Reader) =>
	reader.select().from(allowed_networks).orderBy(asc(allowed_networks.id));

export async function networkRule(reader: Reader) {
	const row = await loadSettings(reader);
	return { ...row, networks: (await listNetworks(reader)).map((n) => n.cidr) };
}
