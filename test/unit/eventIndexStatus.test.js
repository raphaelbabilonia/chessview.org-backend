const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { reportEventIndexes, declareEventLookups, reportAfterInit } = require("../../src/services/eventIndexStatus");

const noLookups = { source: "absent", family: "absent", listing: "absent", day: "absent" };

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
      dedupe: "present", origin: "present", listing: "present", lookup: noLookups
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
      dedupe: "absent", origin: "absent", listing: "unavailable", lookup: noLookups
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

  it("keeps all four lookup indexes non-unique and separate from the identity migration", async () => {
    const indexes = [];
    declareEventLookups({ index: (key, options) => indexes.push({ key, ...options }) });
    const fields = ["sourceKeys", "canonicalFamilyKey", "source.url", "startDate"];
    assert.equal(indexes.length, fields.length);
    for (const field of fields) {
      const def = indexes.find(({ key }) => Object.keys(key)[0] === field);
      assert.deepEqual(Object.entries(def.key), [[field, 1], ["_id", 1]]);
      assert.deepEqual(def.partialFilterExpression, { [field]: { $exists: true } });
      assert.equal(Boolean(def.unique), false);
    }
    const row = await read(indexes);
    assert.equal(row.source, "absent");
    assert.equal(row.family, "absent");
    assert.deepEqual(row.lookup, { source: "present", family: "present", listing: "present", day: "present" });
    const altered = await read([
      source, family, { ...indexes[0], unique: true }, { ...indexes[1], hidden: true },
      { ...indexes[2], partialFilterExpression: { unrelated: true } }, { key: { _id: 1, startDate: 1 } }
    ]);
    assert.equal(altered.source, "reviewed");
    assert.equal(altered.family, "reviewed");
    assert.deepEqual(altered.lookup, { source: "other", family: "unavailable", listing: "other", day: "absent" });
  });

  it("reads metadata only after model initialization and tolerates a failed initialization", async () => {
    let finish;
    const ready = new Promise((resolve) => { finish = resolve; });
    const seen = [];
    const logger = { info: (event) => seen.push(event), warn: (...args) => seen.push(args) };
    const collection = { listIndexes: () => ({ toArray: async () => [source] }) };
    const pending = reportAfterInit({ init: () => ready, collection }, logger);
    await Promise.resolve();
    assert.deepEqual(seen, []);
    finish();
    await pending;
    assert.deepEqual(seen, ["event.indexes"]);
    await reportAfterInit({ init: async () => { throw new Error("untrusted"); }, collection }, logger);
    assert.deepEqual(seen, ["event.indexes", ["event.indexes_unknown"]]);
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
