import { asc, eq, sql } from 'drizzle-orm';
import { MODULES, moduleName, SCREENS } from '../../screens.ts';
import { audit, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save, updateRow } from '../crud.ts';
import type { Reader } from '../db/index.ts';
import { role_screens, roles, user_roles } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input } from '../input.ts';

export async function listRoles(reader: Reader) {
	const rows = await reader
		.select({
			id: roles.id,
			version: roles.version,
			name: roles.name,
			module: roles.module,
			grade: roles.grade,
			can_price: roles.can_price,
			can_confirm: roles.can_confirm,
			can_approve: roles.can_approve,
			can_edit_others: roles.can_edit_others,
			remark: roles.remark,
			user_count: sql<number>`(select count(*)::int from ${user_roles} where ${user_roles.role_id} = ${roles.id})`
		})
		.from(roles)
		.orderBy(asc(roles.id));
	const screens = await reader.select().from(role_screens);
	return rows.map((role) => ({
		...role,
		module_name: moduleName(role.module),
		kind: role.grade ? 'basic' : 'extra',
		scope_name: !role.grade
			? '화면별 지정'
			: role.grade === 'admin' || (role.grade === 'user' && role.module !== 'system')
				? '전체'
				: '조회',
		screens: Object.fromEntries(
			screens.filter((s) => s.role_id === role.id).map((s) => [s.screen, s.scope])
		) as Record<string, string>
	}));
}

export function saveRole(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.optionalId('id', '권한');
	const name = input.text('name', '권한명', { required: true, max: 50 });
	const module = input.choice('module', '모듈', MODULES.map((m) => m.id));
	const flags = {
		can_price: input.bool('can_price'),
		can_confirm: input.bool('can_confirm'),
		can_approve: input.bool('can_approve'),
		can_edit_others: input.bool('can_edit_others')
	};
	const remark = input.text('remark', '비고');
	const version = id ? input.int('version', '버전') : undefined;
	const chosen = Object.entries((data.screens ?? {}) as Record<string, unknown>).filter(
		([, scope]) => scope === 'read' || scope === 'write'
	) as [string, 'read' | 'write'][];
	for (const [screen, scope] of chosen) {
		if (!SCREENS.some((s) => s.id === screen && s.module === module))
			input.fail('screens', '이 모듈에 없는 화면이 들어 있습니다.');
		if (module === 'system' && scope === 'write')
			input.fail('screens', '시스템 모듈의 추가 권한은 조회만 줄 수 있습니다.');
	}
	input.done();

	return save(async (tx) => {
		const values = { name, module, ...flags, remark };
		const before = id ? await lockRow(tx, roles, id, version) : null;
		if (before?.grade) throw new AppError('기본 권한은 고칠 수 없습니다. 복사해서 새 권한을 만드세요.');
		const role = before
			? await updateRow(tx, actor, roles, before, values)
			: await insertRow(tx, actor, roles, values);
		const old = await tx.delete(role_screens).where(eq(role_screens.role_id, role.id)).returning();
		if (chosen.length)
			await tx
				.insert(role_screens)
				.values(chosen.map(([screen, scope]) => ({ role_id: role.id, screen, scope })));
		await audit(tx, actor, {
			table: 'role_screens',
			rowId: role.id,
			action: 'update',
			before: Object.fromEntries(old.map((s) => [s.screen, s.scope])),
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
