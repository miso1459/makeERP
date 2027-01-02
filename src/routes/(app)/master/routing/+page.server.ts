import { noted, screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { today } from '#lib/server/input.ts';
import { bomTree } from '#lib/server/master/bom.ts';
import { processCodes } from '#lib/server/master/codes.ts';
import { findItem } from '#lib/server/master/items.ts';
import { listRouting, listStandardLines, routingsOf, saveRouting } from '#lib/server/master/routing.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const item = await findItem(db(), Number(url.searchParams.get('item')));
	// root는 왼쪽 트리의 꼭대기다. 트리에서 아래 단계를 골라도 꼭대기는 그대로 둔다.
	const root = (await findItem(db(), Number(url.searchParams.get('root')))) ?? item;
	const tree = root ? await bomTree(db(), root.id, today()) : [];
	const routings = await routingsOf(db(), [...new Set([...tree.map((n) => n.item_id), ...(item ? [item.id] : [])])]);
	const standard = item ? routings.get(item.id)!.standard_id : null;
	return {
		item,
		root,
		tree,
		routings,
		lines: item ? await listRouting(db(), item.id) : [],
		standard: standard ? await listStandardLines(db(), standard) : [],
		processes: await processCodes.list(db()),
		writable: locals.permissions!.routing.scope === 'write'
	};
};

export const actions = {
	save: screenAction('routing', 'write', (input, { actor }) => noted((notes) => saveRouting(actor, input, notes)))
};
