const Event = require("../models/Event");
const { cleanCountry, locationFromEvent } = require("../data/locationCoordinates");
const { countryCodeFor } = require("../utils/geocodingSafety");

const coordinateIsValid = ([longitude, latitude] = []) =>
  Number.isFinite(Number(longitude)) &&
  Number.isFinite(Number(latitude)) &&
  longitude >= -180 &&
  longitude <= 180 &&
  latitude >= -90 &&
  latitude <= 90;

const selectors = {
  slug: "slug",
  dedupeKey: "dedupeKey",
  originalId: "source.originalId",
  sourceUrl: "source.url"
};

const resolveTarget = async (item) => {
  const conflict = { reason: "event-identity-conflict" };
  const ids = [item.eventId, item._id].filter((value) => value !== undefined);
  if (ids.some((id) => typeof id !== "string" || !id.trim())) return conflict;
  const [id, otherId] = ids.map((value) => value.trim().toLowerCase());
  if (otherId && id !== otherId) return conflict;

  const filter = {};
  for (const [field, path] of Object.entries(selectors)) {
    const value = item[field];
    if (value == null || value === "") continue;
    if (typeof value !== "string" || !value.trim()) return conflict;
    filter[path] = value.trim();
  }

  // A calendar link can cover many events. Never let it override a specific ID.
  if (id) {
    const event = await Event.findOne({ _id: id });
    if (!event) return { event: null };
    for (const [path, expected] of Object.entries(filter)) {
      const actual = path.split(".").reduce((row, key) => row?.[key], event);
      if (String(actual ?? "").trim() !== expected) return conflict;
    }
    return { event };
  }

  if (!Object.keys(filter).length) return { reason: "missing-event-identity" };
  const candidates = await Event.find(filter).limit(2);
  if (candidates.length > 1) return { reason: "ambiguous-event-identity" };
  return { event: candidates[0] };
};

const cleanCoordinates = (value) => {
  if (!Array.isArray(value) || value.length !== 2) return null;
  if (!value.every((part) => typeof part === "number" || (typeof part === "string" && part.trim()))) return null;
  const coordinates = value.map(Number);
  return coordinateIsValid(coordinates) ? coordinates : null;
};

const coordinateCountryMatches = (event, item) => {
  const current = locationFromEvent(event).country;
  const supplied = cleanCountry(item.country);
  const currentCode = countryCodeFor(current);
  const itemCode = countryCodeFor(supplied);
  if (current && supplied) {
    if (currentCode && itemCode) {
      if (currentCode !== itemCode) return false;
    } else if (current.toLowerCase() !== supplied.toLowerCase()) {
      return false;
    }
  }
  const suppliedCode = String(item.coordinateCountryCode || "").trim().toLowerCase();
  const expectedCode = currentCode || itemCode;
  return !suppliedCode || !expectedCode || suppliedCode === expectedCode;
};

const coordinatePatch = (event, item) => {
  const coordinates = cleanCoordinates(item.coordinates);
  if (!coordinates) return null;

  const [longitude, latitude] = coordinates;
  const currentLocation = event.location?.toObject ? event.location.toObject() : event.location || {};
  const eventLocation = locationFromEvent(event);
  const city = item.city || eventLocation.city || currentLocation.city || "";
  const country = cleanCountry(eventLocation.country || item.country || "");
  const region = item.region || eventLocation.region || currentLocation.region || "";
  const coordinateSource = item.coordinateSource || item.source || "agent-coordinate-backfill";

  return {
    country,
    region,
    location: {
      ...currentLocation,
      city,
      country,
      region,
      latitude,
      longitude,
      coordinates,
      coordinateStatus: "resolved",
      coordinateSource,
      coordinateLabel: item.coordinateLabel || item.label || [city, region, country].filter(Boolean).join(", "),
      geocodedAt: item.geocodedAt ? new Date(item.geocodedAt) : new Date()
    }
  };
};

const applyCoordinatePatch = async (event, item) => {
  const patch = coordinatePatch(event, item);
  if (!patch) return { ok: false, reason: "invalid-coordinates" };

  event.country = event.country || patch.country;
  event.region = event.region || patch.region;
  event.location = patch.location;

  const metadata = event.metadata && typeof event.metadata === "object" && !Array.isArray(event.metadata)
    ? event.metadata
    : {};
  const logistics = metadata.logistics && typeof metadata.logistics === "object" && !Array.isArray(metadata.logistics)
    ? metadata.logistics
    : {};

  metadata.logistics = {
    ...logistics,
    city: logistics.city || patch.location.city,
    country: logistics.country || patch.location.country,
    latitude: patch.location.latitude,
    longitude: patch.location.longitude,
    coordinates: patch.location.coordinates,
    coordinateSource: patch.location.coordinateSource,
    region: logistics.region || patch.location.region
  };

  event.metadata = metadata;
  event.markModified("location");
  event.markModified("metadata");
  await event.save();

  return { ok: true, patch };
};

const applyEventCoordinateUpdates = async ({ items, dryRun = false }) => {
  const result = { updated: [], skipped: [], rejected: [], errors: [] };

  for (const item of Array.isArray(items) ? items : []) {
    try {
      const coordinates = cleanCoordinates(item?.coordinates);
      if (!coordinates) {
        result.rejected.push({ title: item?.title || "", reason: "invalid-coordinates" });
        continue;
      }

      const { event, reason } = await resolveTarget(item);
      if (reason) {
        result.rejected.push({ title: item.title || "", reason });
        continue;
      }
      if (!event) {
        result.skipped.push({ title: item.title || "", reason: "event-not-found" });
        continue;
      }
      if (!coordinateCountryMatches(event, item)) {
        result.rejected.push({ title: item.title || event.title, reason: "coordinate-country-mismatch" });
        continue;
      }

      if (dryRun) {
        result.updated.push({ id: String(event._id), title: event.title, action: "would_update" });
        continue;
      }

      const patchResult = await applyCoordinatePatch(event, { ...item, coordinates });
      if (!patchResult.ok) {
        result.rejected.push({ title: item.title || event.title, reason: patchResult.reason });
        continue;
      }

      result.updated.push({
        id: String(event._id),
        title: event.title,
        coordinates: patchResult.patch.location.coordinates,
        source: patchResult.patch.location.coordinateSource
      });
    } catch (error) {
      result.errors.push({ title: item?.title || "", message: error.message });
    }
  }

  return result;
};

module.exports = {
  applyEventCoordinateUpdates
};
