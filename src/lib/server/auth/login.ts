import { and, count, eq, sql } from 'drizzle-orm';
import { audit } from '../audit.ts';
import { db, type Reader } from '../db/index.ts';
import { roles, user_roles, users } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import type { GoogleProfile } from './google.ts';
import { createSession } from './session.ts';

export const FIRST_ADMIN_MESSAGE =
	'최초 관리자는 서버에서 localhost나 127.0.0.1로 접속해야 등록할 수 있습니다.';

/** 테스트 관리자를 뺀 사용자가 아직 없으면 최초 관리자를 등록할 차례다. */
export async function needsFirstAdmin(reader: Reader): Promise<boolean> {
	const [row] = await reader.select({ n: count() }).from(users).where(eq(users.is_test, false));
	return row.n === 0;
}

/** 구글 로그인 처리. 처음 보는 사람은 최초 관리자이거나 권한 대기가 된다. */
export async function loginWithGoogle(profile: GoogleProfile, localhost: boolean): Promise<string> {
	return db().transaction(async (tx) => {
		// 동시에 로그인해도 최초 관리자가 한 명만 생기도록 차례로 처리한다.
		await tx.execute(sql`select pg_advisory_xact_lock(hashtext('makeerp.first_admin'))`);
		const [known] = await tx.select().from(users).where(eq(users.google_sub, profile.sub));
		if (known) {
			if (known.status === 'suspended')
				throw new AppError('사용이 중지된 계정입니다. 시스템 관리자에게 문의하세요.');
			if (known.email !== profile.email)
				await tx.update(users).set({ email: profile.email }).where(eq(users.id, known.id));
			return createSession(tx, known.id);
		}

		const first = await needsFirstAdmin(tx);
		if (first && !localhost) throw new AppError(FIRST_ADMIN_MESSAGE);
		const [user] = await tx
			.insert(users)
			.values({
				google_sub: profile.sub,
				email: profile.email,
				name: profile.name,
				status: first ? 'active' : 'pending'
			})
			.returning();
		if (first) {
			const admins = await tx.select({ id: roles.id }).from(roles).where(eq(roles.grade, 'admin'));
			await tx
				.insert(user_roles)
				.values(admins.map((role) => ({ user_id: user.id, role_id: role.id })));
		}
		await audit(
			tx,
			{ userId: first ? user.id : null, source: 'web' },
			{
				table: 'users',
				rowId: user.id,
				action: first ? 'first_admin' : 'insert',
				after: user
			}
		);
		return createSession(tx, user.id);
	});
}

/** 부르기 전에 TEST_LOGIN과 localhost 접속을 반드시 확인해야 한다. */
export async function loginAsTester(): Promise<string> {
	return db().transaction(async (tx) => {
		const [tester] = await tx
			.select()
			.from(users)
			.where(and(eq(users.is_test, true), eq(users.status, 'active')));
		if (!tester) throw new AppError('테스트 관리자가 없습니다. npm run seed를 실행하세요.');
		await audit(tx, { userId: tester.id, source: 'web' }, {
			table: 'users',
			rowId: tester.id,
			action: 'test_login'
		});
		return createSession(tx, tester.id);
	});
}
