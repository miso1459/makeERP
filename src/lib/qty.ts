/** 소수를 정수(bigint)로 바꿔 계산한다. 수량은 소수 6자리까지다. */
const SCALE = 6;

export function scaled(value: unknown, scale: number): bigint {
	const match = /^(-?)(\d*)(?:\.(\d*))?$/.exec(String(value ?? '').trim() || '0');
	if (!match) throw new Error(`숫자가 아닙니다: ${value}`);
	const fraction = (match[3] ?? '').padEnd(scale, '0');
	if (/[1-9]/.test(fraction.slice(scale))) throw new Error(`소수 자리가 너무 많습니다: ${value}`);
	const n = BigInt((match[2] || '0') + fraction.slice(0, scale));
	return match[1] ? -n : n;
}

/** 0에서 먼 쪽으로 반올림하는 나눗셈 */
export function divide(value: bigint, by: bigint): bigint {
	const half = by / 2n;
	return value < 0n ? -((-value + half) / by) : (value + half) / by;
}

export const toQty = (value: unknown): bigint => scaled(value, SCALE);

export function fromQty(value: bigint, scale = SCALE): string {
	const digits = (value < 0n ? -value : value).toString().padStart(scale + 1, '0');
	const fraction = digits.slice(-scale).replace(/0+$/, '');
	return `${value < 0n ? '-' : ''}${digits.slice(0, -scale)}${fraction ? `.${fraction}` : ''}`;
}

/** 전표 수량 × 환산값 */
export const timesFactor = (qty: unknown, factor: unknown): bigint =>
	divide(toQty(qty) * toQty(factor), 10n ** 6n);

/** 단위당 실소요량(소수 10자리) × 생산 수량 */
export const timesUnit = (qty: bigint, unitQty: unknown): bigint =>
	divide(qty * scaled(unitQty, 10), 10n ** 10n);

/** 수량 × 단가를 원 미만에서 반올림한다. */
export const amountOf = (qty: unknown, price: unknown): string =>
	divide(toQty(qty) * scaled(price, 4), 10n ** 10n).toString();

export const min = (a: bigint, b: bigint) => (a < b ? a : b);
