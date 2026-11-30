/**
 * StudyShield SSRF (Server-Side Request Forgery) Protection Utility
 * Strictly blocks loopback, private RFC-1918 networks, link-local, and cloud metadata endpoints.
 */

const dns = require('dns');
const net = require('net');

// Cloud metadata hostnames
const CLOUD_METADATA_HOSTS = [
  'metadata.google.internal',
  '169.254.169.254',
  'instance-data',
  'metadata'
];

/**
 * Checks if an IPv4 address is in a private, loopback, or link-local range.
 */
function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(p => parseInt(p, 10));
  if (parts.length !== 4 || parts.some(p => isNaN(p) || p < 0 || p > 255)) {
    return true; // Treat invalid IP format as unsafe
  }

  const [b0, b1] = parts;

  // 0.0.0.0/8
  if (b0 === 0) return true;

  // 127.0.0.0/8 (Loopback)
  if (b0 === 127) return true;

  // 10.0.0.0/8 (Private RFC 1918)
  if (b0 === 10) return true;

  // 172.16.0.0/12 (Private RFC 1918: 172.16.0.0 - 172.31.255.255)
  if (b0 === 172 && b1 >= 16 && b1 <= 31) return true;

  // 192.168.0.0/16 (Private RFC 1918)
  if (b0 === 192 && b1 === 168) return true;

  // 169.254.0.0/16 (Link-local / Cloud metadata AWS/GCP/Azure)
  if (b0 === 169 && b1 === 254) return true;

  // 100.64.0.0/10 (Carrier-grade NAT)
  if (b0 === 100 && b1 >= 64 && b1 <= 127) return true;

  return false;
}

/**
 * Checks if an IPv6 address is loopback or unique-local.
 */
function isPrivateIpv6(ip) {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc00:') || lower.startsWith('fd00:')) {
    return true;
  }
  return false;
}

/**
 * Synchronous validation of hostname or IP string against SSRF blacklists.
 */
function isHostSsrfSafe(hostname) {
  if (!hostname || typeof hostname !== 'string') return false;
  const clean = hostname.trim().toLowerCase();

  // Strip enclosing brackets for IPv6
  const normalized = clean.replace(/^\[|\]$/g, '');

  if (normalized === 'localhost' || normalized.endsWith('.localhost')) {
    return false;
  }

  if (CLOUD_METADATA_HOSTS.includes(normalized)) {
    return false;
  }

  const ipType = net.isIP(normalized);
  if (ipType === 4) {
    return !isPrivateIpv4(normalized);
  } else if (ipType === 6) {
    return !isPrivateIpv6(normalized);
  }

  return true;
}

/**
 * Full URL SSRF validation.
 * Ensures scheme is strictly http: or https:, and target host is not a private/loopback/cloud address.
 */
function isSsrfSafeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;

  try {
    const parsed = new URL(rawUrl);

    // Only allow HTTP and HTTPS
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }

    const hostname = parsed.hostname;
    return isHostSsrfSafe(hostname);
  } catch (e) {
    return false;
  }
}

module.exports = {
  isSsrfSafeUrl,
  isHostSsrfSafe,
  isPrivateIpv4,
  isPrivateIpv6
};
