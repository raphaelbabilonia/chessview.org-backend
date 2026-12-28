const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { reportEventIndexes } = require("../../src/services/eventIndexStatus");

const source = {
  key: { sourceKeys: 1 },
  unique: true,
  partialFilterExpression: { sourceKeys: { $exists: true } }
};
const family = {
  key: { canonicalFamilyKey: 1 },
  unique: true,
  partialFilterExpression: { canonicalFamilyKey: { $type: "string" } }
};

async function read(rows) {
  const calls = [];
  const records = [];
  const collection = {
    listIndexes(options) {
      calls.push(options);
      return { toArray: async () => rows };
    }
  };
  const logger = {
    info: (event, fields) => records.push({ event, ...fields }),
    warn: (event, fields) => records.push({ event, ...fields })
  };
  await reportEventIndexes(collection, logger);
  assert.deepEqual(calls, [{ maxTimeMS: 1000 }]);
  assert.equal(records.length, 1);
  return records[0];
}

describe("event lookup indexes at startup", () => {
  it("reports exact visible definitions without passing through names or filters", async () => {
    const row = await read([
      { key: { _id: 1 } }, { ...source, name: "untrusted" }, family,
      { key: { dedupeKey: 1 } }, { key: { "source.name": 1, "source.originalId": 1 } },
      { key: { "source.url": 1 } }
    ]);
    assert.deepEqual(row, {
      event: "event.indexes", source: "reviewed", family: "reviewed",
      dedupe: "present", origin: "present", listing: "present"
    });
  });

  it("distinguishes hidden, reversed, incomplete and different indexes from reviewed ones", async () => {
    const row = await read([
      { ...source, hidden: true }, { ...family, unique: false },
      { key: { "source.originalId": 1, "source.name": 1 } },
      { key: { dedupeKey: 1, extra: 1 } }, { key: { "source.url": 1 }, buildUUID: "in progress" }
    ]);
    assert.deepEqual(row, {
      event: "event.indexes", source: "unavailable", family: "other",
      dedupe: "absent", origin: "absent", listing: "unavailable"
    });
  });

  it("compares the filter and options and prefers an exact definition regardless of order", async () => {
    for (const change of [
      { partialFilterExpression: { sourceKeys: { $exists: true }, other: "untrusted" } },
      { collation: { locale: "en" } }, { sparse: true }, { unique: false }
    ]) {
      const altered = { ...source, ...change };
      assert.equal((await read([altered])).source, "other");
      assert.equal((await read([source, altered])).source, "reviewed");
      assert.equal((await read([altered, source])).source, "reviewed");
    }
  });

  it("treats a failed read or empty response as unknown without logging the cause", async () => {
    const expected = { event: "event.indexes_unknown" };
    assert.deepEqual(await read([]), expected);
    assert.deepEqual(await read([null]), expected);
    assert.deepEqual(await read([{ name: "untrusted" }]), expected);
    for (const fail of [
      () => { throw new Error("untrusted"); },
      () => ({ toArray: async () => { throw new Error("untrusted"); } })
    ]) {
      const calls = [];
      await reportEventIndexes({ listIndexes: fail }, { warn: (...args) => calls.push(args) });
      assert.deepEqual(calls, [["event.indexes_unknown"]]);
    }
  });
});
