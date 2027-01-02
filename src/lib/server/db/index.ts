import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.ts';

function connect() {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL이 없습니다. .env를 확인하세요.');
	const client = postgres(url, { max: 10, onnotice: () => {} });
	return { client, db: drizzle(client, { schema }) };
}

// 빌드할 때는 DATABASE_URL이 없으므로 처음 쓸 때 연결한다.
let connection: ReturnType<typeof connect> | undefined;
const open = () => (connection ??= connect());

export type Db = ReturnType<typeof connect>['db'];
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** 읽기 함수는 연결과 트랜잭션 둘 다에서 쓴다. */
export type Reader = Db | Tx;

export const db = (): Db => open().db;
export async function closeDb() {
	await connection?.client.end({ timeout: 5 });
	connection = undefined;
}
