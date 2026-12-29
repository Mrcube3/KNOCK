/**
 * The internet address of a visitor. Behind a host's proxy, every connection
 * comes from the proxy, which names the visitor in a header. Only the header
 * the host is known to set is read, because a visitor can invent any other.
 * In a list, the last entry is the one the nearest proxy added.
 */
export function visitorAddress(headers, connection, header) {
  const named = header ? String(headers[header.toLowerCase()] || '').split(',').pop().trim() : '';
  return named || connection || 'unknown';
}
