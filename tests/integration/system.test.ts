import { and, eq } from 'drizzle-orm';
import { beforeAll, expect, it } from 'vitest';
import type { Actor } from '../../src/lib/server/audit.ts';
import { loginWithGoogle } from '../../src/lib/server/auth/login.ts';
import { findSession } from '../../src/lib/server/auth/session.ts';
import { enrollment, submitCode } from '../../src/lib/server/auth/totp.ts';
import { db } from '../../src/lib/server/db/index.ts';
import { roles, user_roles, users } from '../../src/lib/server/db/schema.ts';
import { combine, loadGrants } from '../../src/lib/server/permissions.ts';
import { loadSettings } from '../../src/lib/server/settings.ts';
import { saveSettings } from '../../src/lib/server/system/settings.ts';
import { listUsers, saveUser } from '../../src/lib/server/system/users.ts';
import { Secret, TOTP } from 'otpauth';
import { refuses, resetDb } from './helper.ts';

let actor: Actor;
beforeAll(async () => {
	actor = await resetDb({ demo: false });
});
const person = (n: number) => ({ sub: `sub-${n}`, email: `user${n}@example.com`, name: `사용자${n}` });
const byEmail = async (n: number) => (await listUsers(db())).find((u) => u.email === `user${n}@example.com`)!;

it('최초 관리자는 localhost에서만, 동시에 와도 한 명만 생긴다', async () => {
	await refuses(loginWithGoogle(person(0), false), /localhost/);
	const tokens = await Promise.all([1, 2].map((n) => loginWithGoogle(person(n), true)));
	const made = await db().select().from(users).where(eq(users.is_test, false));
	expect(made.map((u) => u.status).sort()).toEqual(['active', 'pending']);
	expect(await findSession(tokens[0])).toMatchObject({ user: { email: 'user1@example.com' } });
});

it('마지막 시스템 관리자는 권한을 잃거나 중지될 수 없다', async () => {
	const admin = [await byEmail(1), await byEmail(2)].find((u) => u.status === 'active')!;
	await refuses(saveUser(actor, { ...admin, status: 'suspended' }), /시스템 관리자/);
});

it('권한을 받은 사용자는 그 모듈만 쓴다. 중지하면 세션이 끝난다', async () => {
	const token = await loginWithGoogle(person(3), false);
	const user = await byEmail(3);
	expect(user.status).toBe('pending');
	const [role] = await db().select().from(roles).where(and(eq(roles.module, 'master'), eq(roles.grade, 'limited')));
	await refuses(saveUser(actor, { ...user, status: 'active', role_ids: [] }), /권한/);
	await saveUser(actor, { ...user, status: 'active', role_ids: [role.id] });
	const p = combine(await loadGrants(db(), user.id));
	expect([p.items.scope, p.items.price, p.prices.scope, p.users.scope]).toEqual(['read', false, null, null]);
	await saveUser(actor, { ...(await byEmail(3)), status: 'suspended', role_ids: [role.id] });
	expect(await findSession(token)).toBeFalsy();
	await refuses(loginWithGoogle(person(3), false), /중지/);
});

it('2단계 인증: 5번 틀리면 15분 막고, 쓴 번호는 다시 쓸 수 없다', async () => {
	const token = await loginWithGoogle(person(4), false);
	const session = (await findSession(token))!;
	const { secret } = await enrollment(session.user.id);
	const now = new Date();
	const code = (at: Date) => new TOTP({ secret: Secret.fromBase32(secret) }).generate({ timestamp: at.getTime() });
	const send = (text: string, at = now) => submitCode(session.user.id, session.token_hash, text, at);
	for (let i = 0; i < 4; i++) expect(await send('xxxxxx')).toMatch(/맞지 않/);
	expect(await send('xxxxxx')).toMatch(/막았/);
	expect(await send(code(now))).toMatch(/막았/);
	const later = new Date(now.getTime() + 16 * 60_000);
	expect(await send(code(later), later)).toBeNull();
	expect(await send(code(later), later)).toMatch(/맞지 않/);
	expect((await findSession(token))!.mfa_passed).toBe(true);
});

it('지금 주소가 막히는 시스템 설정은 저장하지 않는다', async () => {
	const now = await loadSettings(db());
	const networks = [{ name: '사무실', cidr: '10.9.0.0/16' }];
	const input = { ...now, system_external: false, allow_server_subnet: false, networks };
	await refuses(saveSettings(actor, input, { localhost: false, address: '203.0.113.9' }), /지금 접속한 주소/);
	await saveSettings(actor, input, { localhost: false, address: '10.9.1.1' });
	expect((await loadSettings(db())).version).toBe(now.version + 1);
});

it('기본 자료는 여러 번 넣어도 같다', async () => {
	const { seedBase } = await import('../../src/lib/server/setup.ts');
	await seedBase();
	expect(await db().$count(roles)).toBe(28);
	expect(await db().$count(user_roles, eq(user_roles.user_id, actor.userId!))).toBe(7);
});
