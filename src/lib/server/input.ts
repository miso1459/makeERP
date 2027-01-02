import { AppError } from './errors.ts';

/**
 * 입력 값 검사. 틀린 입력을 모두 모았다가 done()에서 한 번에 알린다.
 * 소수는 JavaScript 숫자로 바꾸지 않고 문자열 그대로 DB에 넘긴다.
 */
export class Input {
	#data: Record<string, unknown>;
	#errors: Record<string, string> = {};

	constructor(data: unknown) {
		this.#data = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
	}

	fail(field: string, message: string) {
		this.#errors[field] ??= message;
	}

	done() {
		const messages = Object.values(this.#errors);
		if (messages.length > 0) throw new AppError(messages.join(' '), this.#errors);
	}

	raw(field: string): string {
		const value = this.#data[field];
		return value === null || value === undefined ? '' : String(value).trim();
	}

	text(field: string, label: string, { max = 200, required = false } = {}): string {
		const value = this.raw(field);
		if (required && !value) this.fail(field, `${label} 값을 입력하세요.`);
		if (value.length > max) this.fail(field, `${label}: ${max}자까지 쓸 수 있습니다.`);
		return value;
	}

	/** 코드는 앞뒤 공백이 없고 줄바꿈이나 탭이 들어가지 않는다. */
	code(field: string, label: string): string {
		const value = this.text(field, label, { max: 50, required: true });
		if (/\s/.test(value)) this.fail(field, `${label}에는 빈칸을 쓸 수 없습니다.`);
		return value;
	}

	choice<T extends string>(field: string, label: string, options: readonly T[]): T {
		const value = this.raw(field) as T;
		if (!value) this.fail(field, `${label} 값을 고르세요.`);
		else if (!options.includes(value)) this.fail(field, `${label}: 고를 수 없는 값입니다.`);
		return value;
	}

	optionalChoice<T extends string>(
		field: string,
		label: string,
		options: readonly T[]
	): T | null {
		return this.raw(field) ? this.choice(field, label, options) : null;
	}

	bool(field: string): boolean {
		const value = this.#data[field];
		return value === true || value === 'true';
	}

	id(field: string, label: string): number {
		const value = Number(this.raw(field));
		if (!Number.isSafeInteger(value) || value <= 0) this.fail(field, `${label} 값을 고르세요.`);
		return value;
	}

	optionalId(field: string, label: string): number | null {
		return this.raw(field) ? this.id(field, label) : null;
	}

	int(field: string, label: string, { min = 0, max = 99999 } = {}): number {
		const text = this.raw(field);
		const value = Number(text);
		if (!/^-?\d+$/.test(text) || value < min || value > max)
			this.fail(field, `${label}: ${min}부터 ${max}까지의 정수를 입력하세요.`);
		return value;
	}

	optionalInt(field: string, label: string, range?: { min?: number; max?: number }) {
		return this.raw(field) ? this.int(field, label, range) : null;
	}

	/** 정수 12자리, 소수 scale자리까지의 0 이상인 수 */
	decimal(field: string, label: string, { scale = 6, positive = false, digits = 12 } = {}): string {
		const value = this.raw(field).replaceAll(',', '');
		if (!value) this.fail(field, `${label} 값을 입력하세요.`);
		else if (!new RegExp(`^\\d{1,${digits}}(\\.\\d{1,${scale}})?$`).test(value))
			this.fail(field, `${label}: 0 이상의 숫자를 소수 ${scale}자리까지 입력하세요.`);
		else if (positive && !/[1-9]/.test(value)) this.fail(field, `${label}: 0보다 커야 합니다.`);
		return value;
	}

	optionalDecimal(field: string, label: string, options?: { scale?: number }) {
		return this.raw(field) ? this.decimal(field, label, options) : null;
	}

	/** 로스율(%)을 비율로 바꾼다. 자리만 옮기므로 계산 오차가 없다: 1.25 → 0.0125 */
	percent(field: string, label: string): string {
		if (!this.raw(field)) return '0';
		const value = this.decimal(field, label, { scale: 2, digits: 3 });
		const [whole, fraction = ''] = value.split('.');
		const digits = whole.padStart(3, '0');
		return `${digits.slice(0, -2)}.${digits.slice(-2)}${fraction}`;
	}

	date(field: string, label: string): string {
		const value = this.raw(field);
		const parsed = new Date(`${value}T00:00:00Z`);
		if (!value) this.fail(field, `${label} 값을 입력하세요.`);
		else if (
			!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
			Number.isNaN(parsed.getTime()) ||
			parsed.toISOString().slice(0, 10) !== value
		)
			this.fail(field, `${label}: 2027-01-31처럼 입력하세요.`);
		return value;
	}

	optionalDate(field: string, label: string): string | null {
		return this.raw(field) ? this.date(field, label) : null;
	}

	period(): { start_date: string; end_date: string | null } {
		const start_date = this.date('start_date', '사용시작일');
		const end_date = this.optionalDate('end_date', '사용종료일');
		if (end_date && end_date < start_date)
			this.fail('end_date', '사용종료일이 사용시작일보다 빠릅니다.');
		return { start_date, end_date };
	}
}

/** 서울 시간의 오늘 (YYYY-MM-DD) */
export const today = (now = new Date()) =>
	new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(now);
