import { error, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { ScreenRole } from '../role-flags.ts';
import { adminOnly, GRADES, needsPrice, SCREENS, type ModuleId, type ScreenId } from '../screens.ts';
import type { Reader } from './db/index.ts';
import { role_screens, roles, user_roles } from './db/schema.ts';

export type Scope = 'read' | 'write';
export type ScreenAccess = {
	scope: Scope | null;
	price: boolean;
	confirm: boolean;
	close: boolean;
	editOthers: boolean;
};
export type Grant = { module: string; grade: string | null; screens: Record<string, ScreenRole> };
export type Permissions = Record<ScreenId, ScreenAccess>;

/** 권한 하나가 이 화면에 주는 것. 시스템 모듈은 관리자 등급만 저장할 수 있다. */
export function roleOn(grant: Grant, screen: { id: string; module: ModuleId }): ScreenRole | null {
	if (grant.module !== screen.module) return null;
	const grade = GRADES.find((g) => g.id === grant.grade);
	const role: ScreenRole | undefined = grade
		? { scope: grade.scope, can_price: grade.price, can_confirm: grade.confirm, can_close: grade.close, can_edit_others: grade.editOthers }
		: grant.grade === null
			? grant.screens[screen.id]
			: undefined;
	if (!role) return null;
	if (adminOnly(screen) && grade && grade.id !== 'admin') return { ...role, scope: 'read' };
	return screen.module === 'system' && grant.grade !== 'admin' ? { ...role, scope: 'read' } : role;
}

/** 화면마다 그 화면을 열 수 있는 권한만 모아 더 넓은 쪽을 쓴다. */
export function combine(grants: Grant[]): Permissions {
	return Object.fromEntries(
		SCREENS.map((screen) => {
			const usable = grants.map((g) => roleOn(g, screen)).filter((r) => r !== null);
			const access: ScreenAccess = {
				scope: usable.some((r) => r.scope === 'write') ? 'write' : usable.length > 0 ? 'read' : null,
				price: usable.some((r) => r.can_price),
				confirm: usable.some((r) => r.can_confirm),
				close: usable.some((r) => r.can_close),
				editOthers: usable.some((r) => r.can_edit_others)
			};
			if (needsPrice(screen) && !access.price) access.scope = null;
			return [screen.id, access];
		})
	) as Permissions;
}

export async function loadGrants(reader: Reader, userId: number): Promise<Grant[]> {
	const mine = await reader
		.select({ role: roles })
		.from(user_roles)
		.innerJoin(roles, eq(roles.id, user_roles.role_id))
		.where(eq(user_roles.user_id, userId));
	const rows = await reader
		.select({ row: role_screens })
		.from(role_screens)
		.innerJoin(user_roles, eq(user_roles.role_id, role_screens.role_id))
		.where(eq(user_roles.user_id, userId));
	return mine.map(({ role }) => ({ ...role, screens: screensOf(rows.map((r) => r.row), role.id) }));
}

/** role_screens의 행을 화면별 권한으로 바꾼다. */
export const screensOf = (rows: (typeof role_screens.$inferSelect)[], role: number): Record<string, ScreenRole> =>
	Object.fromEntries(
		rows.filter((r) => r.role_id === role).map(({ role_id: _, screen, ...r }) => [screen, r as ScreenRole])
	);

export const isAnyAdmin = (grants: Grant[]) => grants.some((g) => g.grade === 'admin');

/** 화면 권한이 없으면 403으로 멈춘다. */
export function requireScreen(event: RequestEvent, screen: ScreenId, scope: Scope): ScreenAccess {
	const access = event.locals.permissions?.[screen];
	if (!event.locals.user || !access?.scope) error(403, '이 화면을 볼 권한이 없습니다.');
	if (scope === 'write' && access.scope !== 'write') error(403, '이 화면에서 저장할 권한이 없습니다.');
	return access;
}
