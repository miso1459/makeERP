import { expect, it } from 'vitest';
import { withLoss } from '../lines.svelte.ts';
import { Input, today } from './input.ts';

it('로스율과 실소요량에 계산 오차가 없다', () => {
	expect(new Input({ p: '1' }).percent('p', '')).toBe('0.01');
	expect(new Input({ p: '12.5' }).percent('p', '')).toBe('0.125');
	expect(new Input({ p: '100' }).percent('p', '')).toBe('1.00');
	expect(withLoss('4', '1')).toBe('4.04');
	expect(withLoss('0.1', '10')).toBe('0.11');
	expect(withLoss('x', '1')).toBe('');
});

it('틀린 입력은 이유를 모두 모은다', () => {
	const input = new Input({ date: '2027-02-30', qty: '-1', code: 'A B' });
	input.date('date', '일자');
	input.decimal('qty', '수량');
	input.code('code', '코드');
	expect(() => input.done()).toThrowError(
		expect.objectContaining({ fields: { date: expect.any(String), qty: expect.any(String), code: expect.any(String) } })
	);
});

it('오늘은 서울 시간이다', () => expect(today(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01'));
