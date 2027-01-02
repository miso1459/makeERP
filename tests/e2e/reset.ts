import { writeFileSync } from 'node:fs';
import { and, eq } from 'drizzle-orm';
import { createSession } from '../../src/lib/server/auth/session.ts';
import { closeDb, db } from '../../src/lib/server/db/index.ts';
import { roles, user_roles, users } from '../../src/lib/server/db/schema.ts';
import { seedDemoDocs } from '../../src/lib/server/demo-docs.ts';
import { resetDb } from '../reset.ts';

await resetDb();
await seedDemoDocs();
/** 기준정보 단순참고자의 세션을 만들어 시험에서 쿠키로 쓴다. */
const token = await db().transaction(async (tx) => {
	const [user] = await tx
		.insert(users)
		.values({ google_sub: 'e2e', email: 'limited@example.com', name: '단순참고자', status: 'active' })
		.returning();
	const [role] = await tx.select().from(roles).where(and(eq(roles.module, 'master'), eq(roles.grade, 'limited')));
	await tx.insert(user_roles).values({ user_id: user.id, role_id: role.id });
	return createSession(tx, user.id);
});
writeFileSync('tests/e2e/.session', token);
await closeDb();
