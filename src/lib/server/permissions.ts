import { error, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { SCREENS, type ModuleId, type ScreenId } from '../screens.ts';
import type { Reader } from './db/index.ts';
import { role_screens, roles, user_roles } from './db/schema.ts';

export type Scope = 'read' | 'write';
export type ScreenAccess = {
	scope: Scope | null;
	price: boolean;
	confirm: boolean;
	approve: boolean;
	editOthers: boolean;
};
export type Grant = {
	module: string;
	grade: string | null;
	can_price: boolean;
	can_confirm: boolean;
	can_approve: boolean;
	can_edit_others: boolean;
	screens: Record<string, string>;
};
export type Permissions = Record<ScreenId, ScreenAccess>;

/** 권한 하나가 이 화면에 주는 범위. 시스템 모듈은 관리자 등급만 저장할 수 있다. */
function scopeOf(grant: Grant, screen: { id: string; module: ModuleId }): Scope | null {
	if (grant.module !== screen.module) return null;
	const scope = grant.grade
		? grant.grade === 'admin' || grant.grade === 'user'
			? 'write'
			: 'read'
		: ((grant.screens[screen.id] as Scope | undefined) ?? null);
	return scope === 'write' && screen.module === 'system' && grant.grade !== 'admin' ? 'read' : scope;
}

/** 화면마다 그 화면을 열 수 있는 권한만 모아 더 넓은 쪽을 쓴다. */
export function combine(grants: Grant[]): Permissions {
	return Object.fromEntries(
		SCREENS.map((screen) => {
			const usable = grants.filter((g) => scopeOf(g, screen));
			const access: ScreenAccess = {
				scope: usable.some((g) => scopeOf(g, screen) === 'write')
					? 'write'
					: usable.length > 0
						? 'read'
						: null,
				price: usable.some((g) => g.can_price),
				confirm: usable.some((g) => g.can_confirm),
				approve: usable.some((g) => g.can_approve),
				editOthers: usable.some((g) => g.can_edit_others)
			};
			// 단가를 볼 수 없으면 단가 이력 화면 자체를 열 수 없다.
			if (screen.id === 'prices' && !access.price) access.scope = null;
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
	const scopes = await reader
		.select({ role_id: role_screens.role_id, screen: role_screens.screen, scope: role_screens.scope })
		.from(role_screens)
		.innerJoin(user_roles, eq(user_roles.role_id, role_screens.role_id))
		.where(eq(user_roles.user_id, userId));
	return mine.map(({ role }) => ({
		...role,
		screens: Object.fromEntries(
			scopes.filter((s) => s.role_id === role.id).map((s) => [s.screen, s.scope])
		)
	}));
}

export const isAnyAdmin = (grants: Grant[]) => grants.some((g) => g.grade === 'admin');

/** 화면 권한이 없으면 403으로 멈춘다. */
export function requireScreen(event: RequestEvent, screen: ScreenId, scope: Scope): ScreenAccess {
	const access = event.locals.permissions?.[screen];
	if (!event.locals.user || !access?.scope) error(403, '이 화면을 볼 권한이 없습니다.');
	if (scope === 'write' && access.scope !== 'write') error(403, '이 화면에서 저장할 권한이 없습니다.');
	return access;
}
