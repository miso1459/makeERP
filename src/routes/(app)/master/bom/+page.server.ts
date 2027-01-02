import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { today } from '#lib/server/input.ts';
import { bomTree, listBom, saveBom } from '#lib/server/master/bom.ts';
import { findItem } from '#lib/server/master/items.ts';
import { routingsOf } from '#lib/server/master/routing.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const item = await findItem(db(), Number(url.searchParams.get('item')));
	// root는 왼쪽 트리의 꼭대기다. 트리에서 아래 단계를 골라도 꼭대기는 그대로 둔다.
	const root = (await findItem(db(), Number(url.searchParams.get('root')))) ?? item;
	const date = url.searchParams.get('date') ?? '';
	const on = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) ? date : today();
	return {
		item,
		root,
		date: on,
		today: today(),
		tree: root ? await bomTree(db(), root.id, on) : [],
		lines: item ? await listBom(db(), item.id) : [],
		routing: item ? (await routingsOf(db(), [item.id])).get(item.id)!.steps : [],
		writable: locals.permissions!.bom.scope === 'write'
	};
};

export const actions = {
	save: screenAction('bom', 'write', (input, { actor }) => saveBom(actor, input))
};
