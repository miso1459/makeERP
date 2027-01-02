import './env.ts';
import { and, eq } from 'drizzle-orm';
import { save, updateRow } from '#lib/server/crud.ts';
import { audit, type Actor } from '#lib/server/audit.ts';
import { closeDb, type Tx } from '#lib/server/db/index.ts';
import { roles, settings, user_roles, users } from '#lib/server/db/schema.ts';
import { loadSettings } from '#lib/server/settings.ts';
import { resetMfa } from '#lib/server/system/users.ts';

const USAGE = `사용법: npm run admin -- <명령>
  grant-admin <이메일>   시스템 관리자 권한을 주고 "사용" 상태로 바꿉니다.
  reset-mfa <이메일>     2단계 인증 등록을 지우고 로그아웃시킵니다.
                         테스트 관리자는 test@localhost입니다.
  allow-external         시스템 메뉴의 외부접속을 허용합니다.`;
const actor: Actor = { userId: null, source: 'cli' };

async function findUser(tx: Tx, email: string, tester = false) {
	const found = await tx
		.select()
		.from(users)
		.where(and(eq(users.email, email), tester ? undefined : eq(users.is_test, false)));
	if (found.length !== 1)
		throw new Error(`이메일이 ${email}인 사용자가 ${found.length}명입니다. 1명일 때만 쓸 수 있습니다.`);
	return found[0];
}

async function grantAdmin(tx: Tx, email: string) {
	const user = await findUser(tx, email);
	const systemRoles = await tx.select().from(roles).where(eq(roles.module, 'system'));
	const admin = systemRoles.find((r) => r.grade === 'admin')!;
	// 기본 권한은 모듈마다 1개이므로 다른 시스템 기본 권한은 뺀다.
	for (const role of systemRoles.filter((r) => r.grade && r.id !== admin.id))
		await tx
			.delete(user_roles)
			.where(and(eq(user_roles.user_id, user.id), eq(user_roles.role_id, role.id)));
	await tx.insert(user_roles).values({ user_id: user.id, role_id: admin.id }).onConflictDoNothing();
	await updateRow(tx, actor, users, user, { status: 'active' });
	await audit(tx, actor, {
		table: 'user_roles',
		rowId: user.id,
		action: 'grant_admin',
		after: { role_id: admin.id }
	});
	return `${email}에게 시스템 관리자 권한을 주었습니다.`;
}

const [command, email] = process.argv.slice(2);
try {
	const message = await save(async (tx) => {
		if (command === 'grant-admin' && email) return grantAdmin(tx, email);
		if (command === 'reset-mfa' && email) {
			await resetMfa(tx, actor, (await findUser(tx, email, true)).id);
			return `${email}의 2단계 인증을 지웠습니다. 다음 로그인 때 새로 등록합니다.`;
		}
		if (command === 'allow-external') {
			await updateRow(tx, actor, settings, await loadSettings(tx), { system_external: true });
			return '시스템 메뉴의 외부접속을 허용했습니다. 들어간 뒤 시스템설정에서 다시 정하세요.';
		}
		throw new Error(USAGE);
	});
	console.log(message);
} catch (error) {
	console.error((error as Error).message);
	process.exitCode = 1;
} finally {
	await closeDb();
}
