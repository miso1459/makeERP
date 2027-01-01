import { asc } from 'drizzle-orm';
import type { Reader } from './db/index.ts';
import { allowed_networks, settings } from './db/schema.ts';

export async function loadSettings(reader: Reader) {
	const [row] = await reader.select().from(settings);
	if (!row) throw new Error('시스템 설정이 없습니다. npm run seed를 실행하세요.');
	return row;
}

export const listNetworks = (reader: Reader) =>
	reader.select().from(allowed_networks).orderBy(asc(allowed_networks.id));

export async function networkRule(reader: Reader) {
	const row = await loadSettings(reader);
	return { ...row, networks: (await listNetworks(reader)).map((n) => n.cidr) };
}
