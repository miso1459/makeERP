import './env.ts';
import { closeDb } from '#lib/server/db/index.ts';
import { runMigrations } from '#lib/server/setup.ts';

await runMigrations();
console.log('DB 구조를 최신으로 만들었습니다.');
await closeDb();
