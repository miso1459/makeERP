import { asc, eq, sql } from 'drizzle-orm';
import { FLAGS, flagsOf, type Flag, type ScreenRole } from '../../role-flags.ts';
import { MODULES, moduleName, needsPrice, SCREENS, type ScreenId } from '../../screens.ts';
import { audit, auditOf, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save, updateRow } from '../crud.ts';
import type { Reader } from '../db/index.ts';
import { role_screens, roles, user_roles } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input } from '../input.ts';
import { roleOn, screensOf } from '../permissions.ts';

export async function listRoles(reader: Reader) {
	const rows = await reader
		.select({
			id: roles.id,
			version: roles.version,
			name: roles.name,
			module: roles.module,
			grade: roles.grade,
			remark: roles.remark,
			audit: auditOf('roles'),
			user_count: sql<number>`(select count(*)::int from ${user_roles} where ${user_roles.role_id} = ${roles.id})`
		})
		.from(roles)
		.orderBy(asc(roles.id));
	const extra = await reader.select().from(role_screens);
	return rows.map((role) => {
		const grant = { ...role, screens: screensOf(extra, role.id) };
		const mine = SCREENS.filter((s) => s.module === role.module);
		const screens = Object.fromEntries(
			mine.flatMap((s) => {
				const on = roleOn(grant, s);
				return on ? [[s.id, only(s.id, on)]] : [];
			})
		) as Record<string, ScreenRole>;
		const count = Object.keys(screens).length;
		const write = Object.values(screens).filter((s) => s.scope === 'write').length;
		return {
			...role,
			module_name: moduleName(role.module),
			kind: role.grade ? 'basic' : 'extra',
			scope_name: role.grade ? `모든 프로그램 ${write ? '전체' : '조회'}` : `${count}개 프로그램${write ? `, 저장 ${write}개` : ''}`,
			screens
		};
	});
}

/** 그 프로그램에 뜻이 없는 항목은 끈다. */
function only(screen: ScreenId, role: ScreenRole): ScreenRole {
	const use = flagsOf(screen, role.scope);
	return { scope: role.scope, ...(Object.fromEntries(FLAGS.map(({ id }) => [id, use.includes(id) && role[id] === true])) as Record<Flag, boolean>) };
}

export function saveRole(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.optionalId('id', '권한');
	const name = input.text('name', '권한명', { required: true, max: 50 });
	const module = input.choice('module', '모듈', MODULES.map((m) => m.id));
	const remark = input.text('remark', '비고');
	const version = id ? input.int('version', '버전') : undefined;
	const chosen = Object.entries((data.screens ?? {}) as Record<string, Partial<ScreenRole> | undefined>).flatMap(([id, role]) => {
		if (role?.scope !== 'read' && role?.scope !== 'write') return [];
		const screen = SCREENS.find((s) => s.id === id && s.module === module);
		if (!screen) {
			input.fail('screens', '이 모듈에 없는 프로그램이 들어 있습니다.');
			return [];
		}
		if (module === 'system' && role.scope === 'write') input.fail('screens', '시스템 모듈의 추가 권한은 조회만 줄 수 있습니다.');
		if (needsPrice(screen) && !role.can_price) input.fail('screens', `${screen.name}은 단가를 볼 수 있어야 열 수 있습니다.`);
		return [[screen.id, only(screen.id, role as ScreenRole)] as const];
	});
	if (chosen.length === 0) input.fail('screens', '프로그램을 하나 이상 고르세요.');
	input.done();

	return save(async (tx) => {
		const values = { name, module, remark };
		const before = id ? await lockRow(tx, roles, id, version) : null;
		if (before?.grade) throw new AppError('기본 권한은 고칠 수 없습니다. 복사해서 새 권한을 만드세요.');
		const role = before
			? await updateRow(tx, actor, roles, before, values)
			: await insertRow(tx, actor, roles, values);
		const old = await tx.delete(role_screens).where(eq(role_screens.role_id, role.id)).returning();
		await tx.insert(role_screens).values(chosen.map(([screen, r]) => ({ role_id: role.id, screen, ...r })));
		await audit(tx, actor, {
			table: 'role_screens',
			rowId: role.id,
			action: 'update',
			before: screensOf(old, role.id),
			after: Object.fromEntries(chosen)
		});
		return role.id;
	});
}

export function removeRole(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.id('id', '권한');
	const version = input.int('version', '버전');
	input.done();
	return save(async (tx) => {
		const before = await lockRow(tx, roles, id, version);
		if (before.grade) throw new AppError('기본 권한은 지울 수 없습니다.');
		if (await tx.$count(user_roles, eq(user_roles.role_id, id)))
			throw new AppError('이 권한을 쓰는 사용자가 있어 지울 수 없습니다.');
		await deleteRow(tx, actor, roles, before);
	});
}
