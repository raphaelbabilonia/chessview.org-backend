const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer, stopTestServer, reseed, makeClient } = require("../../test-helpers/server");
const Event = require("../../src/models/Event");
const NewsItem = require("../../src/models/NewsItem");

const token = "agent-test-token";

const tournamentItem = {
  schemaVersion: 1,
  title: "Agent Test Open",
  startDate: "2026-10-10",
  endDate: "2026-10-12",
  country: "Italy",
  city: "Milano",
  venue: "Agent Hall",
  timeControl: "standard",
  ratingType: "FIDE",
  sourceName: "Agent Source",
  sourceUrl: "https://example.org/tournaments/agent-test-open",
  websiteUrl: "https://example.org/tournaments/agent-test-open",
  registrationUrl: "https://example.org/tournaments/agent-test-open/register",
  resultsUrl: "https://example.org/tournaments/agent-test-open/results",
  metadata: {
    schemaVersion: 2,
    enrichmentStatus: "complete",
    lifecycle: {
      status: "scheduled",
      lastSourceUpdateAt: "2026-07-03T15:45:00.000Z"
    },
    classification: {
      playMode: "otb",
      entryType: "open",
      teamEvent: false
    },
    format: {
      system: "Swiss",
      rounds: 7,
      timeControls: ["90+30"],
      fideRated: true
    },
    registration: {
      status: "open",
      deadline: "2026-10-01",
      fee: 50,
      currency: "EUR"
    },
    playerField: {
      expectedPlayers: 80,
      minRating: 1200,
      maxRating: 2400
    },
    historicalEditions: [
      {
        year: 2025,
        playerCount: 72,
        winner: "Agent Winner",
        sourceUrl: "https://example.org/tournaments/agent-test-open-2025/results"
      }
    ],
    sourceAudit: {
      authority: "organizer",
      extractedAt: "2026-07-03T16:00:00.000Z",
      sourcesVisited: [
        {
          name: "Agent Source",
          url: "https://example.org/tournaments/agent-test-open",
          status: "used"
        }
      ]
    }
  },
  originalId: "agent-test-open-2026",
  confidence: 0.91,
  qualityFlags: [],
  evidenceRefs: [
    {
      refId: "ev-001",
      sourceUrl: "https://example.org/tournaments/agent-test-open",
      capturedAt: "2026-07-03T16:00:00.000Z",
      excerpt: "Agent Test Open listed for October 10-12, 2026 in Milano."
    }
  ],
  dedupeKey: "italy|milano|2026-10-10|agent-test-open",
  lastCheckedAt: "2026-07-03T16:00:00.000Z",
  approvedAt: "2026-07-03T16:30:00.000Z",
  approvedBy: "codex-review",
  publishStatus: "ready"
};

const newsItem = {
  schemaVersion: 1,
  title: "Agent Test News Story",
  slug: "agent-test-news-story",
  summary:
    "An example chess news story is ready for publication with a short original summary and a clear source link for readers.",
  summaryType: "generated",
  sourceName: "Agent News",
  sourceUrl: "https://example.org/news/agent-test-news-story",
  canonicalUrl: "https://example.org/news/agent-test-news-story",
  author: "Agent Desk",
  publishedAt: "2026-07-03T10:00:00.000Z",
  language: "en",
  region: "global",
  category: "tournament",
  imageUrl: "https://example.org/images/agent-test-news-story.jpg",
  tags: ["agent", "test"],
  originalId: "agent-news-001",
  contentHash: "agent-news-hash-001",
  confidence: 0.9,
  qualityFlags: [],
  evidenceRefs: [
    {
      refId: "ev-001",
      sourceUrl: "https://example.org/news/agent-test-news-story",
      canonicalUrl: "https://example.org/news/agent-test-news-story",
      capturedAt: "2026-07-03T16:00:00.000Z",
      excerpt: "Agent Test News Story appears as an example chess article."
    }
  ],
  dedupeKey: "2026-07-03|agent-test-news-story",
  lastCheckedAt: "2026-07-03T16:00:00.000Z",
  approvedAt: "2026-07-03T16:30:00.000Z",
  approvedBy: "codex-review",
  publishStatus: "ready"
};

const postIngest = (client, path, body, providedToken = token) =>
  client.request(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(providedToken ? { "X-Agent-Publish-Token": providedToken } : {})
    },
    body: JSON.stringify(body)
  });

