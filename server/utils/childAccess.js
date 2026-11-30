const mongoose = require("mongoose");
const Child = require("../models/Child");

/**
 * Resolve an incoming "child identifier" to the child USER id.
 *
 * Client apps get their child id from two different places and mix them up:
 *   - GET /api/children        -> returns the Child LINK document (_id) and childId (user)
 *   - auth token of the child  -> the child USER id
 *
 * Older app builds send the Child link _id to /api/location/:childId,
 * /api/contacts/:childId and socket "join-child", which used to fail the
 * ownership check and answer 403, so the parent saw no location/contacts.
 * Accept BOTH ids here so either one works.
 *
 * Returns { ok: true, childUserId, isSelf } or { ok: false, status, error }.
 */
async function resolveChildAccess(user, rawId) {
  const raw = String(rawId || "").trim();

  if (!raw) {
    return { ok: false, status: 400, error: "Child id is required." };
  }

  if (!mongoose.Types.ObjectId.isValid(raw)) {
    return { ok: false, status: 400, error: "Invalid child id." };
  }

  // A child always sees their own data.
  if (String(user.id) === raw) {
    return { ok: true, childUserId: String(user.id), isSelf: true, link: null };
  }

  // A parent is allowed if `raw` is either the link _id or the child user _id.
  const link = await Child.findOne({
    parentId: user.id,
    $or: [{ _id: raw }, { childId: raw }],
  });

  if (!link) {
    return { ok: false, status: 403, error: "Access denied for this child." };
  }

  return { ok: true, childUserId: String(link.childId), isSelf: false, link };
}

/**
 * Express middleware: puts the resolved child USER id on req.childUserId
 * and the matching Child link (if any) on req.childLink.
 */
async function authorizeChildAccess(req, res, next) {
  const source = req.params.childId ?? req.body.childId ?? req.query.childId;
  try {
    const result = await resolveChildAccess(req.user, source);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    req.childUserId = result.childUserId;
    req.childLink = result.link;
    req.isSelf = result.isSelf;
    return next();
  } catch (err) {
    console.error("Child access check error:", err.message);
    return res.status(500).json({ error: "Failed to verify child access." });
  }
}

module.exports = { resolveChildAccess, authorizeChildAccess };