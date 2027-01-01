import { execFileSync } from 'node:child_process';

/** 서버와 같은 조건(tsx)으로 시험용 DB를 새로 만든다. */
export default () => {
	execFileSync(process.execPath, ['--import', 'tsx', 'tests/e2e/reset.ts'], { stdio: 'inherit' });
};
