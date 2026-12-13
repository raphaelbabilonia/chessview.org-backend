const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  canonicalFamilyKey,
  cityMatch,
  familySimilarity,
  identityText,
  normalizeText,
  normalizeUrl,
  timeControlsConflict,
  tournamentContentHash,
  tournamentSourceKeys
} = require("../../src/utils/tournamentIdentity");
const { canonicalCountryName } = require("../../src/utils/countryNames");

describe("tournamentIdentity", () => {
  const tournament = {
    title: "Milano International Open Rapid",
    startDate: "2026-10-10",
    endDate: "2026-10-12",
    country: "Italy",
    city: "Milano",
    venue: "Main Hall"
  };

  it("creates the same family key despite accents, case, and time-control words", () => {
    const alternate = { ...tournament, title: "MILANO Internationál Open", country: "ITALY" };
    assert.equal(canonicalFamilyKey(tournament), canonicalFamilyKey(alternate));
  });

  it("creates source-scoped identifiers and normalizes tracking URLs", () => {
    const keys = tournamentSourceKeys({
      sourceName: "Vesus API",
      originalId: "event-123",
      sourceUrl: "https://vesus.org/event/abc/?utm_source=test#details"
    });
    assert.equal(keys.length, 1);
    assert.ok(keys.some((key) => key.includes("event-123")));
    assert.equal(normalizeUrl("https://vesus.org/event/abc/?utm_source=test#details"), "https://vesus.org/event/abc");
    assert.deepEqual(
      tournamentSourceKeys({ sourceName: "URL-only source", sourceUrl: "https://example.org/event/1" }),
      ["source:url only source:url:https://example.org/event/1"]
    );
  });

  it("keeps content hashes stable when object key order changes", () => {
    const first = tournamentContentHash({ ...tournament, metadata: { rounds: 7, rated: true } });
    const second = tournamentContentHash({ ...tournament, metadata: { rated: true, rounds: 7 } });
    assert.equal(first, second);
  });

  it("keeps content hashes stable when only audit timestamps change", () => {
    const first = tournamentContentHash({
      ...tournament,
      metadata: { sourceAudit: { capturedAt: "2026-07-20T01:00:00.000Z", authority: "platform" } }
    });
    const second = tournamentContentHash({
      ...tournament,
      metadata: { sourceAudit: { capturedAt: "2026-07-21T01:00:00.000Z", authority: "platform" } }
    });
    assert.equal(first, second);
  });

  it("scores close cross-source records highly and different dates as zero", () => {
    assert.ok(familySimilarity(tournament, { ...tournament, venueName: tournament.venue }) >= 0.9);
    assert.equal(familySimilarity(tournament, { ...tournament, startDate: "2026-11-10" }), 0);
  });

  it("keeps the stored family keys of Latin-script tournaments unchanged", () => {
    // Recorded from the code before non-Latin letters were kept (28 Nov 2026).
    assert.equal(canonicalFamilyKey(tournament), "family:v1:540160d5642dc138717bc7a5096e479910fbd9fdaf5dea3658fb741216e700e7");
    assert.equal(
      canonicalFamilyKey({ title: "Turniej Łódź Open 2026", startDate: "2026-10-10", country: "Poland", city: "Łódź", venue: "Hala Sportowa" }),
      "family:v1:4e4ba7206c915bdcdd7f08c1fac9b3daf4d5173f2544f05ce2eebdba7775e88c"
    );
  });

  it("gives different tournaments in Cyrillic, Greek or Chinese different family keys", () => {
    const qualifier = { title: "Отборочный турнир по шахматам", startDate: "2026-12-05", country: "Russia", city: "Новосибирск" };
    const cupFinal = { ...qualifier, title: "Финал Открытого Кубка Новосибирска" };
    const otherCity = { ...qualifier, city: "Хабаровск" };
    assert.notEqual(canonicalFamilyKey(qualifier), canonicalFamilyKey(cupFinal));
    assert.notEqual(canonicalFamilyKey(qualifier), canonicalFamilyKey(otherCity));
    assert.notEqual(
      canonicalFamilyKey({ title: "ΠΑΝΕΛΛΗΝΙΟ ΠΡΩΤΑΘΛΗΜΑ", startDate: "2026-12-14", country: "Greece" }),
      canonicalFamilyKey({ title: "ΚΥΠΕΛΛΟ ΑΘΗΝΩΝ", startDate: "2026-12-14", country: "Greece" })
    );
    assert.notEqual(
      canonicalFamilyKey({ title: "全国象棋锦标赛", startDate: "2026-12-14", country: "China" }),
      canonicalFamilyKey({ title: "城市国际象棋公开赛", startDate: "2026-12-14", country: "China" })
    );
  });

  it("still matches the same Cyrillic tournament across case, accents and noise words", () => {
    const first = { title: "Кубок Новосибирска Open", startDate: "2026-12-19", country: "Russia", city: "Новосибирск" };
    const second = { ...first, title: "КУБОК НОВОСИБИРСКА", country: "RUSSIA" };
    assert.equal(canonicalFamilyKey(first), canonicalFamilyKey(second));
    assert.equal(identityText("Кубок «Этюд»"), "кубок этюд");
    assert.equal(identityText("Milano Internationál"), normalizeText("Milano Internationál"));
  });

  it("scores Cyrillic tournaments by their title and city, not as empty strings", () => {
    const event = { title: "Финал Открытого Кубка Новосибирска", startDate: "2026-12-19", endDate: "2026-12-19", country: "Russia", city: "Новосибирск" };
    assert.ok(familySimilarity(event, { ...event }) >= 0.9);
    assert.equal(familySimilarity(event, { ...event, city: "Хабаровск" }), 0);
    assert.ok(familySimilarity(event, { ...event, title: "Детский турнир «Первые шаги»" }) < 0.68);
  });

  it("treats a city written with its venue as the same city (TW-1457)", () => {
    assert.equal(cityMatch("Comitán", "Hotel Lagos, Comitán"), "contained");
    assert.equal(cityMatch("Hotel Lagos, Comitán", "COMITAN"), "contained");
    assert.equal(cityMatch("Milano", "milano"), "same");
    assert.equal(cityMatch("Milano", "Torino"), "");
    assert.equal(cityMatch("Roma", ""), "");
    const event = { title: "Torneo Abierto de Comitán 2026", startDate: "2026-12-05", endDate: "2026-12-06", country: "Mexico", city: "Comitán" };
    assert.ok(familySimilarity(event, { ...event, city: "Hotel Lagos de Montebello, Comitán" }) >= 0.86);
    assert.equal(familySimilarity(event, { ...event, city: "Tuxtla Gutiérrez" }), 0);
  });

  it("keeps the Rapid and the Blitz of the same day apart, but not a title that names no time control (TW-1457)", () => {
    const rapid = { title: "Rapid Città di Cuneo", startDate: "2026-12-20", endDate: "2026-12-20", country: "Italy", city: "Cuneo" };
    const blitz = { ...rapid, title: "Blitz Città di Cuneo" };
    assert.equal(timeControlsConflict(rapid.title, blitz.title), true);
    assert.equal(timeControlsConflict("Semilampo di Natale", "Rapid di Natale"), false);
    assert.equal(timeControlsConflict("Città di Cuneo", blitz.title), false);
    assert.equal(timeControlsConflict("Rapid & Blitz Festival", blitz.title), false);
    assert.equal(familySimilarity(rapid, blitz), 0);
    assert.ok(familySimilarity(rapid, { ...rapid, title: "Città di Cuneo" }) >= 0.86);
    // The stored family keys do not change: the comparison, not the key, tells the two apart.
    assert.equal(canonicalFamilyKey(rapid), canonicalFamilyKey(blitz));
  });

  it("canonicalizes country aliases used by source feeds", () => {
    assert.equal(canonicalCountryName("United States of America"), "United States");
    assert.equal(canonicalCountryName("Hong Kong, China"), "China");
    assert.equal(canonicalCountryName("Republic of Turkiye"), "Turkey");
    assert.equal(canonicalCountryName("Korea"), "South Korea");
    assert.equal(canonicalCountryName("Türkiye"), "Turkey");
    assert.equal(canonicalCountryName("Bosnia & Herzegovina"), "Bosnia and Herzegovina");
    assert.equal(canonicalCountryName("Faroer Islands"), "Faroe Islands");
    assert.equal(canonicalCountryName("Russian Federation"), "Russia");
    assert.equal(canonicalCountryName("Viet Nam"), "Vietnam");
    assert.equal(canonicalCountryName("Bosnia and Herzegovina"), "Bosnia and Herzegovina");
  });
});
