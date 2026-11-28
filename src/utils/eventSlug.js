const slugify = require("./slugify");

// slugify keeps only a-z and 0-9, so a Cyrillic or Greek tournament got a slug made of its numbers
// ("2026-48", "a-b-c") or the fallback ("event-76"): 52 upcoming events on 28 Nov 2026 (TW-1458).
// Event slugs are now written in Latin letters first. Only new events get a slug (an update keeps the
// stored one), so no address that already exists changes. Scripts without a table here (Chinese,
// Arabic...) are left as they were.
const LETTERS = {
  // Russian and the shared Cyrillic letters
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k",
  л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts",
  ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
  // Ukrainian, Belarusian
  є: "ye", і: "i", ї: "yi", ґ: "g", ў: "u",
  // Kazakh, Kyrgyz
  ә: "a", ғ: "g", қ: "q", ң: "n", ө: "o", ұ: "u", ү: "u", һ: "h",
  // Serbian, Macedonian
  ђ: "dj", ј: "j", љ: "lj", њ: "nj", ћ: "c", џ: "dz", ѓ: "gj", ќ: "kj", ѕ: "dz",
  // Greek (accented letters lose their accent first)
  α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i", κ: "k", λ: "l", μ: "m",
  ν: "n", ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o",
  // Latin letters that Unicode does not split into a base letter and an accent
  ł: "l", ø: "o", æ: "ae", œ: "oe", ß: "ss", đ: "d", þ: "th", ı: "i"
};

const transliterate = (value) =>
  [...String(value || "").toLowerCase()]
    .map((character) => {
      if (Object.hasOwn(LETTERS, character)) return LETTERS[character];
      const base = character.normalize("NFKD").replace(/[̀-ͯ]/g, "");
      return Object.hasOwn(LETTERS, base) ? LETTERS[base] : character;
    })
    .join("");

const eventSlug = (title, options) => slugify(transliterate(title), options);

module.exports = { eventSlug, transliterate };
