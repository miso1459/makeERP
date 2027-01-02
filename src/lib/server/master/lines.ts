import type { Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, updateRow } from '../crud.ts';
import type { Tx } from '../db/index.ts';
import { AppError } from '../errors.ts';

/** 화면이 보내는 여러 줄의 변경: 바뀐 줄과 지운 줄만 담는다. */
export type LineChanges = {
	rows: Record<string, unknown>[];
	removed: { id: number; version: number }[];
};

export function readChanges(data: Record<string, unknown>): LineChanges {
	const rows = Array.isArray(data.rows) ? (data.rows as Record<string, unknown>[]) : [];
	const removed = (Array.isArray(data.removed) ? data.removed : []).map((r) => ({
		id: Number(r.id),
		version: Number(r.version)
	}));
	if (rows.length + removed.length > 5000) throw new AppError('한 번에 5,000줄까지 저장할 수 있습니다.');
	return { rows, removed };
}

/** 줄마다 읽고, 틀리면 몇 번째 줄인지 알린다. */
export function readLines<T>(
	rows: Record<string, unknown>[],
	read: (row: Record<string, unknown>) => T
): T[] {
	return rows.map((row, index) => {
		try {
			return read(row);
		} catch (error) {
			if (error instanceof AppError)
				throw new AppError(`${Number(row.line) || index + 1}번 줄: ${error.message}`, error.fields);
			throw error;
		}
	});
}

type Table = Parameters<typeof lockRow>[1];
type Line = { id: number | null; version?: number; values: Record<string, unknown> };

/** 지우기 → 고치기 → 더하기 순서로 저장한다. belongs는 그 줄이 이 문서의 것인지 확인한다. */
export async function applyLines(
	tx: Tx,
	actor: Actor,
	table: Table,
	lines: Line[],
	removed: LineChanges['removed'],
	parent: Record<string, unknown>
) {
	const lock = async (id: number, version: number | undefined) => {
		const row = await lockRow(tx, table, id, version ?? -1);
		for (const [key, value] of Object.entries(parent))
			if ((row as Record<string, unknown>)[key] !== value)
				throw new AppError('다른 문서의 줄이 섞여 있습니다. 다시 조회하세요.');
		return row;
	};
	for (const { id, version } of removed) await deleteRow(tx, actor, table, await lock(id, version));
	for (const { id, version, values } of lines)
		if (id) await updateRow(tx, actor, table, await lock(id, version), values as never);
	for (const { id, values } of lines)
		if (!id) await insertRow(tx, actor, table, { ...values, ...parent } as never);
}
