/** 목록에서 조건과 찾는 말에 맞는 행만 고른다. */
export function filterRows<T extends Record<string, unknown>>(
	rows: T[],
	keyword: string,
	fields: (keyof T & string)[],
	values: Record<string, string> = {}
): T[] {
	const words = keyword.trim().toLowerCase().split(/\s+/).filter(Boolean);
	return rows.filter(
		(row) =>
			Object.entries(values).every(([field, value]) => !value || String(row[field]) === value) &&
			words.every((word) =>
				fields.some((field) => String(row[field] ?? '').toLowerCase().includes(word))
			)
	);
}
