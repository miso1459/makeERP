import type { BeforeNavigate } from '$app/navigation';
import { invalidateAll } from '$app/navigation';
import type { Col } from './columns.ts';
import { EditForm } from './form.svelte.ts';
import { LineSet, type Line } from './lines.svelte.ts';

/** 저장하지 않은 줄을 알려 주는 열 */
export const STATE_COLUMN: Col = {
	field: 'state',
	header: '상태',
	width: 70,
	align: 'center',
	choices: [
		{ value: 'new', label: '신규', tone: 'info' },
		{ value: 'changed', label: '수정', tone: 'warn' }
	]
};

/** 줄만 고치는 화면. 알림과 저장은 EditForm과 같다. */
export class LineForm extends EditForm<object> {
	lines: LineSet;

	constructor(rows: readonly object[], derive?: (row: Line) => object) {
		super({});
		this.lines = new LineSet(derive);
		this.lines.load(rows);
	}

	override canLeave(): boolean {
		return !this.lines.dirty || confirm('저장하지 않은 줄이 있습니다. 버리고 계속할까요?');
	}

	/** beforeNavigate에 넘겨 저장하지 않은 줄이 있으면 묻는다. */
	guard(nav: BeforeNavigate) {
		if (!nav.willUnload && !this.canLeave()) nav.cancel();
	}

	open(rows: readonly object[]) {
		this.lines.load(rows);
		this.notice = null;
	}

	async query(rows: () => readonly object[]) {
		if (!this.canLeave()) return;
		await invalidateAll();
		this.open(rows());
	}
}
