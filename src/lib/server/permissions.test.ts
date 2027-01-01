import { expect, it } from 'vitest';
import { GRADES, type GradeId, type ModuleId } from '../screens.ts';
import { combine, type Grant } from './permissions.ts';

const basic = (module: ModuleId, id: GradeId): Grant => {
	const g = GRADES.find((x) => x.id === id)!;
	return { module, grade: id, can_price: g.price, can_confirm: g.confirm, can_approve: g.approve, can_edit_others: g.editOthers, screens: {} };
};
const extra = (module: ModuleId, screens: Record<string, string>, price = false): Grant => ({
	module, grade: null, can_price: price, can_confirm: false, can_approve: false, can_edit_others: false, screens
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
	const p = combine([basic('master', 'viewer'), extra('master', { bom: 'write' })]);
	expect(p.bom.scope).toBe('write');
	expect(p.items.scope).toBe('read');
});

it('시스템 모듈은 관리자만 저장한다', () => {
	expect(combine([basic('system', 'user')]).settings.scope).toBe('read');
	expect(combine([basic('system', 'admin')]).settings.scope).toBe('write');
});
