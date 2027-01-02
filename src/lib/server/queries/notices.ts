import { and, desc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';
import { auditOf, type Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save, updateRow } from '../crud.ts';
import type { Reader } from '../db/index.ts';
import { notices, users } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input, today } from '../input.ts';

const head = { id: notices.id, title: notices.title, posted_on: notices.posted_on, is_pinned: notices.is_pinned, author: users.name };
const order = [desc(notices.is_pinned), desc(notices.posted_on), desc(notices.id)];
const shownOn = (date: string) => and(lte(notices.posted_on, date), or(isNull(notices.until_on), gte(notices.until_on, date)));

/** 등록 화면의 목록 */
export const listNotices = (reader: Reader, date = today()) =>
	reader
		.select({
			...head, audit: auditOf('notices'), version: notices.version, body: notices.body, until_on: notices.until_on,
			state: sql<string>`case when ${notices.posted_on} > ${date} then 'later' when ${notices.until_on} < ${date} then 'over' else 'on' end`
		})
		.from(notices)
		.leftJoin(users, eq(users.id, notices.created_by))
		.orderBy(...order);

/** 홈에 보일 공지의 제목. 내용은 고를 때 읽는다. */
export const homeNotices = (reader: Reader, date = today()) =>
	reader.select(head).from(notices).leftJoin(users, eq(users.id, notices.created_by)).where(shownOn(date)).orderBy(...order).limit(200);

export async function readNotice(reader: Reader, id: number, date = today()): Promise<string> {
	const [row] = await reader.select({ body: notices.body }).from(notices).where(and(eq(notices.id, id), shownOn(date)));
	if (!row) throw new AppError('내려간 공지사항입니다.');
	return row.body;
}

export function saveNotice(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.optionalId('id', '공지사항');
	const version = id ? input.int('version', '버전') : undefined;
	const values = {
		title: input.text('title', '제목', { required: true, max: 100 }),
		body: input.text('body', '내용', { max: 5000 }),
		posted_on: input.date('posted_on', '게시일'),
		until_on: input.optionalDate('until_on', '종료일'),
		is_pinned: input.bool('is_pinned')
	};
	if (values.until_on && values.until_on < values.posted_on) input.fail('until_on', '종료일이 게시일보다 빠릅니다.');
	input.done();
	return save(async (tx) =>
		id ? (await updateRow(tx, actor, notices, await lockRow(tx, notices, id, version), values)).id : (await insertRow(tx, actor, notices, values)).id
	);
}

export function removeNotice(actor: Actor, data: Record<string, unknown>) {
	const input = new Input(data);
	const id = input.id('id', '공지사항');
	const version = input.int('version', '버전');
	input.done();
	return save(async (tx) => deleteRow(tx, actor, notices, await lockRow(tx, notices, id, version)));
}
