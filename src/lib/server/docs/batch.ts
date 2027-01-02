import { eq, inArray } from 'drizzle-orm';
import { docKind, isAuto, type DocKindId } from '../../doc-kinds.ts';
import { fit } from '../../formats.ts';
import { fromQty, halfStep, toQty } from '../../qty.ts';
import { save } from '../crud.ts';
import { db, type Tx } from '../db/index.ts';
import { doc_lines, docs, partners } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input } from '../input.ts';
import { loadFormats, loadSettings } from '../settings.ts';
import { lockPosting } from '../stock/post.ts';
import { confirmIn, storeDoc, type Who } from './core.ts';
import { listSources, SOURCE_LIMIT } from './queries.ts';

export type BatchResult = {
	partner_id: number;
	partner_name: string;
	line_count: number;
	ok: boolean;
	id: number | null;
	no: string;
	status: string;
	message: string;
};
type Picked = Record<string, unknown> & { source_line_id: number; left_qty: string; draft_qty: string; qty: string };

const pickLine = (row: Record<string, unknown>): Picked => {
	const line = new Input(row);
	const read = {
		source_line_id: line.id('source_line_id', '원전표'),
		qty: line.decimal('qty', '수량'),
		left_qty: line.decimal('left_qty', '잔량'),
		draft_qty: line.decimal('draft_qty', '작성 중')
	};
	line.done();
	// 나머지 칸은 storeDoc이 검사한다.
	const { lot_no, vendor_lot, expiry, stock_state, remark } = row;
	return { ...read, lot_no, vendor_lot, expiry, stock_state, remark };
};

/** 고른 줄을 거래처마다 전표 하나로 만든다. 거래처마다 따로 저장하므로 한 곳이 실패해도 나머지는 남는다. */
export async function saveBatch(who: Who, kind: DocKindId, data: Record<string, unknown>): Promise<BatchResult[]> {
	const def = docKind(kind);
	if (!def.batch) throw new AppError('일괄 처리를 할 수 없는 전표입니다.', {}, 404);
	const input = new Input(data);
	const head = {
		doc_date: input.date('doc_date', def.date),
		warehouse_id: input.id('warehouse_id', def.warehouses![0]),
		remark: input.text('remark', '비고')
	};
	input.done();
	const rows = (Array.isArray(data.rows) ? data.rows : []).map(pickLine);
	if (rows.length === 0) throw new AppError('처리할 줄을 고르세요.');
	if (rows.length > SOURCE_LIMIT) throw new AppError('한 번에 2,000줄까지 처리할 수 있습니다.');
	if (new Set(rows.map((r) => r.source_line_id)).size < rows.length) throw new AppError('같은 줄이 두 번 들어 있습니다.');

	// 거래처는 화면이 보낸 값이 아니라 원전표에서 정한다.
	const owners = await db()
		.select({ line: doc_lines.id, partner_id: partners.id, name: partners.name })
		.from(doc_lines)
		.innerJoin(docs, eq(docs.id, doc_lines.doc_id))
		.innerJoin(partners, eq(partners.id, docs.partner_id))
		.where(inArray(doc_lines.id, rows.map((r) => r.source_line_id)));
	const owner = new Map(owners.map((o) => [o.line, o]));
	if (owner.size < rows.length) throw new AppError('불러온 전표를 찾을 수 없습니다. 다시 조회하세요.');

	const results: BatchResult[] = [];
	for (const [partner_id, lines] of Map.groupBy(rows, (r) => owner.get(r.source_line_id)!.partner_id)) {
		const result = { partner_id, partner_name: owner.get(lines[0].source_line_id)!.name, line_count: lines.length };
		try {
			results.push({ ...result, ok: true, ...(await save((tx) => one(tx, who, kind, { ...head, partner_id }, lines))) });
		} catch (problem) {
			// 먼저 저장한 거래처의 결과를 잃지 않도록 어떤 오류도 결과에 담는다.
			if (!(problem instanceof AppError)) console.error(problem);
			const message = problem instanceof AppError ? problem.message : '처리하지 못했습니다. 다시 조회한 뒤 시도하세요.';
			results.push({ ...result, ok: false, id: null, no: '', status: '', message });
		}
	}
	return results;
}

async function one(tx: Tx, who: Who, kind: DocKindId, head: { doc_date: string; partner_id: number }, lines: Picked[]) {
	await lockPosting(tx);
	const now = await listSources(tx, kind, {
		partner_id: head.partner_id,
		warehouse_id: null,
		date: head.doc_date,
		price: false,
		batch: { lines: lines.map((l) => l.source_line_id) }
	});
	const { qty: scale } = await loadFormats(tx);
	const ready = lines.map((line) => {
		const source = now.find((s) => s.source_line_id === line.source_line_id);
		if (!source)
			throw new AppError('이미 처리했거나, 끝냈거나, 처리일보다 날짜가 늦은 원전표가 있습니다. 다시 조회하세요.');
		const at = `${source.source_no} ${source.item_code}: `;
		const [left, draft] = [toQty(source.left_qty), toQty(source.draft_qty)];
		if (left !== toQty(line.left_qty) || draft !== toQty(line.draft_qty))
			throw new AppError(`${at}조회한 뒤에 잔량이 바뀌었습니다. 다시 조회하세요.`);
		if (toQty(fit(line.qty, scale)) > left - draft + halfStep(scale))
			throw new AppError(`${at}처리할 수 있는 수량(${fromQty(left - draft)} ${source.unit})보다 많습니다.`);
		const { left_qty: _, draft_qty: __, ...rest } = line;
		return { ...rest, item_id: source.item_id, unit: source.unit };
	});
	const doc = await storeDoc(tx, who, kind, { ...head, lines: ready });
	const auto = isAuto(kind, (await loadSettings(tx)).auto_confirm);
	const message = auto ? await confirmIn(tx, who, kind, doc.id, undefined, true) : '';
	const [saved] = await tx.select({ status: docs.status }).from(docs).where(eq(docs.id, doc.id));
	return { id: doc.id, no: doc.no, status: saved.status, message };
}
