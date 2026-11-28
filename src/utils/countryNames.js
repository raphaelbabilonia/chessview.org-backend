const ALIASES = new Map(Object.entries({
  "u.s.a.": "United States",
  us: "United States",
  usa: "United States",
  "united states of america": "United States",
  "people's republic of china": "China",
  "hong kong": "China",
  hongkong: "China",
  "hong kong, china": "China",
  türkiye: "Turkey",
  "türkiye": "Turkey",
  turkiye: "Turkey",
  "republic of turkiye": "Turkey",
  "republic of turkey": "Turkey",
  korea: "South Korea",
  "republic of korea": "South Korea",
  "czech republic": "Czechia",
  // Sources spell these differently; each spelling became its own country page (28 Nov 2026).
  "bosnia & herzegovina": "Bosnia and Herzegovina",
  "bosnia-herzegovina": "Bosnia and Herzegovina",
  "faroer islands": "Faroe Islands",
  "russian federation": "Russia",
  "viet nam": "Vietnam",
  "iran, islamic republic of": "Iran",
  "islamic republic of iran": "Iran",
  "republic of moldova": "Moldova",
  "korea, republic of": "South Korea"
}));

const canonicalCountryName = (value) => {
  const clean = String(value || "").replace(/\s+/g, " ").trim();
  return ALIASES.get(clean.toLowerCase()) || clean;
};

module.exports = { canonicalCountryName };
