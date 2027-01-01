import './env.ts';
import { closeDb } from '#lib/server/db/index.ts';
import { seedBase } from '#lib/server/setup.ts';

await seedBase();
console.log('기본 권한, 시스템 설정, 테스트 관리자를 등록했습니다.');
await closeDb();
