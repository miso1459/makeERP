/** 숫자 포맷: 시스템설정에서 정하는 소수 자릿수 */
import { fromQty, roundTo, scaled } from './qty.ts';

export type Formats = { qty: number; price: number; amount: number };
export type NumberKind = keyof Formats;
export const DEFAULT_FORMATS: Formats = { qty: 2, price: 2, amount: 0 };
export const FORMAT_LIMITS: Formats = { qty: 6, price: 4, amount: 2 };

/** 저장할 값을 그 자릿수로 반올림한다. */
export const fit = (value: string, scale: number) => fromQty(roundTo(scaled(value, 6), scale));
/** 입력한 글자를 반올림한다. 숫자가 아니면 그대로 두어 서버가 알리게 한다. */
export function fitTyped(value: string, scale: number): string {
	try {
		return value.trim() ? fit(value.replaceAll(',', ''), scale) : value;
	} catch {
		return value;
	}
}

const comma = (whole: string) => whole.replace(/\B(?=(\d{3})+$)/g, ',');
/** 천 단위 쉼표를 넣고 자릿수를 맞춘다. 실제 값이 더 자세하면 앞에 ≈를 붙인다. scale이 없으면 있는 그대로 보인다. */
export function showNumber(value: unknown, scale?: number): string {
	const text = String(value ?? '').trim();
	if (!/^-?\d+(\.\d+)?$/.test(text)) return text;
	if (scale === undefined) {
		const [whole, fraction] = text.split('.');
		return comma(whole) + (fraction ? `.${fraction}` : '');
	}
	const [whole, fraction = ''] = text.split('.');
	const exact = scaled(`${whole}.${fraction.slice(0, 10)}`, 10);
	const step = 10n ** BigInt(10 - scale);
	const rounded = ((exact < 0n ? -exact : exact) + step / 2n) / step;
	const digits = rounded.toString().padStart(scale + 1, '0');
	const shown = comma(scale ? digits.slice(0, -scale) : digits) + (scale ? `.${digits.slice(-scale)}` : '');
	return `${rounded * step === (exact < 0n ? -exact : exact) ? '' : '≈'}${exact < 0n && rounded > 0n ? '-' : ''}${shown}`;
}
