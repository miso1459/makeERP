import { inArray } from 'drizzle-orm';
import type { Tx } from '../db/index.ts';
import { items, partners, processes, standard_routings, warehouses } from '../db/schema.ts';
import { AppError } from '../errors.ts';

const LABEL = new Map<unknown, string>([
	[items, '품목'],
	[partners, '거래처'],
	[processes, '공정'],
	[standard_routings, '표준공정'],
	[warehouses, '창고']
]);

/**
 * 연결할 기준정보를 읽는다. 새로 연결하는 것은 "사용" 상태여야 하고,
 * 이미 연결되어 있던 것(keep)은 사용안함이어도 그대로 둘 수 있다.
 */
export async function loadRefs<T extends typeof items | typeof partners | typeof processes | typeof standard_routings | typeof warehouses>(
	tx: Tx,
	table: T,
	ids: number[],
	keep: Iterable<number> = []
): Promise<Map<number, T['$inferSelect']>> {
	const unique = [...new Set(ids)];
	const rows = unique.length
		? ((await tx
				.select()
				.from(table as typeof items)
				.where(inArray(table.id, unique))
				.for('share')) as T['$inferSelect'][])
		: [];
	const found = new Map(rows.map((row) => [row.id, row]));
	const kept = new Set(keep);
	for (const id of unique) {
		const row = found.get(id);
		if (!row) throw new AppError(`없는 ${LABEL.get(table)}이 들어 있습니다. 다시 조회하세요.`);
		if (!row.is_active && !kept.has(id))
			throw new AppError(`${'code' in row ? row.code : row.name}: 사용안함인 ${LABEL.get(table)}은 새로 연결할 수 없습니다.`);
	}
	return found;
}
