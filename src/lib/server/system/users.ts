import { and, asc, count, eq, inArray, ne, sql } from 'drizzle-orm';
import { USER_KIND, USER_STATUS, values } from '../../columns.ts';
import { MODULES, moduleName } from '../../screens.ts';
import { audit, auditOf, type Actor } from '../audit.ts';
import { deleteRow, lockRow, save, updateRow } from '../crud.ts';
import type { Reader, Tx } from '../db/index.ts';
import { partners, roles, sessions, user_roles, users } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input } from '../input.ts';

export async function listUsers(reader: Reader) {
	const rows = await reader
		.select({
			id: users.id,
			version: users.version,
			name: users.name,
			email: users.email,
			kind: users.kind,
			partner_id: users.partner_id,
			status: users.status,
			is_test: users.is_test,
			mfa: sql<boolean>`${users.totp_confirmed_at} is not null`,
			last_login_at: users.last_login_at,
			remark: users.remark,
			audit: auditOf('users')
		})
		.from(users)
		.orderBy(sql`${users.status} = 'pending' desc`, asc(users.name));
	const given = await reader
		.select({ user_id: user_roles.user_id, role_id: roles.id, name: roles.name, grade: roles.grade })
		.from(user_roles)
		.innerJoin(roles, eq(roles.id, user_roles.role_id))
		.orderBy(asc(roles.id));
	return rows.map((user) => {
		const mine = given.filter((g) => g.user_id === user.id);
		const allAdmin = mine.filter((g) => g.grade === 'admin').length === MODULES.length;
		const names = mine.filter((g) => !(allAdmin && g.grade)).map((g) => g.name);
		return {
			...user,
			role_ids: mine.map((g) => g.role_id),
			role_names: [...(allAdmin ? ['모든 모듈 관리자'] : []), ...names].join(', ')
		};
	});
}

/** 로그인해서 시스템 설정을 고칠 수 있는 사람이 한 명은 남아야 한다. */
export async function ensureSystemAdmin(tx: Tx) {
	const [row] = await tx
		.select({ n: count() })
		.from(users)
		.innerJoin(user_roles, eq(user_roles.user_id, users.id))
		.innerJoin(roles, eq(roles.id, user_roles.role_id))
		.where(
			and(
				eq(users.status, 'active'),
				eq(users.is_test, false),
				eq(roles.module, 'system'),
				eq(roles.grade, 'admin')
			)
		);
	if (row.n === 0)
		throw new AppError('시스템 관리자가 한 명도 남지 않습니다. 다른 관리자를 먼저 정하세요.');
}

export const lockAdmins = (tx: Tx) =>
	tx.execute(sql`select pg_advisory_xact_lock(hashtext('makeerp.system_admin'))`);

export function saveUser(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.id('id', '사용자');
	const version = input.int('version', '버전');
	const name = input.text('name', '이름', { required: true, max: 50 });
	const kind = input.choice('kind', '구분', values(USER_KIND));
	const status = input.choice('status', '상태', values(USER_STATUS));
	const partner_id = kind === 'external' ? input.optionalId('partner_id', '거래처') : null;
	const remark = input.text('remark', '비고');
	input.done();
	const roleIds = Array.isArray(data.role_ids) ? [...new Set(data.role_ids.map(Number))] : [];

	return save(async (tx) => {
		await lockAdmins(tx);
		const before = await lockRow(tx, users, id, version);
		if (before.is_test) throw new AppError('테스트 관리자는 고칠 수 없습니다.');
		if (partner_id && !(await tx.$count(partners, eq(partners.id, partner_id))))
			throw new AppError('없는 거래처입니다.', { partner_id: '없는 거래처입니다.' });
		const chosen = roleIds.length
			? await tx.select().from(roles).where(inArray(roles.id, roleIds))
			: [];
		if (chosen.length !== roleIds.length) throw new AppError('없는 권한이 들어 있습니다. 다시 조회하세요.');
		const basic = chosen.filter((r) => r.grade).map((r) => r.module);
		const twice = basic.find((m, i) => basic.indexOf(m) !== i);
		if (twice) throw new AppError(`${moduleName(twice)}: 기본 권한은 모듈마다 1개만 줄 수 있습니다.`);
		if (status === 'active' && chosen.length === 0)
			throw new AppError('사용 상태로 바꾸려면 권한을 하나 이상 주세요.', { status: '권한이 없습니다.' });

		const oldIds = (
			await tx.select({ id: user_roles.role_id }).from(user_roles).where(eq(user_roles.user_id, id))
		).map((r) => r.id);
		await updateRow(tx, actor, users, before, { name, kind, status, partner_id, remark });
		if ([...oldIds].sort().join() !== [...roleIds].sort().join()) {
			await tx.delete(user_roles).where(eq(user_roles.user_id, id));
			if (roleIds.length)
				await tx.insert(user_roles).values(roleIds.map((role_id) => ({ user_id: id, role_id })));
			await audit(tx, actor, {
				table: 'user_roles',
				rowId: id,
				action: 'update',
				before: { role_ids: oldIds },
				after: { role_ids: roleIds }
			});
		}
		if (status === 'suspended') await tx.delete(sessions).where(eq(sessions.user_id, id));
		await ensureSystemAdmin(tx);
		return id;
	});
}

/** 권한을 준 적 없는 대기 사용자만 지운다. */
export function removeUser(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.id('id', '사용자');
	const version = input.int('version', '버전');
	input.done();
	return save(async (tx) => {
		const before = await lockRow(tx, users, id, version);
		if (before.status !== 'pending')
			throw new AppError('권한 대기 중인 사용자만 지울 수 있습니다. 상태를 "중지"로 바꾸세요.');
		await deleteRow(tx, actor, users, before);
	});
}

/** 인증 앱을 잃어버렸을 때 다음 로그인에서 새로 등록하게 한다. */
export async function resetMfa(tx: Tx, actor: Actor, id: number) {
	await tx
		.update(users)
		.set({
			totp_secret_enc: null,
			totp_confirmed_at: null,
			totp_last_step: null,
			totp_fail_count: 0,
			totp_locked_until: null
		})
		.where(eq(users.id, id));
	await tx.delete(sessions).where(eq(sessions.user_id, id));
	await audit(tx, actor, { table: 'users', rowId: id, action: 'mfa_reset' });
}

/** 사용자에게 줄 수 있는 권한 목록 */
export const roleChoices = async (reader: Reader) =>
	(await reader.select().from(roles).orderBy(asc(roles.id))).map((r) => ({
		id: r.id,
		name: r.name,
		module: r.module,
		grade: r.grade
	}));

