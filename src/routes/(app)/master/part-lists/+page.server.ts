import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { Input, today } from '#lib/server/input.ts';
import { bomLinesOn } from '#lib/server/master/bom.ts';
import { listPartLines, listPartLists, removePartList, savePartList } from '#lib/server/master/part-lists.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const lists = await listPartLists(db());
	const list = lists.find((l) => l.id === Number(url.searchParams.get('id'))) ?? null;
	return {
		lists,
		list,
		lines: list ? await listPartLines(db(), list.id) : [],
		today: today(),
		writable: locals.permissions!['part-lists'].scope === 'write'
	};
};

export const actions = {
	save: screenAction('part-lists', 'write', (input, { actor }) => savePartList(actor, input)),
	remove: screenAction('part-lists', 'write', (input, { actor }) => removePartList(actor, input)),
	loadBom: screenAction('part-lists', 'read', async (data) => {
		const input = new Input(data);
		const item = input.id('item_id', '가공 품목');
		const date = input.date('date', '기준일');
		input.done();
		return bomLinesOn(db(), item, date);
	})
};
