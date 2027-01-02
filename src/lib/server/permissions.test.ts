import { expect, it } from 'vitest';
import type { ScreenRole } from '../role-flags.ts';
import type { GradeId, ModuleId } from '../screens.ts';
import { combine, type Grant } from './permissions.ts';

const basic = (module: ModuleId, id: GradeId): Grant => {
	return { module, grade: id, screens: {} };
};
const extra = (module: ModuleId, screens: Record<string, Partial<ScreenRole> & { scope: 'read' | 'write' }>): Grant => ({
	module, grade: null,
	screens: Object.fromEntries(
		Object.entries(screens).map(([id, r]) => [id, { can_price: false, can_confirm: false, can_close: false, can_edit_others: false, ...r }])
	)
});

it('권한이 없으면 아무 화면도 못 연다', () =>
	expect(Object.values(combine([])).every((a) => a.scope === null)).toBe(true));

it('다른 모듈의 관리자 권한은 기준정보에 영향을 주지 않는다', () => {
	const p = combine([basic('sales', 'admin'), basic('master', 'limited')]);
	expect(p.items).toMatchObject({ scope: 'read', price: false, confirm: false });
	expect(p.prices.scope).toBeNull();
	expect(p.users.scope).toBeNull();
});

it('추가 권한은 고른 화면만 넓힌다', () => {
	const p = combine([basic('master', 'viewer'), extra('master', { bom: { scope: 'write' } })]);
	expect(p.bom.scope).toBe('write');
	expect(p.items.scope).toBe('read');
});

it('추가 권한의 확정과 단가는 그 프로그램에만 적용한다', () => {
	const p = combine([basic('sales', 'user'), extra('sales', { 'sales-orders': { scope: 'write', can_confirm: true } })]);
	expect(p['sales-orders']).toMatchObject({ confirm: true, editOthers: true });
	expect(p.shipments).toMatchObject({ scope: 'write', price: true, confirm: false, close: false, editOthers: true });
});

it('시스템 모듈은 관리자만 저장한다', () => {
	expect(combine([basic('system', 'user')]).settings.scope).toBe('read');
	expect(combine([basic('system', 'admin')]).settings.scope).toBe('write');
});
