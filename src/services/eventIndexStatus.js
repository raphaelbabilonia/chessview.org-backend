const { isDeepStrictEqual: same } = require("node:util");

// Compare ordered key patterns. A reversed compound index is a different definition.
// Presence says nothing about which plan a particular request will use.
function status(indexes, key, filter) {
  const matches = indexes.filter((row) => same(Object.entries(row.key), Object.entries(key)));
  if (!matches.length) return "absent";
  const visible = matches.filter((row) => !row.hidden && !row.buildUUID);
  if (!visible.length) return "unavailable";
  if (!filter) return "present";
  const reviewed = visible.some((row) =>
    row.unique === true && !row.sparse && !row.collation && same(row.partialFilterExpression, filter)
  );
  return reviewed ? "reviewed" : "other";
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
      listing: status(rows, { "source.url": 1 })
    });
  } catch {
    logger.warn("event.indexes_unknown");
  }
}

module.exports = { reportEventIndexes };
