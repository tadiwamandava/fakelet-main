import { BlockList, isIP } from 'node:net'

/**
 * Addresses a server-side fetch must never reach: loopback, private LAN ranges,
 * link-local (which includes cloud metadata endpoints such as 169.254.169.254),
 * carrier-grade NAT space, and everything multicast or reserved.
 *
 * Node's BlockList does the matching rather than string patterns, because one
 * address has many spellings. 127.0.0.1 can arrive as `::ffff:127.0.0.1`, which
 * the URL parser rewrites to `::ffff:7f00:1` — a pattern written for the first
 * form never sees the second. BlockList applies the IPv4 rules to both.
 */
const blocked = new BlockList()

for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4')
}

for (const [network, prefix] of [
  // Unspecified, loopback, and the deprecated IPv4-compatible form.
  ['::', 96],
  // NAT64, which carries an IPv4 address inside it.
  ['64:ff9b::', 96],
  // Unique-local, link-local, multicast.
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6')
}

/** Anything that is not a valid IP address is refused too. */
export function isBlockedAddress(ip: string): boolean {
  const family = isIP(ip)
  if (family === 0) return true

  return blocked.check(ip, family === 6 ? 'ipv6' : 'ipv4')
}
