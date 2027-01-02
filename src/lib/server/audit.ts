import { sql } from 'drizzle-orm';
import { audit_log } from './db/schema.ts';
import type { Tx } from './db/index.ts';

/** 저장하는 사람. 명령으로 실행하면 userId가 없다. */
export type Actor = { userId: number | null; source: 'web' | 'cli' };

/** 줄의 등록·수정 정보(AuditCell). 이름을 찾는 하위 조회와 열이 섞이지 않게 표 이름이나 별칭을 늘 붙인다. */
export const auditOf = (table: string) => {
	const t = sql.identifier(table);
	return sql<Audit>`json_build_object('created_name', (select u.name from users u where u.id = ${t}.created_by), 'created_at', ${t}.created_at,
		'modified_name', (select u.name from users u where u.id = ${t}.modified_by), 'modified_at', ${t}.modified_at)`;
};
/** 확정할 때 만들고 고치지 않는 줄(오더의 공정과 부품)의 정보. 그 전표를 확정한 사람과 시각이다. */
export const confirmedOf = (table: string) => {
	const t = sql.identifier(table);
	const who = sql`(select u.name from users u where u.id = ${t}.confirmed_by)`;
	return sql<Audit>`json_build_object('created_name', ${who}, 'created_at', ${t}.confirmed_at, 'modified_name', ${who}, 'modified_at', ${t}.confirmed_at)`;
};
type Audit = { created_name: string | null; created_at: string; modified_name: string | null; modified_at: string };

type Values = Record<string, unknown>;

/** 2단계 인증 값은 변경 이력에 남기지 않는다. */
const clean = (row: Values | null) =>
	row && Object.fromEntries(Object.entries(row).filter(([key]) => !key.startsWith('totp_')));

export async function audit(
	tx: Tx,
	actor: Actor,
	entry: {
		table: string;
		rowId: string | number;
		action: string;
		before?: Values | null;
		after?: Values | null;
	}
) {
	await tx.insert(audit_log).values({
		table_name: entry.table,
		row_id: String(entry.rowId),
		action: entry.action,
		before: clean(entry.before ?? null),
		after: clean(entry.after ?? null),
		user_id: actor.userId,
		source: actor.source
	});
}
