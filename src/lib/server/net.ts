import { networkInterfaces } from 'node:os';
import type { Socket } from 'node:net';
import type { RequestEvent } from '@sveltejs/kit';
import ipaddr from 'ipaddr.js';
import { env } from './env.ts';

/** 서버에서 직접 접속하는 포트. HTTPS 프록시는 3001번만 쓴다. */
export const LOCAL_PORT = 3000;
export const PROXY_PORT = 3001;

/** 접속 정보. 포트와 상대 주소는 소켓에서 읽으므로 헤더로 속일 수 없다. */
export type Connection = {
	port: number | null;
	peer: string | null;
	host: string;
	forwardedFor: string | null;
	hasForwardHeader: boolean;
};

export function connectionOf(event: RequestEvent, dev: boolean): Connection {
	const headers = event.request.headers;
	const socket = (event.platform as { req?: { socket?: Socket } } | undefined)?.req?.socket;
	return {
		port: socket?.localPort ?? (dev ? LOCAL_PORT : null),
		peer: socket?.remoteAddress ?? (dev ? event.getClientAddress() : null),
		host: headers.get('host') ?? '',
		forwardedFor: headers.get('x-forwarded-for'),
		hasForwardHeader: [...headers.keys()].some(
			(name) => name.startsWith('x-forwarded-') || name === 'forwarded' || name === 'x-real-ip'
		)
	};
}

/** IPv4를 담은 IPv6(::ffff:127.0.0.1)는 IPv4로 본다. 주소가 아니면 null. */
export function parseIp(text: string | null | undefined) {
	try {
		return text ? ipaddr.process(text.trim()) : null;
	} catch {
		return null;
	}
}

const isLoopback = (text: string | null) => parseIp(text)?.range() === 'loopback';
const hostName = (host: string) => host.toLowerCase().replace(/:\d+$/, '');

/** 서버에서 localhost나 127.0.0.1로 직접 접속했을 때만 참이다. */
export const isLocalhost = (c: Connection) =>
	c.port === LOCAL_PORT &&
	isLoopback(c.peer) &&
	['localhost', '127.0.0.1'].includes(hostName(c.host)) &&
	!c.hasForwardHeader;

/** 접속한 사람의 주소. 믿을 수 있게 알 수 없으면 null이다. */
export function clientAddress(c: Connection, trustedProxies: string[]): string | null {
	if (c.port === LOCAL_PORT) return c.hasForwardHeader ? null : (parseIp(c.peer)?.toString() ?? null);
	if (c.port !== PROXY_PORT) return null;

	const trusted = new Set(trustedProxies.map((ip) => parseIp(ip)?.toString()).filter(Boolean));
	if (!trusted.has(parseIp(c.peer)?.toString())) return null;
	for (const part of (c.forwardedFor ?? '').split(',').reverse()) {
		const ip = parseIp(part)?.toString();
		if (!ip) return null;
		if (!trusted.has(ip)) return ip;
	}
	return null;
}

/** "192.168.10.0/24"나 주소 하나를 정리한다. 틀리면 null. */
export function normalizeCidr(text: string): string | null {
	try {
		const [address, bits] = text.includes('/')
			? ipaddr.parseCIDR(text.trim())
			: [ipaddr.parse(text.trim()), null];
		const size = address.kind() === 'ipv4' ? 32 : 128;
		const prefix = bits ?? size;
		const network =
			address.kind() === 'ipv4'
				? ipaddr.IPv4.networkAddressFromCIDR(`${address}/${prefix}`)
				: ipaddr.IPv6.networkAddressFromCIDR(`${address}/${prefix}`);
		return `${network}/${prefix}`;
	} catch {
		return null;
	}
}

export function inCidr(address: string, cidr: string): boolean {
	const ip = parseIp(address);
	try {
		const [network, bits] = ipaddr.parseCIDR(cidr);
		return !!ip && ip.kind() === network.kind() && ip.match(network, bits);
	} catch {
		return false;
	}
}

/** 서버 네트워크 카드의 IP 대역 */
export const serverSubnets = () => [
	...new Set(
		Object.values(networkInterfaces())
			.flatMap((list) => list ?? [])
			.filter((i) => !i.internal && i.cidr && !i.address.startsWith('fe80'))
			.map((i) => normalizeCidr(i.cidr!))
			.filter((cidr) => cidr !== null)
	)
];

export type NetworkRule = {
	system_external: boolean;
	allow_server_subnet: boolean;
	networks: string[];
};

/** 시스템 메뉴(사용자, 권한, 시스템설정)를 열 수 있는 접속인지 검사한다. */
export function systemMenuAllowed(
	rule: NetworkRule,
	where: { localhost: boolean; address: string | null },
	subnets: string[] = serverSubnets()
): boolean {
	if (where.localhost) return true;
	if (!where.address) return false;
	if (rule.system_external) return true;
	const allowed = rule.allow_server_subnet ? [...rule.networks, ...subnets] : rule.networks;
	return allowed.some((cidr) => inCidr(where.address!, cidr));
}

export function whereFrom(event: RequestEvent, dev: boolean) {
	const connection = connectionOf(event, dev);
	return {
		localhost: isLocalhost(connection),
		address: clientAddress(connection, env().trustedProxies),
		secure: connection.port === PROXY_PORT
	};
}
