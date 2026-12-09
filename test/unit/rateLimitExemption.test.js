const test = require("node:test");
const assert = require("node:assert/strict");
const { isSameHostRequest, normalizeAddress, trustedAddresses } = require("../../src/utils/rateLimitExemption");

test("the website's own server is not rate limited, in IPv4, IPv4-mapped and IPv6 form", () => {
  const trusted = trustedAddresses({});
  for (const ip of ["187.126.11.138", "::ffff:187.126.11.138", "2a02:4780:7e:29d7::1", "127.0.0.1", "::1"]) {
    assert.equal(isSameHostRequest({ ip }, trusted), true, ip);
  }
});

test("visitors and requests without an address stay rate limited", () => {
  const trusted = trustedAddresses({});
  for (const ip of ["108.52.114.135", "::ffff:93.88.113.37", "2001:db8::1", "", undefined]) {
    assert.equal(isSameHostRequest({ ip }, trusted), false, String(ip));
  }
  assert.equal(isSameHostRequest(undefined, trusted), false);
});

test("extra trusted addresses can be added by environment", () => {
  const trusted = trustedAddresses({ RATE_LIMIT_TRUSTED_IPS: " 203.0.113.7 , ,2001:DB8::2" });
  assert.equal(isSameHostRequest({ ip: "203.0.113.7" }, trusted), true);
  assert.equal(isSameHostRequest({ ip: "2001:db8::2" }, trusted), true);
  assert.equal(normalizeAddress(" ::FFFF:10.0.0.1 "), "10.0.0.1");
});
