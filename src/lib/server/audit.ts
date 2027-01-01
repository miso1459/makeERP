import { audit_log } from './db/schema.ts';
import type { Tx } from './db/index.ts';

/** 저장하는 사람. 명령으로 실행하면 userId가 없다. */
export type Actor = { userId: number | null; source: 'web' | 'cli' };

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
