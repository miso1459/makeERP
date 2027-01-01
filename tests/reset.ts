import { sql } from 'drizzle-orm';
import type { Actor } from '../src/lib/server/audit.ts';
import { db } from '../src/lib/server/db/index.ts';
import { seedDemo } from '../src/lib/server/demo.ts';
import { runMigrations, seedBase } from '../src/lib/server/setup.ts';

if (!process.env.DATABASE_URL?.endsWith('_test'))
	throw new Error('시험은 이름이 _test로 끝나는 DB에서만 실행합니다. .env.test를 확인하세요.');

/** 시험용 DB를 비우고 기본 자료와 예시 자료를 넣는다. */
export async function resetDb({ demo = true } = {}): Promise<Actor> {
	// 변경 이력은 비울 수 없으므로 스키마를 지우고 처음부터 이관한다.
	await db().execute(sql`drop schema if exists drizzle cascade`);
	await db().execute(sql`drop schema public cascade`);
	await db().execute(sql`create schema public`);
	await runMigrations();
	await seedBase();
	if (demo) await seedDemo();
	return tester();
}

export async function tester(): Promise<Actor> {
	const [row] = await db().execute<{ id: string }>(sql`select id from users where is_test`);
	return { userId: Number(row.id), source: 'web' };
}
