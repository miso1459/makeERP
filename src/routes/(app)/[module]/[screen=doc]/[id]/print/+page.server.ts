import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { docKind, docKindOf } from '#lib/doc-kinds.ts';
import type { ScreenId } from '#lib/screens.ts';
import { db } from '#lib/server/db/index.ts';
import { partners } from '#lib/server/db/schema.ts';
import { readDoc } from '#lib/server/docs/queries.ts';
import { readCompany } from '#lib/server/master/company.ts';
import { loadFormats } from '#lib/server/settings.ts';
import type { PageServerLoad } from './$types';

/** 권한은 hooks.server.ts가 화면 경로로 검사한다. */
export const load: PageServerLoad = async ({ params, locals }) => {
	const kind = docKindOf(params.screen)!.id;
	const { print } = docKind(kind);
	const { price } = locals.permissions![params.screen as ScreenId];
	const doc = print ? await readDoc(db(), kind, Number(params.id), { price }) : null;
	if (!print || !doc) error(404, '인쇄할 전표가 없습니다.');
	const [partner] = await db()
		.select({ name: partners.name, biz_no: partners.biz_no })
		.from(partners)
		.where(eq(partners.id, doc.head.partner_id!));
	return { formats: await loadFormats(db()), title: print, kind, price, head: doc.head, lines: doc.lines.filter((l) => Number(l.qty) > 0), partner, company: await readCompany(db()) };
};
