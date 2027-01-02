import { sql } from 'drizzle-orm';
import { closeDb, db } from '../../src/lib/server/db/index.ts';

// 2단계 인증 대상을 바꾸고 테스트 관리자의 등록을 지운다.
await db().execute(sql`update settings set mfa_target = ${process.argv[2]}`);
await db().execute(sql`update users set totp_secret_enc = null, totp_confirmed_at = null, totp_last_step = null where is_test`);
await closeDb();
