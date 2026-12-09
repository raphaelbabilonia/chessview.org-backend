// The website (chessview.org) renders its pages on the same server as this API and calls
// https://api.chessview.org from there, so every visitor's page render reaches the API from one address:
// the server's own. Counted like a visitor, the whole website shared one budget of 900 calls per
// 15 minutes, and a single crawler was enough to make the API answer 429 to the website itself
// (empty pages, and a 503 sitemap that failed the production guard, 9 Dec 2026).
// Calls from the server itself are therefore not rate limited. req.ip comes from the rightmost
// X-Forwarded-For entry, which nginx sets to the real peer address, so a visitor cannot claim it.
const SAME_HOST_ADDRESSES = [
  "127.0.0.1",
  "::1",
  // KVM8, the server that hosts both chessview.org and api.chessview.org (public DNS A/AAAA records).
  "187.126.11.138",
  "2a02:4780:7e:29d7::1"
];

const normalizeAddress = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/, "$1");

const trustedAddresses = (env = process.env) =>
  new Set(
    [...SAME_HOST_ADDRESSES, ...String(env.RATE_LIMIT_TRUSTED_IPS || "").split(",")]
      .map(normalizeAddress)
      .filter(Boolean)
  );

const isSameHostRequest = (req, trusted = trustedAddresses()) => {
  const address = normalizeAddress(req?.ip);
  return Boolean(address) && trusted.has(address);
};

module.exports = { isSameHostRequest, normalizeAddress, trustedAddresses };
