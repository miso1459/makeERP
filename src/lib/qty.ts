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

/** 소수 scale자리로 반올림한다. */
export function roundTo(value: bigint, scale: number): bigint {
	const step = 10n ** BigInt(SCALE - scale);
	return divide(value, step) * step;
}

/** 화면에서 같은 값으로 보이는 차이: 마지막 자리의 절반. 자릿수를 2보다 적게 정해도 0.005까지만 본다. */
export const halfStep = (scale: number): bigint => 10n ** BigInt(SCALE - Math.max(scale, 2)) / 2n;

/** 전표 수량과 환산값. 재고 단위 수량은 qty × factor ÷ divisor다. */
export type Ratio = { factor?: unknown; divisor?: unknown };
const parts = ({ factor, divisor }: Ratio) => [toQty(factor ?? '1'), toQty(divisor ?? '1')] as const;

/** 전표 수량을 재고 단위로 바꾼다. 나눗셈은 마지막에 한 번만 한다. */
export function toBase(qty: bigint, ratio: Ratio): bigint {
	const [factor, divisor] = parts(ratio);
	return divide(qty * factor, divisor);
}

/** 재고 단위 수량을 전표 단위로 되돌린다. slack 안에서 맞는 수 가운데 소수 자리가 가장 적은 것을 고른다. */
export function fromBase(base: bigint, ratio: Ratio, slack = 0n): bigint {
	const [factor, divisor] = parts(ratio);
	const exact = divide(base * divisor, factor);
	for (let scale = 0; scale < SCALE; scale++) {
		const near = roundTo(exact, scale);
		if (abs(toBase(near, ratio) - base) <= slack) return near;
	}
	return exact;
}

/** 전표 수량에 드는 자재: 단위당 실소요량(소수 10자리)을 곱하고 scale자리로 반올림한다. */
export function timesUnit(qty: bigint, unitQty: unknown, scale: number, ratio: Ratio = {}): bigint {
	const [factor, divisor] = parts(ratio);
	const step = 10n ** BigInt(SCALE - scale);
	return divide(qty * factor * scaled(unitQty, 10), divisor * 10n ** 10n * step) * step;
}

/** 수량 × 단가를 scale자리로 반올림한다. */
export const amountOf = (qty: unknown, price: unknown, scale: number): string =>
	fromQty(divide(toQty(qty) * toQty(price), 10n ** BigInt(2 * SCALE - scale)) * 10n ** BigInt(SCALE - scale));

export const abs = (a: bigint) => (a < 0n ? -a : a);
export const min = (a: bigint, b: bigint) => (a < b ? a : b);