describe("agentIngestController", () => {
  let ctx, client;

  before(async () => {
    process.env.AGENT_PUBLISH_TOKEN = token;
    process.env.AGENT_PUBLISH_USER_EMAIL = "admin@chessview.local";
    ctx = await startTestServer();
    client = makeClient(ctx.base);
  });

  after(() => stopTestServer(ctx));

  beforeEach(async () => {
    await reseed();
  });

  it("rejects missing or invalid agent token", async () => {
    const missing = await postIngest(client, "/api/agent-ingest/tournaments", { items: [] }, "");
    assert.equal(missing.status, 401);

    const invalid = await postIngest(client, "/api/agent-ingest/tournaments", { items: [] }, "wrong-token");
    assert.equal(invalid.status, 401);
  });

  it("accepts the publisher token compatibility env name", async () => {
    const originalAgentToken = process.env.AGENT_PUBLISH_TOKEN;
    const originalChessViewToken = process.env.CHESSVIEW_AGENT_PUBLISH_TOKEN;
    process.env.AGENT_PUBLISH_TOKEN = "";
    process.env.CHESSVIEW_AGENT_PUBLISH_TOKEN = token;

    try {
      const res = await postIngest(client, "/api/agent-ingest/news", {
        dryRun: true,
        runId: "fallback-token",
        items: []
      });

      assert.equal(res.status, 200);
      assert.equal(res.body.meta.errors, 0);
    } finally {
      process.env.AGENT_PUBLISH_TOKEN = originalAgentToken;
      process.env.CHESSVIEW_AGENT_PUBLISH_TOKEN = originalChessViewToken;
    }
  });

  it("dry-runs tournament ingest without writing", async () => {
    const res = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: true,
      runId: "dry-run-tournaments",
      items: [tournamentItem]
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.dryRun, true);
    assert.equal(res.body.meta.created, 1);
    // Keep ordinary previews byte-compatible with plans already under review.
    assert.equal(Object.hasOwn(res.body.created[0], "projectedIdentity"), false);
    assert.equal(await Event.countDocuments({ dedupeKey: tournamentItem.dedupeKey }), 0);
  });

  it("rejects a tournament that ends before it starts", async () => {
    const res = await postIngest(client, "/api/agent-ingest/tournaments", {
      runId: "backwards-dates",
      items: [{ ...tournamentItem, endDate: "2026-10-01" }]
    });
    assert.equal(res.body.meta.created, 0);
    assert.match(res.body.rejected[0].reasons.join(";"), /endDate is before startDate/);
    assert.equal(await Event.countDocuments({ dedupeKey: tournamentItem.dedupeKey }), 0);
    // An afternoon start and a date-only end on the same day are not backwards.
    const sameDay = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: true,
      runId: "same-day",
      items: [{ ...tournamentItem, startDate: "2026-10-10T16:00:00.000Z", endDate: "2026-10-10" }]
    });
    assert.equal(sameDay.body.meta.rejected, 0);
  });

  it("recognises the same tournament when the second source gives a start time", async () => {
    await postIngest(client, "/api/agent-ingest/tournaments", { runId: "date-only", items: [tournamentItem] });
    const timed = {
      ...tournamentItem,
      startDate: "2026-10-10T16:00:00.000Z",
      endDate: "2026-10-12T18:00:00.000Z",
      venue: "",
      sourceName: "Timed Source",
      sourceUrl: "https://timed.example.org/e/77",
      websiteUrl: "https://timed.example.org/e/77",
      registrationUrl: "",
      resultsUrl: "",
      originalId: "timed-77",
      dedupeKey: "timed:77"
    };
    const res = await postIngest(client, "/api/agent-ingest/tournaments", { runId: "timed", items: [timed] });
    assert.equal(res.body.meta.created, 0, "a start time must not hide the date-only record of the same day");
    assert.equal(res.body.meta.merged + res.body.meta.updated + res.body.meta.rejected, 1);
    assert.equal(await Event.countDocuments({ title: tournamentItem.title }), 1);
  });

  it("rejects synthetic local-density tournament fixtures without writing", async () => {
    const syntheticFixture = {
      ...tournamentItem,
      title: "ChessView Local Density Test 082 - Turbigo rapid",
      city: "Turbigo",
      venue: "Turbigo Test Chess Hall 2",
      sourceName: "ChessView Local Test Data",
      sourceUrl: "https://chessview.org/local-test/tournaments/turbigo-082",
      websiteUrl: "https://chessview.org/local-test/tournaments/turbigo-082",
      originalId: "local-density-082",
      dedupeKey: "italy|turbigo|2026-07-07|local-density-082",
      approvedBy: "codex-local-map-density-fixture",
      metadata: {
        ...tournamentItem.metadata,
        summary: "Synthetic local test tournament for dense ChessView map QA. Not production source data.",
        sourceAudit: {
          extractionStatus: "local-test-data"
        }
      }
    };

    const res = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: false,
      runId: "reject-local-density",
      items: [syntheticFixture]
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.meta.rejected, 1);
    assert.ok(res.body.rejected[0].reasons.includes("synthetic/local test fixture is not allowed in production ingest"));
    assert.equal(await Event.countDocuments({ dedupeKey: syntheticFixture.dedupeKey }), 0);
  });

  it("publishes tournaments idempotently and preserves source metadata", async () => {
    const first = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: false,
      runId: "publish-tournaments",
      items: [tournamentItem]
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.meta.created, 1);

    const created = await Event.findOne({ dedupeKey: tournamentItem.dedupeKey }).lean();
    assert.equal(created.source.name, "Agent Source");
    assert.equal(created.country, "Italy");
    assert.equal(created.resultsUrl, tournamentItem.resultsUrl);
    assert.equal(created.metadata.enrichmentStatus, "complete");
    assert.equal(created.metadata.schemaVersion, 2);
    assert.equal(created.metadata.lifecycle.status, "scheduled");
    assert.equal(created.metadata.classification.playMode, "otb");
    assert.equal(created.metadata.format.rounds, 7);
    assert.equal(created.metadata.historicalEditions[0].playerCount, 72);
    assert.ok(created.externalLinks.some((link) => link.type === "registration"));

    const second = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: false,
      runId: "publish-tournaments-again",
      items: [{ ...tournamentItem, venue: "Updated Agent Hall" }]
    });
    assert.equal(second.status, 200);
    assert.equal(second.body.meta.created, 0);
    assert.equal(second.body.meta.updated, 1);
    assert.equal(await Event.countDocuments({ dedupeKey: tournamentItem.dedupeKey }), 1);

    const third = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: false,
      runId: "publish-tournaments-unchanged",
      items: [{ ...tournamentItem, venue: "Updated Agent Hall" }]
    });
    assert.equal(third.body.meta.skipped, 1);
  });

  it("rejects distinct source identities that share one listing URL", async () => {
    const sharedUrl = "https://federation.example.org/events";
    const first = {
      ...tournamentItem,
      title: "Calendar Event One",
      sourceName: "Federation Calendar",
      sourceUrl: sharedUrl,
      websiteUrl: sharedUrl,
      originalId: "calendar-one",
      dedupeKey: "italy|milano|2026-10-10|calendar-one"
    };
    const second = {
      ...tournamentItem,
      title: "Calendar Event Two",
      sourceName: "Federation Calendar",
      sourceUrl: sharedUrl,
      websiteUrl: sharedUrl,
      originalId: "calendar-two",
      dedupeKey: "italy|torino|2026-11-10|calendar-two",
      city: "Torino",
      venue: "Torino Chess Hall",
      startDate: "2026-11-10",
      endDate: "2026-11-11"
    };

    const response = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: false,
      runId: "shared-listing-url-guard",
      items: [first, second]
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.meta.rejected, 2);
    assert.ok(response.body.rejected.every((entry) => entry.reasons.some((reason) => reason.includes("source URL collision"))));
    assert.equal(await Event.countDocuments({ "source.name": "Federation Calendar" }), 0);
  });

  it("merges a second source into the same tournament family", async () => {
    const first = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: false,
      runId: "family-source-one",
      items: [tournamentItem]
    });
    assert.equal(first.body.meta.created, 1);

    const secondSource = {
      ...tournamentItem,
      sourceName: "Vesus API",
      sourceUrl: "https://vesus.org/event/agent-test-open",
      websiteUrl: "https://vesus.org/event/agent-test-open",
      registrationUrl: "",
      resultsUrl: "",
      originalId: "vesus-event-123",
      dedupeKey: "vesus:event:123",
      registrationStatus: "full"
    };
    const preview = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: true,
      runId: "preview-family-source-two",
      items: [secondSource]
    });
    const predicted = preview.body.merged[0];
    assert.equal(predicted.targetId, first.body.created[0].id);
    assert.equal(predicted.dedupeKey, secondSource.dedupeKey);
    assert.equal(predicted.title, secondSource.title);
    assert.deepEqual(predicted.projectedIdentity, {
      dedupeKey: tournamentItem.dedupeKey,
      title: tournamentItem.title
    });
    assert.equal((await Event.findById(predicted.targetId).lean()).sourceRefs.length, 1);
    const second = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: false,
      runId: "family-source-two",
      items: [secondSource]
    });
    assert.deepEqual(second.body.merged[0], { id: predicted.targetId, ...predicted.projectedIdentity });
    assert.equal(second.body.meta.created, 0);
    assert.equal(second.body.meta.merged, 1);
    assert.equal(await Event.countDocuments({ title: tournamentItem.title }), 1);

    const merged = await Event.findOne({ title: tournamentItem.title }).lean();
    assert.equal(merged.source.name, tournamentItem.sourceName);
    assert.equal(merged.registrationStatus, "full");
    assert.equal(merged.sourceKeys.length, 2);
    assert.equal(merged.sourceRefs.length, 2);
    assert.ok(merged.externalLinks.some((link) => link.url.includes("vesus.org")));
  });

  it("keeps the primary facts when a corroborating source updates a merged record", async () => {
    const created = await postIngest(client, "/api/agent-ingest/tournaments", { dryRun: false, runId: "primary", items: [tournamentItem] });
    assert.equal(created.body.meta.created, 1);
    const section = {
      ...tournamentItem,
      title: "Agent Test Open Section B",
      endDate: "2026-10-10",
      sourceName: "Rating List",
      sourceUrl: "https://example.org/rating/42",
      originalId: "rating-42",
      dedupeKey: "rating:42",
      metadata: { ...tournamentItem.metadata, sourceAudit: { authority: "rating calendar" } }
    };
    const event = await Event.findOne({ title: tournamentItem.title });
    event.sourceKeys = [...(event.sourceKeys || []), "source:rating list:id:rating-42"];
    await event.save();

    const preview = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: true, runId: "preview-section", items: [section]
    });
    const predicted = preview.body.updated[0];
    assert.equal(predicted.targetId, String(event._id));
    assert.equal(predicted.dedupeKey, section.dedupeKey);
    assert.equal(predicted.title, section.title);
    assert.deepEqual(predicted.projectedIdentity, {
      title: tournamentItem.title,
      dedupeKey: tournamentItem.dedupeKey
    });
    const titleOnly = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: true, runId: "preview-title", items: [{ ...section, dedupeKey: tournamentItem.dedupeKey }]
    });
    assert.deepEqual(titleOnly.body.updated[0].projectedIdentity, predicted.projectedIdentity);
    const unchanged = await Event.findById(event._id).lean();
    assert.equal(unchanged.sourceRefs.some((ref) => ref.originalId === "rating-42"), false);
    const update = await postIngest(client, "/api/agent-ingest/tournaments", { dryRun: false, runId: "section", items: [section] });
    assert.deepEqual(update.body.updated[0], { id: predicted.targetId, ...predicted.projectedIdentity });
    assert.equal(update.body.meta.created, 0);
    const kept = await Event.findById(event._id).lean();
    assert.equal(kept.title, tournamentItem.title);
    assert.equal(kept.endDate.toISOString().slice(0, 10), "2026-10-12");
    assert.equal(kept.source.name, tournamentItem.sourceName);
    assert.ok(kept.sourceRefs.some((ref) => ref.originalId === "rating-42"));
  });

  it("gives an older spelling of the country the one name when another source updates the record", async () => {
    await postIngest(client, "/api/agent-ingest/tournaments", { dryRun: false, runId: "first", items: [tournamentItem] });
    const event = await Event.findOne({ title: tournamentItem.title });
    await Event.updateOne(
      { _id: event._id },
      { $set: { country: "Bosnia & Herzegovina" }, $addToSet: { sourceKeys: "source:rating list:id:rating-43" } }
    );
    const corroborating = {
      ...tournamentItem,
      sourceName: "Rating List",
      sourceUrl: "https://example.org/rating/43",
      originalId: "rating-43",
      dedupeKey: "rating:43",
      metadata: { ...tournamentItem.metadata, sourceAudit: { authority: "rating calendar" } }
    };

    const update = await postIngest(client, "/api/agent-ingest/tournaments", { dryRun: false, runId: "again", items: [corroborating] });
    assert.equal(update.body.meta.created, 0);
    const kept = await Event.findById(event._id).lean();
    assert.equal(kept.source.name, tournamentItem.sourceName);
    assert.equal(kept.country, "Bosnia and Herzegovina");
  });

  describe("duplicates and wrong merges (TW-1457)", () => {
    const ingest = (runId, items) => postIngest(client, "/api/agent-ingest/tournaments", { dryRun: false, runId, items });
    const fromSource = (name, id, changes = {}) => ({
      ...tournamentItem,
      sourceName: name,
      sourceUrl: `https://example.org/${encodeURIComponent(name)}/${id}`,
      websiteUrl: `https://example.org/${encodeURIComponent(name)}/${id}`,
      registrationUrl: "",
      resultsUrl: "",
      originalId: id,
      dedupeKey: `${name}:${id}`,
      ...changes
    });

    const preview = (runId, items) => postIngest(client, "/api/agent-ingest/tournaments", { dryRun: true, runId, items });
    const calendarRef = (id) => ({
      name: "Club Calendar",
      originalId: id,
      url: "https://calendar.example.org/" + id,
      sourceKey: "source:club calendar:id:" + id
    });
    const creditName = "PatternChess Events";
    const creditUrl = "https://events.patternchess.com/events/980000019";
    const creditRef = { name: creditName, url: creditUrl, originalId: "980000019" };
    const credit = { label: creditName, url: creditUrl };

    it("holds a different native ID even when the dedupe key matches directly", async () => {
      const first = fromSource("Federation", "one");
      await ingest("seed-direct", [first]);
      const changed = fromSource("federation", "two", { dedupeKey: first.dedupeKey });
      const stored = await Event.findOne({ dedupeKey: first.dedupeKey }).lean();
      for (const submit of [preview, ingest]) {
        const response = await submit("disagree-direct", [changed]);
        assert.equal(response.body.meta.rejected, 1);
        assert.equal(response.body.rejected[0].ambiguousEvents[0].id, String(stored._id));
      }
      assert.deepEqual(await Event.findById(stored._id).lean(), stored);
    });

    it("shows both exact matches when two lookup keys point at different events", async () => {
      const first = fromSource("Federation", "one");
      const second = fromSource("Federation", "two", { startDate: "2026-11-11", endDate: "2026-11-12" });
      assert.equal((await ingest("two-days", [first, second])).body.meta.created, 2);
      const query = { title: tournamentItem.title };
      const stored = await Event.find(query).sort({ _id: 1 }).lean();
      const mixed = { ...second, dedupeKey: first.dedupeKey };
      for (const submit of [preview, ingest]) {
        const response = await submit("two-targets", [mixed]);
        assert.equal(response.body.meta.rejected, 1);
        assert.deepEqual(response.body.rejected[0].ambiguousEvents.map((e) => e.id).sort(), stored.map((e) => String(e._id)));
      }
      assert.deepEqual(await Event.find(query).sort({ _id: 1 }).lean(), stored);
    });

    for (const seeded of [true, false]) {
      it("remembers a calendar across intervening rows on " + (seeded ? "an existing" : "a new") + " event", async () => {
        const dedupeKey = "shared-entry";
        if (seeded) await ingest("seed-shared", [fromSource("Venue", "v", { dedupeKey })]);
        const items = [
          fromSource("Federation", "first", { dedupeKey }),
          fromSource("Organizer", "another", { dedupeKey }),
          fromSource("Federation", "last", { dedupeKey })
        ];
        for (const submit of [preview, ingest]) {
          const response = await submit("interleaved", items);
          assert.equal(response.body.meta.rejected, 1);
          assert.equal(response.body.meta.errors, 0);
        }
        const events = await Event.find({ title: tournamentItem.title }).lean();
        assert.equal(events.length, 1);
        const ids = events[0].sourceRefs.map((ref) => ref.originalId);
        assert.ok(ids.includes("first") && ids.includes("another") && !ids.includes("last"));
      });
    }

    it("previews a same-calendar conflict on a new family with different dedupe keys", async () => {
      const items = [fromSource("Federation", "r1"), fromSource("Federation", "r2")];
      assert.equal((await preview("plan-family", items)).body.meta.rejected, 1);
      assert.equal(await Event.countDocuments({ title: tournamentItem.title }), 0);
      assert.equal((await ingest("create-family", items)).body.meta.rejected, 1);
      assert.equal(await Event.countDocuments({ title: tournamentItem.title }), 1);
    });

    it("checks calendar IDs carried by the supporting references before a write or a skip", async () => {
      const left = calendarRef("left");
      const right = calendarRef("right");
      const first = fromSource("Federation", "one", { sourceRefs: [left] });
      const bad = { ...first, sourceRefs: [left, right] };
      assert.equal((await ingest("mixed-refs", [bad])).body.meta.rejected, 1);
      assert.equal((await ingest("one-ref", [first])).body.meta.created, 1);
      const stored = await Event.findOne({ dedupeKey: first.dedupeKey }).lean();
      for (const changed of [
        { ...first, sourceRefs: [right] },
        fromSource("Club Calendar", "right", { dedupeKey: first.dedupeKey }),
        fromSource("Organizer", "org", { sourceRefs: [{ ...right, sourceKey: left.sourceKey }] })
      ]) {
        assert.equal((await preview("plan-refs", [changed])).body.meta.rejected, 1);
        assert.equal((await ingest("write-refs", [changed])).body.meta.rejected, 1);
      }
      assert.deepEqual(await Event.findById(stored._id).lean(), stored);
    });

    it("retains a new source even if the primary facts did not change, then skips a repeat", async () => {
      const first = fromSource("Federation", "one");
      await ingest("original-source", [first]);
      const joined = { ...first, sourceRefs: [calendarRef("a")] };
      assert.equal((await ingest("add-source", [joined])).body.meta.updated, 1);
      assert.equal((await ingest("same-confirmation", [joined])).body.meta.skipped, 1);
      const stored = await Event.findOne({ dedupeKey: first.dedupeKey }).lean();
      assert.equal(stored.source.name, first.sourceName);
      assert.deepEqual(stored.sourceRefs.map((ref) => ref.originalId).sort(), ["a", "one"]);
    });

    it("holds a required credit hidden by an existing named link without replacing the registration", async () => {
      const first = fromSource("Federation", "one", { registrationUrl: creditUrl });
      const joined = fromSource(creditName, creditRef.originalId, {
        sourceUrl: creditUrl, websiteUrl: "", dedupeKey: first.dedupeKey, externalLinks: [credit]
      });
      await ingest("registration", [first]);
      const before = await Event.findOne({ dedupeKey: first.dedupeKey }).lean();
      assert.ok(before.externalLinks.some((link) => link.url === creditUrl && link.type === "registration"));
      for (const submit of [preview, ingest]) {
        const response = await submit("hidden-credit", [joined]);
        assert.equal(response.body.meta.rejected, 1);
        assert.match(response.body.rejected[0].reasons[0], /credit/);
      }
      assert.deepEqual(await Event.findById(before._id).lean(), before);
    });

    it("requires a visible event credit for a secondary reference and preserves it on a later update", async () => {
      const joined = fromSource("Organizer", "one", { sourceRefs: [creditRef], externalLinks: [credit] });
      for (const bad of [{ ...joined, externalLinks: [] }, { ...joined, websiteUrl: creditUrl }]) {
        assert.equal((await preview("plan-credit", [bad])).body.meta.rejected, 1);
        assert.equal((await ingest("ingest-credit", [bad])).body.meta.rejected, 1);
      }
      assert.equal((await ingest("credited", [joined])).body.meta.created, 1);
      const change = fromSource("Organizer", "one", { city: "Torino" });
      assert.equal((await ingest("update-venue", [change])).body.meta.updated, 1);
      const after = await Event.findOne({ dedupeKey: joined.dedupeKey }).lean();
      assert.equal(after.externalLinks.filter((entry) => entry.url === creditUrl && entry.label === creditName).length, 1);
      assert.ok(after.sourceRefs.some((entry) => entry.name === creditName && entry.originalId === creditRef.originalId));
    });

    it("lists a tournament once when a second source writes the city with the venue", async () => {
      const first = await ingest("city-one", [fromSource("Federation", "f-1", { venue: "", city: "Comitán" })]);
      assert.equal(first.body.meta.created, 1);
      const second = await ingest("city-two", [fromSource("Organizer", "o-1", { venue: "", city: "Hotel Lagos de Montebello, Comitán" })]);
      assert.equal(second.body.meta.created, 0);
      assert.equal(second.body.meta.merged, 1);
      assert.equal(await Event.countDocuments({ title: tournamentItem.title }), 1);
    });

    it("keeps the Rapid and the Blitz of the same day and city apart", async () => {
      const rapid = await ingest("rapid", [fromSource("Federation", "f-rapid", { title: "Rapid Città di Cuneo", endDate: "2026-10-10" })]);
      assert.equal(rapid.body.meta.created, 1);
      const blitz = await ingest("blitz", [fromSource("Organizer", "o-blitz", { title: "Blitz Città di Cuneo", endDate: "2026-10-10" })]);
      assert.equal(blitz.body.meta.created, 1);
      assert.equal(await Event.countDocuments({ title: /Città di Cuneo/ }), 2);
    });

    it("never merges two ids of one source by itself", async () => {
      const first = await ingest("one", [fromSource("Federation", "f-10")]);
      assert.equal(first.body.meta.created, 1);
      const second = await ingest("two", [fromSource("Federation", "f-11")]);
      assert.equal(second.body.meta.merged || 0, 0);
      assert.equal(second.body.meta.rejected, 1);
      assert.match(second.body.rejected[0].reasons[0], /ambiguous possible duplicate/);
      const stored = await Event.findOne({ title: tournamentItem.title }).lean();
      assert.ok(!stored.sourceRefs.some((ref) => ref.originalId === "f-11"));
    });

    it("lets a review keep apart two events with the same family key", async () => {
      await ingest("one", [fromSource("Federation", "f-20")]);
      const stored = await Event.findOne({ title: tournamentItem.title }).lean();
      const reviewed = await ingest("reviewed", [fromSource("Organizer", "o-20", {
        reviewedDistinctFrom: [String(stored._id)],
        reviewedDistinctReason: "two sections with separate prize lists"
      })]);
      assert.equal(reviewed.body.meta.created, 1);
      assert.equal(await Event.countDocuments({ title: tournamentItem.title }), 2);
    });
  });

  describe("reviewed duplicate resolution", () => {
    const rival = {
      ...tournamentItem,
      title: "Rotary Skyway Rapid Chess Tournament 2026",
      sourceUrl: "https://example.org/rotary",
      websiteUrl: "https://example.org/rotary",
      registrationUrl: "",
      originalId: "fed-1",
      dedupeKey: "fed:1",
      venue: "Skyway Hall"
    };
    const held = {
      ...tournamentItem,
      title: "Phoenix Rising Chess Tournament 2026",
      sourceUrl: "https://example.org/phoenix",
      websiteUrl: "https://example.org/phoenix",
      registrationUrl: "",
      originalId: "fed-2",
      dedupeKey: "fed:2",
      venue: "Nexus Mall"
    };
    const ingest = (runId, items, dryRun = false) =>
      postIngest(client, "/api/agent-ingest/tournaments", { dryRun, runId, items });

    it("names the events behind an ambiguous rejection", async () => {
      await ingest("rival", [rival]);
      const response = await ingest("held", [held]);
      assert.equal(response.body.meta.rejected, 1);
      const [rejected] = response.body.rejected;
      assert.match(rejected.reasons[0], /ambiguous possible duplicate/);
      assert.equal(rejected.ambiguousEvents.length, 1);
      assert.equal(rejected.ambiguousEvents[0].title, rival.title);
      assert.ok(rejected.ambiguousEvents[0].id);
    });

    it("clears the fuzzy check only for the events a review names", async () => {
      await ingest("rival", [rival]);
      const rivalEvent = await Event.findOne({ title: rival.title }).lean();
      const wrongId = "507f1f77bcf86cd799439011";
      const wrong = await ingest("wrong", [{ ...held, reviewedDistinctFrom: [wrongId], reviewedDistinctReason: "different event" }]);
      assert.equal(wrong.body.meta.rejected, 1);
      const named = await ingest("named", [{ ...held, reviewedDistinctFrom: [String(rivalEvent._id)], reviewedDistinctReason: "different name, venue and federation id" }]);
      assert.equal(named.body.meta.created, 1);
      assert.equal(await Event.countDocuments({ title: held.title }), 1);
    });

    it("requires a recorded reason", async () => {
      await ingest("rival", [rival]);
      const rivalEvent = await Event.findOne({ title: rival.title }).lean();
      const response = await ingest("no-reason", [{ ...held, reviewedDistinctFrom: [String(rivalEvent._id)] }]);
      assert.equal(response.body.meta.rejected, 1);
      assert.match(response.body.rejected[0].reasons.join(), /requires reviewedDistinctReason/);
    });

    it("never overrides an exact identity match", async () => {
      await ingest("rival", [rival]);
      const rivalEvent = await Event.findOne({ title: rival.title }).lean();
      const response = await ingest("same-source", [{ ...rival, title: "Rotary Renamed", reviewedDistinctFrom: [String(rivalEvent._id)], reviewedDistinctReason: "attempted override" }]);
      assert.equal(response.body.meta.created, 0);
      assert.equal(await Event.countDocuments({ dedupeKey: rival.dedupeKey }), 1);
    });
  });

  it("preserves connector-supplied corroborating source references on create", async () => {
    const corroborated = {
      ...tournamentItem,
      sourceRefs: [
        {
          sourceKey: "connector:corroborating-calendar:agent-test-open",
          name: "Corroborating Calendar",
          url: "https://calendar.example.org/events/agent-test-open",
          originalId: "calendar-agent-test-open",
          lastCheckedAt: "2026-07-03T16:00:00.000Z",
          contentHash: "corroborating-content-hash"
        }
      ]
    };
    const response = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: false,
      runId: "corroborating-source-refs",
      items: [corroborated]
    });
    assert.equal(response.body.meta.created, 1);

    const created = await Event.findOne({ dedupeKey: tournamentItem.dedupeKey }).lean();
    assert.equal(created.sourceRefs.length, 2);
    assert.ok(created.sourceKeys.includes("connector:corroborating-calendar:agent-test-open"));
  });

  it("maps a trusted cancellation into the event lifecycle without dropping v2 metadata", async () => {
    const first = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: false,
      runId: "lifecycle-create",
      items: [tournamentItem]
    });
    assert.equal(first.body.meta.created, 1);

    const cancelled = {
      ...tournamentItem,
      metadata: {
        ...tournamentItem.metadata,
        lifecycle: {
          status: "cancelled",
          lastSourceUpdateAt: "2026-08-01T10:00:00.000Z"
        },
        sourceAudit: {
          ...tournamentItem.metadata.sourceAudit,
          extractedAt: "2026-08-01T10:05:00.000Z"
        }
      },
      lastCheckedAt: "2026-08-01T10:05:00.000Z"
    };
    const second = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: false,
      runId: "lifecycle-cancel",
      items: [cancelled]
    });
    assert.equal(second.body.meta.updated, 1);

    const event = await Event.findOne({ dedupeKey: tournamentItem.dedupeKey }).lean();
    assert.equal(event.status, "cancelled");
    assert.equal(event.metadata.lifecycle.status, "cancelled");
    assert.equal(event.metadata.classification.playMode, "otb");
  });

  it("updates event coordinates through the private coordinate ingest endpoint", async () => {
    const target = await Event.findOne({ slug: "chess-view-open-cuneo" }).lean();
    const res = await postIngest(client, "/api/agent-ingest/coordinates", {
      dryRun: false,
      runId: "coordinate-backfill",
      items: [
        {
          eventId: String(target._id),
          title: target.title,
          city: "Cuneo",
          country: "Italy",
          region: "Piemonte",
          coordinates: [7.551, 44.384],
          coordinateSource: "test-geocoder",
          coordinateLabel: "Cuneo, Piemonte, Italy"
        }
      ]
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.meta.updated, 1);

    const updated = await Event.findById(target._id).lean();
    assert.equal(updated.region, "Piemonte");
    assert.deepEqual(updated.location.coordinates, [7.551, 44.384]);
    assert.equal(updated.location.coordinateSource, "test-geocoder");
    assert.deepEqual(updated.metadata.logistics.coordinates, [7.551, 44.384]);
  });

  describe("coordinate targets", () => {
    const sourceUrl = "https://calendar.example.invalid/season";
    const point = { coordinates: [8.2, 45.1], country: "Italy", coordinateCountryCode: "it" };
    const send = async (item, dryRun = false) => {
      const res = await postIngest(client, "/api/agent-ingest/coordinates", { items: [item], dryRun });
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.errors, []);
      return res.body;
    };
    let first, second;
    beforeEach(async () => {
      const { organizer } = await Event.findOne({ slug: "chess-view-open-cuneo" }).lean();
      const row = (suffix) => ({
        title: "Test section " + suffix, slug: "test-section-" + suffix, organizer,
        city: "City " + suffix, country: "Italy", startDate: "2027-01-15", endDate: "2027-01-16",
        source: { name: "Synthetic calendar", url: sourceUrl, originalId: "section-" + suffix }
      });
      [first, second] = await Event.create([row("a"), row("b")]);
    });

    it("uses the requested event even when two sections share the listing link", async () => {
      for (const event of [second, first]) {
        const item = { ...point, eventId: String(event._id), slug: event.slug, originalId: event.source.originalId, sourceUrl };
        const preview = await send(item, true);
        assert.deepEqual(preview.updated.map((row) => row.id), [item.eventId]);
        assert.equal(await Event.countDocuments({ _id: event._id, "location.coordinates": { $exists: true } }), 0);
        const applied = await send(item);
        assert.deepEqual(applied.updated.map((row) => row.id), [item.eventId]);
        const saved = await Event.findById(event._id).lean();
        assert.deepEqual(saved.location.coordinates, point.coordinates);
        if (event === second) {
          const other = await Event.findById(first._id).lean();
          assert.equal(other.location?.coordinates, undefined);
        }
      }
    });

    it("does not substitute a sibling event for a missing ID or conflicting selectors", async () => {
      for (const dryRun of [true, false]) {
        const missing = await send({ ...point, eventId: "000000000000000000000001", sourceUrl }, dryRun);
        assert.equal(missing.meta.updated, 0);
        assert.equal(missing.skipped[0].reason, "event-not-found");
        for (const conflict of [
          { slug: second.slug }, { originalId: second.source.originalId },
          { sourceUrl: sourceUrl + "/other" }, { dedupeKey: "different" }, { _id: String(second._id) },
          { eventId: "", slug: first.slug }, { eventId: null, slug: first.slug }, { slug: [first.slug] }
        ]) {
          const result = await send({ ...point, eventId: String(first._id), ...conflict }, dryRun);
          assert.equal(result.meta.updated, 0);
          assert.equal(result.rejected[0].reason, "event-identity-conflict");
        }
      }
      assert.equal(await Event.countDocuments({ "source.url": sourceUrl, "location.coordinates": { $exists: true } }), 0);
    });

    it("requires a unique match for the combination of secondary identifiers", async () => {
      for (const dryRun of [true, false]) {
        const none = await send(point, dryRun);
        assert.equal(none.rejected[0].reason, "missing-event-identity");
        const ambiguous = await send({ ...point, sourceUrl }, dryRun);
        assert.equal(ambiguous.meta.updated, 0);
        assert.equal(ambiguous.rejected[0].reason, "ambiguous-event-identity");
        const disjoint = await send({ ...point, slug: first.slug, originalId: second.source.originalId }, dryRun);
        assert.equal(disjoint.skipped[0].reason, "event-not-found");
        const result = await send({ ...point, sourceUrl, originalId: second.source.originalId }, dryRun);
        assert.deepEqual(result.updated.map((row) => row.id), [String(second._id)]);
      }
    });

    it("keeps the existing country authoritative and rejects unusable coordinates", async () => {
      const target = { ...point, _id: String(first._id) };
      for (const country of [{ country: "Spain", coordinateCountryCode: "es" }, { country: "Spain" },
        { country: "Spain", coordinateCountryCode: "" }, { coordinateCountryCode: "es" }]) {
        const result = await send({ ...target, ...country });
        assert.equal(result.meta.updated, 0);
        assert.equal(result.rejected[0].reason, "coordinate-country-mismatch");
      }
      for (const coordinates of [[null, null], [false, true], [" ", 1], [1], [1, 2, 3], [0, -92]]) {
        const result = await send({ ...target, coordinates });
        assert.equal(result.rejected[0].reason, "invalid-coordinates");
      }
      const check = await Event.findById(first._id).lean();
      assert.equal(check.location?.coordinates, undefined);
      const valid = await send({ ...target, coordinates: ["0", "45.0"] });
      assert.deepEqual(valid.updated[0].coordinates, [0, 45]);
    });

    it("allows country aliases and empty optional selectors without replacing the stored country", async () => {
      first.country = "United States";
      await first.save();
      const applied = await send({
        eventId: String(first._id).toUpperCase(), _id: String(first._id),
        country: "USA", coordinateCountryCode: "US", coordinates: [-122, 38],
        dedupeKey: "", originalId: "", sourceUrl: ""
      });
      assert.deepEqual(applied.updated.map((row) => row.id), [String(first._id)]);
      const saved = await Event.findById(first._id).lean();
      assert.equal(saved.country, "United States");
      assert.equal(saved.location.country, "United States");
    });
  });

  it("publishes news idempotently and feeds GET /api/news", async () => {
    const first = await postIngest(client, "/api/agent-ingest/news", {
      dryRun: false,
      runId: "publish-news",
      items: [newsItem]
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.meta.created, 1);

    const list = await client.request("/api/news?limit=1");
    assert.equal(list.status, 200);
    assert.equal(list.body.data[0].id, newsItem.slug);
    assert.equal(list.body.data[0].url, newsItem.canonicalUrl);
    assert.equal(list.body.data[0].imageUrl, newsItem.imageUrl);
    assert.equal(list.body.data[0].sourceUrl, newsItem.sourceUrl);
    assert.deepEqual(list.body.data[0].tags, newsItem.tags);

    const second = await postIngest(client, "/api/agent-ingest/news", {
      dryRun: false,
      runId: "publish-news-again",
      items: [{ ...newsItem, summary: `${newsItem.summary} Updated.` }]
    });
    assert.equal(second.status, 200);
    assert.equal(second.body.meta.created, 0);
    assert.equal(second.body.meta.updated, 1);
    assert.equal(await NewsItem.countDocuments({ dedupeKey: newsItem.dedupeKey }), 1);
  });

  it("derives bridge fields for minimally normalized news", async () => {
    const relaxed = {
      title: "Relaxed Agent News Story",
      summary: "A short source-first bridge summary gives readers enough context while still sending them to the original publisher.",
      sourceName: "Relaxed News",
      sourceUrl: "https://example.org/news/relaxed-agent-news-story",
      imageUrl: "https://example.org/images/relaxed-agent-news-story.jpg",
      confidence: 0.72,
      publishStatus: "ready"
    };

    const res = await postIngest(client, "/api/agent-ingest/news", {
      dryRun: false,
      runId: "publish-relaxed-news",
      items: [relaxed]
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.meta.created, 1);

    const created = await NewsItem.findOne({ sourceUrl: relaxed.sourceUrl }).lean();
    assert.equal(created.canonicalUrl, relaxed.sourceUrl);
    assert.equal(created.sourceHomeUrl, "https://example.org");
    assert.equal(created.slug, "relaxed-agent-news-story");
    assert.equal(created.imageUrl, relaxed.imageUrl);
    assert.ok(created.dedupeKey.includes("relaxed-agent-news-story"));
    assert.ok(created.contentHash);
    assert.equal(created.evidenceRefs.length, 1);
  });

  it("rejects news without a publisher image", async () => {
    const imageLess = {
      ...newsItem,
      title: "Agent Image Less News Story",
      slug: "agent-image-less-news-story",
      sourceUrl: "https://example.org/news/agent-image-less-news-story",
      canonicalUrl: "https://example.org/news/agent-image-less-news-story",
      originalId: "agent-news-no-image",
      contentHash: "agent-news-no-image-hash",
      dedupeKey: "2026-07-03|agent-image-less-news-story",
      imageUrl: ""
    };

    const res = await postIngest(client, "/api/agent-ingest/news", {
      dryRun: false,
      runId: "publish-news-without-image",
      items: [imageLess]
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.meta.rejected, 1);
    assert.ok(res.body.rejected[0].reasons.includes("missing required publisher image"));
    assert.equal(await NewsItem.countDocuments({ dedupeKey: imageLess.dedupeKey }), 0);
  });

  it("rejects gated items without writing them", async () => {
    const blockedTournament = await postIngest(client, "/api/agent-ingest/tournaments", {
      dryRun: false,
      items: [{ ...tournamentItem, dedupeKey: "blocked-tournament", qualityFlags: ["legal_review_required"] }]
    });
    assert.equal(blockedTournament.status, 200);
    assert.equal(blockedTournament.body.meta.rejected, 1);
    assert.equal(await Event.countDocuments({ dedupeKey: "blocked-tournament" }), 0);

    const blockedNews = await postIngest(client, "/api/agent-ingest/news", {
      dryRun: false,
      items: [{ ...newsItem, dedupeKey: "blocked-news", canonicalUrl: "https://example.org/news/blocked", qualityFlags: ["paywall_detected"] }]
    });
    assert.equal(blockedNews.status, 200);
    assert.equal(blockedNews.body.meta.rejected, 1);
    assert.equal(await NewsItem.countDocuments({ dedupeKey: "blocked-news" }), 0);
  });
});
