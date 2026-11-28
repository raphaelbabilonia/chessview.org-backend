const mongoose = require("mongoose");
const Event = require("../models/Event");
const Section = require("../models/Section");
const Player = require("../models/Player");
const Round = require("../models/Round");
const Pairing = require("../models/Pairing");
const Registration = require("../models/Registration");
const EventDocument = require("../models/EventDocument");
const calculateStandings = require("../utils/calculateStandings");
const { canManageEvent, canViewEvent, publicEventStatuses } = require("../utils/permissions");
const { eventListItem, isIndexableEvent, publicEventDetail, publicEventLinks, publicOrganizer, publicPlayer } = require("../utils/publicSerializers");
const { eventSlug } = require("../utils/eventSlug");
const { excludeSyntheticTestEventsQuery, isSyntheticTestEvent } = require("../utils/syntheticTestEvents");

const MAX_PUBLIC_LIMIT = 100;
// Far beyond the last real page, and small enough that skip stays a number MongoDB accepts.
const MAX_PUBLIC_PAGE = 10000;
const KNOWN_COUNTRIES_TTL_MS = process.env.NODE_ENV === "test" ? 0 : 5 * 60 * 1000;
const CATALOG_CACHE_MS = process.env.NODE_ENV === "test" ? 0 : 60 * 1000;
const MAX_TEXT_FILTER_LENGTH = 120;
const SEASON_LONG_MS = 30 * 24 * 60 * 60 * 1000;
const PUBLIC_SEARCH_FIELDS = ["title", "city", "country", "source.name"];
const TIME_CONTROL_FIELDS = [
  "timeControl",
  "metadata.format.timeControl",
  "metadata.format.timeControlCategory",
  "metadata.format.speedLabel"
];
const EVENT_LIST_FIELDS = [
  "_id",
  "title",
  "slug",
  "description",
  "city",
  "venueName",
  "address",
  "startDate",
  "endDate",
  "status",
  "registrationStatus",
  "timeControl",
  "country",
  "region",
  "location.coordinates",
  "location.longitude",
  "location.latitude",
  "location.lng",
  "location.lat",
  "location.province",
  "sourceOrganizerName",
  "websiteUrl",
  "resultsUrl",
  "regulationsUrl",
  "source",
  "externalLinks",
  "dataQualityScore",
  "metadata",
  "createdAt",
  "updatedAt"
];

const startOfTodayUtc = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
};

const booleanQuery = (value) => String(value || "").toLowerCase() === "true";

const firstQueryValue = (value) => (Array.isArray(value) ? value[0] : value);

const queryText = (value) =>
  String(firstQueryValue(value) || "")
    .trim()
    .slice(0, MAX_TEXT_FILTER_LENGTH);

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const literalRegex = (value) => new RegExp(escapeRegex(value), "i");

const exactRegex = (value) => new RegExp(`^${escapeRegex(value)}$`, "i");

// "Oman" used to list Romania, "Niger" Nigeria and "Guinea" Papua New Guinea, because the country
// filter matched anywhere in the name. A value that is a country name in the data is matched whole;
// anything else is still a partial search, so a visitor can type "ital".
let knownCountries = { loadedAt: 0, names: new Set() };
const isKnownCountry = async (value) => {
  if (Date.now() - knownCountries.loadedAt >= KNOWN_COUNTRIES_TTL_MS) {
    const names = await Event.distinct("country", { isPublic: true });
    knownCountries = { loadedAt: Date.now(), names: new Set(names.map((name) => String(name || "").trim().toLowerCase()).filter(Boolean)) };
  }
  return knownCountries.names.has(value.toLowerCase());
};

