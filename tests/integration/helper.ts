export { resetDb } from '../reset.ts';
import { sql } from 'drizzle-orm';
import { afterAll, expect } from 'vitest';
import { closeDb, db } from '../../src/lib/server/db/index.ts';
import { AppError } from '../../src/lib/server/errors.ts';

export const idOf = async (table: string, code: string) => {
	const [row] = await db().execute<{ id: string }>(sql`select id from ${sql.identifier(table)} where code = ${code}`);
	return Number(row.id);
};

/** 사용자에게 이유를 알리는 오류인지 확인한다. */
export const refuses = (work: Promise<unknown>, message: string | RegExp, status = 400) =>
	expect(work).rejects.toSatisfy((e: unknown) => {
		if (!(e instanceof AppError)) throw e;
		expect(e.message).toMatch(message);
		expect(e.status).toBe(status);
		return true;
	});

afterAll(closeDb);
