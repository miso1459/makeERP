import type { Permissions } from '#lib/server/permissions.ts';
import type { users } from '#lib/server/db/schema.ts';

declare global {
	namespace App {
		interface Locals {
			/** 로그인한 사용자. 2단계 인증과 권한 대기를 마치기 전에도 들어 있다. */
			user: typeof users.$inferSelect | null;
			sessionHash: string | null;
			permissions: Permissions | null;
			/** 로그인 도중에 머물러야 하는 화면 */
			waiting: 'mfa' | 'pending' | null;
			where: { localhost: boolean; address: string | null; secure: boolean };
			systemAllowed: boolean;
		}
	}
}

export {};
