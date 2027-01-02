/** 여러 줄을 고치는 그리드의 상태. 저장할 때 바뀐 줄과 지운 줄만 보낸다. */
export type Line = Record<string, unknown> & { key: string; state: 'new' | 'changed' | null };
type Saved = Record<string, unknown> & { id: number; version: number };

export class LineSet {
	rows = $state.raw<Line[]>([]);
	removed = $state.raw<{ id: number; version: number }[]>([]);
	selected = $state<string | null>(null);
	dirty = $derived(this.removed.length > 0 || this.rows.some((r) => r.state !== null));
	#origin: Line[] = [];
	#next = 1;
	#derive: (row: Line) => Partial<Line>;

	/** derive는 다른 칸에서 계산하는 칸(실소요량 등)을 채운다. */
	constructor(derive: (row: Line) => object = () => ({})) {
		this.#derive = derive as (row: Line) => Partial<Line>;
	}

	load(rows: readonly object[]) {
		this.#origin = (rows as Saved[]).map((row) => ({ ...row, key: String(row.id), state: null }));
		this.reset();
	}

	reset() {
		this.rows = this.#origin;
		this.removed = [];
		if (!this.rows.some((r) => r.key === this.selected)) this.selected = null;
	}

	edit = (key: unknown, field: string, value: unknown) => {
		this.rows = this.rows.map((row) => {
			if (row.key !== key || String(row[field] ?? '') === String(value ?? '')) return row;
			const next: Line = { ...row, [field]: value, state: row.state ?? 'changed' };
			return { ...next, ...this.#derive(next) } as Line;
		});
	};

	add(...list: object[]) {
		const rows = list.map((values) => {
			const row: Line = {
				...(values as Record<string, unknown>),
				id: null,
				version: null,
				audit: null,
				key: `new-${this.#next++}`,
				state: 'new'
			};
			return { ...row, ...this.#derive(row) } as Line;
		});
		this.rows = [...this.rows, ...rows];
		this.selected = rows.at(-1)?.key ?? this.selected;
	}

	remove = (key = this.selected) => {
		const row = this.rows.find((r) => r.key === key);
		if (!row) return;
		if (row.id)
			this.removed = [...this.removed, { id: row.id as number, version: row.version as number }];
		this.rows = this.rows.filter((r) => r !== row);
		this.selected = null;
	};

	copy = () => {
		const row = this.rows.find((r) => r.key === this.selected);
		if (row) this.add(row);
	};

	/** 지금 줄을 모두 지우고 새 줄로 바꾼다. */
	replace(list: object[]) {
		for (const row of this.rows) this.remove(row.key);
		this.add(...list);
	}

	/** 저장할 내용. line은 오류를 알릴 때 쓰는 그리드의 줄 번호다. */
	changes() {
		return {
			rows: this.rows.map((r, i) => ({ ...r, line: i + 1 })).filter((r) => r.state !== null),
			removed: this.removed
		};
	}
}

/** 소요량 × (1 + 로스율%)를 정수로 계산해 소수 오차가 없다. 입력이 숫자가 아니면 빈칸. */
export function withLoss(qty: unknown, lossPct: unknown): string {
	const parse = (value: unknown, scale: number) => {
		const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value ?? '').replaceAll(',', '').trim() || '0');
		if (!match || (match[2] ?? '').length > scale) return null;
		return BigInt(match[1] + (match[2] ?? '').padEnd(scale, '0'));
	};
	const q = parse(qty, 6);
	const l = parse(lossPct, 2);
	if (q === null || l === null) return '';
	const digits = (q * (10000n + l)).toString().padStart(11, '0');
	const fraction = digits.slice(-10).replace(/0+$/, '');
	return digits.slice(0, -10) + (fraction ? `.${fraction}` : '');
}
