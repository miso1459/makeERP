/** 여러 줄을 고치는 그리드의 상태. 저장할 때 바뀐 줄과 지운 줄만 보낸다. */
export type Line = Record<string, unknown> & { key: string; state: 'new' | 'changed' | null };
type Saved = Record<string, unknown> & { id: number; version: number };

export class LineSet {
	rows = $state.raw<Line[]>([]);
	removed = $state.raw<{ id: number; version: number }[]>([]);
	selected = $state<string | null>(null);
	/** 순번 칸을 끌어 고른 줄들 */
	picked = $state.raw<string[]>([]);
	/** 행삭제, 행복사, 행취소를 할 줄: 끌어 고른 줄이 없으면 지금 줄 */
	targets = $derived.by(() => {
		const wanted = new Set(this.picked.length ? this.picked : [this.selected]);
		return this.rows.filter((r) => wanted.has(r.key));
	});
	/** 행취소로 되돌릴 줄이 있는지 */
	revertible = $derived(this.targets.some((r) => r.state !== null));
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
		this.picked = [];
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

	remove = (rows: readonly Line[] = this.targets) => {
		if (!rows.length) return;
		const gone = new Set(rows);
		this.removed = [
			...this.removed,
			...rows.filter((r) => r.id).map((r) => ({ id: r.id as number, version: r.version as number }))
		];
		this.rows = this.rows.filter((r) => !gone.has(r));
		this.picked = [];
		this.selected = null;
	};

	/** 앞 전표에서 불러온 줄은 같은 원전표를 두 번 쓰게 되므로 복사하지 않는다. */
	copy = () => {
		const rows = this.targets.filter((r) => !r.source_line_id);
		if (rows.length) this.add(...rows);
		this.picked = [];
	};

	/** 고른 줄만 되돌린다. 고친 줄은 불러온 값으로, 추가한 줄은 지운다. */
	revert = () => {
		const keys = new Set(this.targets.map((r) => r.key));
		const origin = new Map(this.#origin.map((r) => [r.key, r]));
		this.rows = this.rows.flatMap((r) => (!keys.has(r.key) || r.state === null ? [r] : r.state === 'new' ? [] : [origin.get(r.key)!]));
		this.picked = [];
		if (!this.rows.some((r) => r.key === this.selected)) this.selected = null;
	};

	/** 지금 줄을 모두 지우고 새 줄로 바꾼다. */
	replace(list: object[]) {
		this.remove(this.rows);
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