const queryDate = (value) => {
  const raw = firstQueryValue(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

const matchesAnyField = (fields, value) => ({
  $or: fields.map((field) => ({ [field]: literalRegex(value) }))
});

// Leagues that began months ago must not bury tournaments people can still enter,
// while an ordinary event running this week stays near the top.
const upcomingFirstEvents = (filter, pagination, today) =>
  Event.aggregate([
    { $match: filter },
    {
      $addFields: {
        seasonUnderway: {
          $cond: [
            {
              $and: [
                { $lt: ["$startDate", today] },
                { $gt: [{ $subtract: ["$endDate", "$startDate"] }, SEASON_LONG_MS] }
              ]
            },
            1,
            0
          ]
        }
      }
    },
    { $sort: { seasonUnderway: 1, startDate: 1, _id: 1 } },
    ...(pagination.enabled ? [{ $skip: pagination.skip }, { $limit: pagination.limit }] : []),
    { $project: Object.fromEntries(EVENT_LIST_FIELDS.map((field) => [field, 1])) }
  ]);

const parsePositiveInt = (value, fallback) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(Math.trunc(parsed), 1);
};

const paginationFromQuery = (query) => {
  const limit = Math.min(parsePositiveInt(query.limit, 50), MAX_PUBLIC_LIMIT);
  const page = Math.min(parsePositiveInt(query.page, 1), MAX_PUBLIC_PAGE);
  return {
    enabled: true,
    limit,
    page,
    skip: (page - 1) * limit
  };
};

const paginationMeta = (total, pagination) => ({
  count: pagination.enabled ? Math.min(Math.max(total - pagination.skip, 0), pagination.limit) : total,
  total,
  limit: pagination.enabled ? pagination.limit : total,
  page: pagination.enabled ? pagination.page : 1,
  pages: pagination.enabled ? Math.max(Math.ceil(total / pagination.limit), 1) : 1,
  hasNext: pagination.enabled ? pagination.skip + pagination.limit < total : false,
  hasPrev: pagination.enabled ? pagination.page > 1 : false
});

const applyPagination = (items, pagination) =>
  pagination.enabled ? items.slice(pagination.skip, pagination.skip + pagination.limit) : items;

const sendEventList = (res, data, total, pagination) => {
  const payload = { success: true, data };
  payload.meta = paginationMeta(total, pagination);
  return res.json(payload);
};

const eventCountMap = async (Model, eventIds) => {
  if (!eventIds.length) return new Map();
  const counts = await Model.aggregate([
    { $match: { event: { $in: eventIds } } },
    { $group: { _id: "$event", count: { $sum: 1 } } }
  ]);
  return new Map(counts.map((item) => [String(item._id), item.count]));
};

const makeSlug = async (title) => {
  const base = eventSlug(title);
  let slug = base;
  let suffix = 2;
  while (await Event.findOne({ slug })) {
    slug = `${base}-${suffix++}`;
  }
  return slug;
};

const filterEvents = (events, query) => {
  const search = String(query.search || "").toLowerCase();
  const city = String(query.city || "").toLowerCase();
  const country = String(query.country || "").toLowerCase();
  const source = String(query.source || "").toLowerCase();
  const status = String(query.status || "");
  const from = query.from ? new Date(query.from) : null;
  const to = query.to ? new Date(query.to) : null;
  const activeFrom = query.activeFrom ? new Date(query.activeFrom) : null;

  return events.filter((event) => {
    if (search && !event.title.toLowerCase().includes(search)) return false;
    if (city && !event.city.toLowerCase().includes(city)) return false;
    if (country && !String(event.country || "").toLowerCase().includes(country)) return false;
    if (source && !String(event.source?.name || "").toLowerCase().includes(source)) return false;
    if (status && event.status !== status) return false;
    if (activeFrom && new Date(event.endDate || event.startDate) < activeFrom) return false;
    if (from && new Date(event.startDate) < from) return false;
    if (to && new Date(event.startDate) > to) return false;
    return true;
  });
};

const listEvents = async (req, res) => {
  const pagination = paginationFromQuery(req.query);
  const mine = req.query.mine === "true";
  const search = queryText(req.query.search);
  const city = queryText(req.query.city);
  const country = queryText(req.query.country);
  const source = queryText(req.query.source);
  const status = queryText(req.query.status);
  const timeControl = queryText(req.query.timeControl);
  const activeFrom = queryDate(req.query.activeFrom);
  const from = queryDate(req.query.from);
  const to = queryDate(req.query.to);
  const explicitDateWindow = activeFrom || from || to;
  const filter =
    mine
      ? req.user?.role === "admin"
        ? {}
        : { organizer: req.user?._id }
      : { isPublic: true, status: { $in: publicEventStatuses } };

  if (!mine) {
    Object.assign(filter, excludeSyntheticTestEventsQuery());
  }

  const textFilters = [
    ...(search && !mine ? [matchesAnyField(PUBLIC_SEARCH_FIELDS, search)] : []),
    ...(timeControl ? [matchesAnyField(TIME_CONTROL_FIELDS, timeControl)] : [])
  ];
  if (textFilters.length) filter.$and = [...(filter.$and || []), ...textFilters];
  if (search && mine) filter.title = literalRegex(search);
  if (city) filter.city = literalRegex(city);
  if (country) filter.country = (await isKnownCountry(country)) ? exactRegex(country) : literalRegex(country);
  if (source) filter["source.name"] = literalRegex(source);
  if (status) {
    filter.status = mine || publicEventStatuses.includes(status) ? status : "__not_public__";
  }
  if (activeFrom) {
    filter.endDate = { $gte: activeFrom };
  }
  if (!mine && !booleanQuery(req.query.includePast) && !explicitDateWindow) {
    filter.endDate = { $gte: startOfTodayUtc() };
  }
  if (from || to) {
    filter.startDate = {};
    if (from) filter.startDate.$gte = from;
    if (to) filter.startDate.$lte = to;
  }

  let query = upcomingFirstEvents(filter, pagination, activeFrom || startOfTodayUtc());
  const newestAdded = !mine && queryText(req.query.sort) === "recent";
  if (mine || newestAdded) {
    query = Event.find(filter)
      .select(EVENT_LIST_FIELDS.join(" "))
      .sort(newestAdded ? { createdAt: -1, _id: -1 } : { startDate: 1 });
    if (pagination.enabled) query = query.skip(pagination.skip).limit(pagination.limit);
    query = query.lean();
  }

  const [events, total] = await Promise.all([
    query,
    Event.countDocuments(filter)
  ]);
  const eventIds = events.map((event) => event._id);
  const [sectionsByEvent, playersByEvent, roundsByEvent] = await Promise.all([
    eventCountMap(Section, eventIds),
    eventCountMap(Player, eventIds),
    eventCountMap(Round, eventIds)
  ]);
  const data = events.map((event) => {
    const eventId = String(event._id);
    return {
      ...eventListItem(event),
      sectionsCount: sectionsByEvent.get(eventId) || 0,
      playersCount: playersByEvent.get(eventId) || 0,
      roundsCount: roundsByEvent.get(eventId) || 0
    };
  });
  return sendEventList(res, data, total, pagination);
};

// The catalog is the whole public calendar in one response (4.8 MB with past events) and feeds the
// maps, the country pages and the sitemap. It is built at most once a minute per variant.
const catalogCache = new Map();

const listEventCatalog = async (req, res) => {
  const cacheKey = `${booleanQuery(req.query.includePast)}|${booleanQuery(req.query.indexableOnly)}`;
  const cached = catalogCache.get(cacheKey);
  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  if (cached && Date.now() - cached.builtAt < CATALOG_CACHE_MS) return res.type("application/json").send(cached.body);

  const filter = {
    isPublic: true,
    status: { $in: publicEventStatuses },
    ...excludeSyntheticTestEventsQuery()
  };
  if (!booleanQuery(req.query.includePast)) {
    filter.endDate = { $gte: startOfTodayUtc() };
  }

  const events = await Event.find(filter)
    .select([
      "_id",
      "title",
      "slug",
      "city",
      "country",
      "region",
      "location",
      "coordinates",
      "longitude",
      "latitude",
      "lng",
      "lat",
      "startDate",
      "endDate",
      "status",
      "timeControl",
      "websiteUrl",
      "resultsUrl",
      "regulationsUrl",
      "externalLinks",
      "source.name",
      "source.url",
      "metadata.logistics.coordinates",
      "metadata.logistics.longitude",
      "metadata.logistics.latitude",
      "metadata.logistics.lng",
      "metadata.logistics.lat",
      "metadata.logistics.country",
      "metadata.logistics.city",
      "metadata.logistics.province",
      "metadata.logistics.region",
      "metadata.format.timeControl",
      "metadata.format.timeControlCategory",
      "metadata.format.speedLabel",
      "updatedAt"
    ].join(" "))
    .sort({ startDate: 1 })
    .lean();

  const compactEvents = events.map((event) => {
    const location = event.location || {};
    const logistics = event.metadata?.logistics || {};
    const format = event.metadata?.format || {};
    const coordinateCandidates = [
      location.coordinates,
      logistics.coordinates,
      [location.longitude ?? location.lng, location.latitude ?? location.lat],
      [logistics.longitude ?? logistics.lng, logistics.latitude ?? logistics.lat]
    ];
    const coordinates = coordinateCandidates.find(
      (candidate) =>
        Array.isArray(candidate) &&
        candidate.length >= 2 &&
        candidate.slice(0, 2).every((value) => Number.isFinite(Number(value)))
    );

    return {
      _id: event._id,
      title: event.title,
      slug: event.slug,
      city: event.city || location.city || logistics.city || "",
      country: event.country || location.country || logistics.country || "",
      region: event.region || location.region || location.province || logistics.region || logistics.province || "",
      ...(coordinates ? { coordinates: coordinates.slice(0, 2).map(Number) } : {}),
      startDate: event.startDate,
      endDate: event.endDate,
      status: event.status,
      timeControl: event.timeControl || format.timeControlCategory || format.timeControl || format.speedLabel || "",
      source: { name: event.source?.name || "" },
      indexable: isIndexableEvent(event),
      updatedAt: event.updatedAt
    };
  });
  const data = booleanQuery(req.query.indexableOnly) ? compactEvents.filter((event) => event.indexable) : compactEvents;

  const body = JSON.stringify({
    success: true,
    data,
    meta: { count: data.length }
  });
  if (CATALOG_CACHE_MS > 0) catalogCache.set(cacheKey, { builtAt: Date.now(), body });
  return res.type("application/json").send(body);
};

const getEvent = async (req, res) => {
  const query = mongoose.Types.ObjectId.isValid(req.params.id)
    ? { _id: req.params.id }
    : { slug: req.params.id };
  const event = await Event.findOne(query).populate("organizer", "name email role").lean();
  if (!event) return res.status(404).json({ success: false, message: "Event not found" });
  if (isSyntheticTestEvent(event) && !canManageEvent(req.user, event)) {
    return res.status(404).json({ success: false, message: "Event not found" });
  }
  if (!canViewEvent(req.user, event)) {
    return res.status(403).json({ success: false, message: "This event is not public" });
  }
  const manageable = canManageEvent(req.user, event);

  const [sections, players, rounds, pairings, registrations, documents] = await Promise.all([
    Section.find({ event: event._id }).sort({ _id: 1 }).lean(),
    Player.find({ event: event._id }).sort({ _id: 1 }).lean(),
    Round.find({ event: event._id }).sort({ number: 1 }).lean(),
    Pairing.find({ event: event._id }).sort({ _id: 1 }).lean(),
    Registration.find({ event: event._id }).sort({ _id: 1 }).lean(),
    EventDocument.find({ event: event._id }).sort({ type: 1, label: 1 }).lean()
  ]);
  const safePlayers = manageable ? players : players.map(publicPlayer);

  res.json({
    success: true,
    data: {
      ...(manageable ? event : publicEventDetail(event)),
      ...publicEventLinks(event),
      organizer: manageable ? event.organizer : publicOrganizer(event.organizer),
      sections,
      players: safePlayers,
      rounds,
      pairings,
      registrations: manageable ? registrations : [],
      documents,
      standings: calculateStandings(safePlayers, pairings)
    }
  });
};

const createEvent = async (req, res) => {
  const event = await Event.create({
    ...req.body,
    organizer: req.user._id,
    slug: await makeSlug(req.body.title)
  });
  res.status(201).json({ success: true, data: event });
};

const updateEvent = async (req, res) => {
  const event = await Event.findById(req.params.id);
  if (!event) return res.status(404).json({ success: false, message: "Event not found" });
  if (!canManageEvent(req.user, event)) {
    return res.status(403).json({ success: false, message: "You can only edit your own events" });
  }
  Object.assign(event, req.body);
  await event.save();
  res.json({ success: true, data: event });
};

const deleteEvent = async (req, res) => {
  const event = await Event.findById(req.params.id);
  if (!event) return res.status(404).json({ success: false, message: "Event not found" });
  if (!canManageEvent(req.user, event)) {
    return res.status(403).json({ success: false, message: "You can only delete your own events" });
  }
  await Promise.all([
    Section.deleteMany({ event: event._id }),
    Registration.deleteMany({ event: event._id }),
    Player.deleteMany({ event: event._id }),
    Round.deleteMany({ event: event._id }),
    Pairing.deleteMany({ event: event._id }),
    EventDocument.deleteMany({ event: event._id }),
    event.deleteOne()
  ]);
  res.json({ success: true, data: { id: req.params.id } });
};

module.exports = {
  listEvents,
  listEventCatalog,
  getEvent,
  createEvent,
  updateEvent,
  deleteEvent
};
