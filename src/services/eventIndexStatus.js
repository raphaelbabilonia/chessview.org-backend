const { isDeepStrictEqual: same } = require("node:util");

// Keep the read indexes distinct from the optional single-field uniqueness migration.
// The _id suffix also supports the ordered family lookup while duplicates await review.
const lookups = { source: "sourceKeys", family: "canonicalFamilyKey", listing: "source.url", day: "startDate" };
const lookupKey = (field) => ({ [field]: 1, _id: 1 });
const lookupFilter = (field) => ({ [field]: { $exists: true } });

function declareEventLookups(schema) {
  for (const [label, field] of Object.entries(lookups)) {
    schema.index(lookupKey(field), {
      name: `event_lookup_${label}`,
      partialFilterExpression: lookupFilter(field)
    });
  }
}

// Compare ordered key patterns. A reversed compound index is a different definition.
// Presence says nothing about which plan a particular request will use.
function status(indexes, key, filter, unique = true) {
  const matches = indexes.filter((row) => same(Object.entries(row.key), Object.entries(key)));
  if (!matches.length) return "absent";
  const visible = matches.filter((row) => !row.hidden && !row.buildUUID);
  if (!visible.length) return "unavailable";
  if (!filter) return "present";
  const expected = visible.some((row) =>
    Boolean(row.unique) === unique && !row.sparse && !row.collation && same(row.partialFilterExpression, filter)
  );
  if (!expected) return "other";
  return unique ? "reviewed" : "present";
}

// Read only metadata, once after the listener starts. Never log names, filters or driver errors.
async function reportEventIndexes(collection, logger) {
  try {
    const rows = await collection.listIndexes({ maxTimeMS: 1000 }).toArray();
    if (!Array.isArray(rows) || !rows.length || rows.some((row) =>
      !row?.key || typeof row.key !== "object" || Array.isArray(row.key) || !Object.keys(row.key).length
    )) {
      return logger.warn("event.indexes_unknown");
    }
    logger.info("event.indexes", {
      source: status(rows, { sourceKeys: 1 }, { sourceKeys: { $exists: true } }),
      family: status(rows, { canonicalFamilyKey: 1 }, { canonicalFamilyKey: { $type: "string" } }),
      dedupe: status(rows, { dedupeKey: 1 }),
      origin: status(rows, { "source.name": 1, "source.originalId": 1 }),
      listing: status(rows, { "source.url": 1 }),
      lookup: Object.fromEntries(Object.entries(lookups).map(([label, field]) =>
        [label, status(rows, lookupKey(field), lookupFilter(field), false)]
      ))
    });
  } catch {
    logger.warn("event.indexes_unknown");
  }
}

async function reportAfterInit(model, logger) {
  try {
    // Mongoose already initializes models on connection. Wait for the same promise
    // here, outside the readiness path, so the first release sees finished builds.
    await model.init();
  } catch {
    return logger.warn("event.indexes_unknown");
  }
  return reportEventIndexes(model.collection, logger);
}

module.exports = { declareEventLookups, reportAfterInit, reportEventIndexes };
