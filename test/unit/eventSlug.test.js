const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { eventSlug, transliterate } = require("../../src/utils/eventSlug");
const slugify = require("../../src/utils/slugify");

describe("event slugs", () => {
  it("writes Cyrillic titles in Latin letters instead of their numbers", () => {
    assert.equal(eventSlug("Финал Открытого Кубка Новосибирска по быстрым шахматам"), "final-otkrytogo-kubka-novosibirska-po-bystrym-shakhmatam");
    assert.equal(eventSlug("Турнир памяти Г.И. Журавлева 2026 (младшая группа)"), "turnir-pamyati-g-i-zhuravleva-2026-mladshaya-gruppa");
    assert.equal(eventSlug("Декабрьская классика — ШК «Этюд» (группы A, B и C)"), "dekabrskaya-klassika-shk-etyud-gruppy-a-b-i-c");
    assert.equal(eventSlug("⚡Первенство школы \"Первые шаги\"⚡"), "pervenstvo-shkoly-pervye-shagi");
  });

  it("covers Ukrainian, Kazakh and Greek letters, accented or not", () => {
    assert.equal(eventSlug("Кубок Києва"), "kubok-kiyeva");
    assert.equal(eventSlug("Қазақстан чемпионаты"), "qazaqstan-chempionaty");
    assert.equal(eventSlug("ΠΑΝΕΛΛΗΝΙΟ ΑΝΟΙΚΤΟ ΑΤΟΜΙΚΟ ΠΡΩΤΑΘΛΗΜΑ"), "panellinio-anoikto-atomiko-protathlima");
    assert.equal(eventSlug("Άγιος Ιωάννης Ρέντης"), "agios-ioannis-rentis");
  });

  it("keeps Latin titles as slugify made them, and fixes the letters it dropped", () => {
    for (const title of ["Milano International Open Rapid", "Internationál Open 2026", "Torneo dell'Epifania"]) {
      assert.equal(eventSlug(title), slugify(title), title);
    }
    assert.equal(eventSlug("Łódź Open"), "lodz-open");
    assert.equal(eventSlug("Großes Schachturnier"), "grosses-schachturnier");
  });

  it("leaves scripts without a table to the old fallback", () => {
    assert.equal(eventSlug("全国象棋锦标赛"), "event");
    assert.equal(transliterate("全国"), "全国");
  });
});
