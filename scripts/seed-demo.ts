import './env.ts';
import { closeDb } from '#lib/server/db/index.ts';
import { seedDemoDocs } from '#lib/server/demo-docs.ts';
import { seedDemo } from '#lib/server/demo.ts';

console.log(
	(await seedDemo())
		? '가상 예시 자료를 넣었습니다.'
		: '품목이 이미 있어 예시 자료를 넣지 않았습니다.'
);
console.log(
	(await seedDemoDocs())
		? '가상 전표를 넣었습니다.'
		: '전표가 이미 있어 가상 전표를 넣지 않았습니다.'
);
await closeDb();
