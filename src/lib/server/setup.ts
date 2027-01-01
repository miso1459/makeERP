import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { AUTO_CONFIRM } from '../doc-kinds.ts';
import { GRADES, MODULES } from '../screens.ts';
import { db } from './db/index.ts';
import { roles, settings, user_roles, users } from './db/schema.ts';

export const runMigrations = () => migrate(db(), { migrationsFolder: 'drizzle' });

/** 기본 권한 28개, 설정 1행, 테스트 관리자 1명. 여러 번 실행해도 결과가 같다. */
export async function seedBase() {
	await db().transaction(async (tx) => {
		for (const module of MODULES)
			for (const grade of GRADES)
				await tx
					.insert(roles)
					.values({
						module: module.id,
						grade: grade.id,
						name: `${module.name} ${grade.name}`,
						can_price: grade.price,
						can_confirm: grade.confirm,
						can_approve: grade.approve,
						can_edit_others: grade.editOthers
					})
					.onConflictDoNothing();

		await tx
			.insert(settings)
			.values({ auto_confirm: Object.fromEntries(AUTO_CONFIRM.map((a) => [a.id, true])) })
			.onConflictDoNothing();

		const [exists] = await tx.select().from(users).where(eq(users.is_test, true));
		const [tester] = exists
			? [exists]
			: await tx
					.insert(users)
					.values({
						email: 'test@localhost',
						name: '테스트 관리자',
						status: 'active',
						is_test: true
					})
					.returning();
		const admins = await tx
			.select({ id: roles.id })
			.from(roles)
			.where(eq(roles.grade, 'admin'));
		await tx
			.insert(user_roles)
			.values(admins.map((role) => ({ user_id: tester.id, role_id: role.id })))
			.onConflictDoNothing();
	});
}
