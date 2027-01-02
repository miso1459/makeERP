import { TARGET, type Col } from './columns.ts';
import { STATE_COLUMN } from './line-form.svelte.ts';

type Process = { id: number; code: string; name: string; is_active: boolean };

/** 공정 줄의 열. 품목별공정과 표준공정이 함께 쓴다. 이미 쓰는 공정은 사용안함이어도 보인다. */
export const stepColumns = (processes: readonly Process[], lines: readonly { process_id: number }[]): Col[] => [
	STATE_COLUMN,
	{ field: 'seq', header: '순서', width: 80, type: 'number', edit: true, required: true },
	{
		field: 'process_id',
		header: '공정',
		width: 240,
		edit: true,
		required: true,
		choices: processes
			.filter((p) => p.is_active || lines.some((l) => l.process_id === p.id))
			.map((p) => ({ value: String(p.id), label: `${p.code} ${p.name}` }))
	},
	{ field: 'inspect', header: '공정검사', width: 105, align: 'center', choices: TARGET, edit: true },
	{ field: 'remark', header: '비고', width: 260, edit: true }
];

export const nextSeq = (rows: readonly Record<string, unknown>[]) => Math.max(0, ...rows.map((r) => Number(r.seq) || 0)) + 10;
