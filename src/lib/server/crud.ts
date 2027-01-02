import { and, eq, sql, getTableName } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { audit, type Actor } from './audit.ts';
import { db, type Tx } from './db/index.ts';
import { conflict, translateDbError } from './errors.ts';

/** 공통 열(id, version, 등록·수정 정보)을 갖는 테이블 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type EditableTable = PgTable & { id: any; version: any };
type Row<T extends EditableTable> = T['$inferSelect'] & { id: number; version: number };
type Values<T extends EditableTable> = Partial<T['$inferInsert']>;

/** 트랜잭션 하나로 저장하고 DB 제약 오류를 사용자용 이유로 바꾼다. */
export async function save<R>(work: (tx: Tx) => Promise<R>): Promise<R> {
	try {
		return await db().transaction(work);
	} catch (error) {
		throw translateDbError(error);
	}
}

export async function insertRow<T extends EditableTable>(
	tx: Tx,
	actor: Actor,
	table: T,
	values: Values<T>
): Promise<Row<T>> {
	const [row] = (await tx
		.insert(table)
		.values({ ...values, created_by: actor.userId, modified_by: actor.userId } as never)
		.returning()) as Row<T>[];
	await audit(tx, actor, {
		table: getTableName(table),
		rowId: row.id,
		action: 'insert',
		after: row
	});
	return row;
}

/** 지금 값을 잠그고 읽는다. 버전이 다르면 다른 사람이 먼저 고친 것이다. */
export async function lockRow<T extends EditableTable>(
	tx: Tx,
	table: T,
	id: number,
	version?: number
): Promise<Row<T>> {
	const [row] = (await tx
		.select()
		.from(table as PgTable)
		.where(eq(table.id, id))
		.for('update')) as Row<T>[];
	if (!row || (version !== undefined && row.version !== version)) throw conflict();
	return row;
}

export async function updateRow<T extends EditableTable>(
	tx: Tx,
	actor: Actor,
	table: T,
	before: Row<T>,
	values: Values<T>
): Promise<Row<T>> {
	const [row] = (await tx
		.update(table)
		.set({
			...values,
			modified_by: actor.userId,
			modified_at: sql`now()`,
			version: sql`${table.version} + 1`
		} as never)
		.where(and(eq(table.id, before.id), eq(table.version, before.version)))
		.returning()) as Row<T>[];
	if (!row) throw conflict();
	await audit(tx, actor, {
		table: getTableName(table),
		rowId: row.id,
		action: 'update',
		before,
		after: row
	});
	return row;
}

export async function deleteRow<T extends EditableTable>(
	tx: Tx,
	actor: Actor,
	table: T,
	before: Row<T>
) {
	await tx.delete(table).where(eq(table.id, before.id));
	await audit(tx, actor, {
		table: getTableName(table),
		rowId: before.id,
		action: 'delete',
		before
	});
}
