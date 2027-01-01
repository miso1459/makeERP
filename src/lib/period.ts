/** 주소의 기간 조건. 없으면 지난달부터 다음 달까지다. */
export function readPeriod(url: URL, today: string, unit: 'date' | 'month' = 'date') {
	const [year, month] = today.split('-').map(Number);
	const shift = (months: number, day: number) => new Date(Date.UTC(year, month - 1 + months, day)).toISOString().slice(0, 10);
	const length = unit === 'month' ? 7 : 10;
	const pattern = unit === 'month' ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}-\d\d-\d\d$/;
	const pick = (name: string, fallback: string) => {
		const value = url.searchParams.get(name) ?? '';
		return pattern.test(value) && !Number.isNaN(Date.parse(value)) ? value : fallback.slice(0, length);
	};
	return { from: pick('from', shift(-1, 1)), to: pick('to', unit === 'month' ? shift(0, 1) : shift(2, 0)) };
}
