const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const router = express.Router();
const auth = require("../middleware/auth");
const User = require("../models/User");
const Child = require("../models/Child");
const ChildLinkOtp = require("../models/ChildLinkOtp");
const Location = require("../models/Location");
const Contact = require("../models/Contact");
const { sendChildLinkOtpEmail } = require("../utils/mailer");

const OTP_EXPIRY_MINUTES = 10;
const MAX_OTP_ATTEMPTS = 5;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function findChildByEmail(childEmail) {
  const normalized = String(childEmail || "").trim();
  if (!normalized) return null;
  return User.findOne({
    email: { $regex: new RegExp(`^${escapeRegex(normalized)}$`, "i") },
    role: "child",
  });
}

async function verifyOtpAndConnect({ parentId, childEmail, otp }) {
  const trimmedEmail = String(childEmail || "").trim();
  const trimmedOtp = String(otp || "").trim();

  if (!trimmedEmail || !trimmedOtp) {
    return { status: 400, body: { error: "Child email and OTP are required." } };
  }

  if (!/^\d{6}$/.test(trimmedOtp)) {
    return { status: 400, body: { error: "Please enter a valid 6-digit OTP." } };
  }

  const childUser = await findChildByEmail(trimmedEmail);
  if (!childUser) {
    return { status: 404, body: { error: "Child account not found." } };
  }

  const existingChild = await Child.findOne({ parentId, childId: childUser._id });
  if (existingChild) {
    await ChildLinkOtp.deleteMany({ parentId, childId: childUser._id });
    return { status: 400, body: { error: "Child already linked." } };
  }

  const otpRecord = await ChildLinkOtp.findOne({ parentId, childId: childUser._id });
  if (!otpRecord) {
    return { status: 400, body: { error: "No pending OTP found. Please request a new OTP." } };
  }

  if (otpRecord.expiresAt <= new Date()) {
    await ChildLinkOtp.deleteOne({ _id: otpRecord._id });
    return { status: 400, body: { error: "OTP has expired. Please request a new OTP." } };
  }

  if (otpRecord.attempts >= MAX_OTP_ATTEMPTS) {
    await ChildLinkOtp.deleteOne({ _id: otpRecord._id });
    return { status: 429, body: { error: "Too many invalid attempts. Please request a new OTP." } };
  }

  const isValid = await bcrypt.compare(trimmedOtp, otpRecord.otpHash);
  if (!isValid) {
    otpRecord.attempts += 1;
    if (otpRecord.attempts >= MAX_OTP_ATTEMPTS) {
      await ChildLinkOtp.deleteOne({ _id: otpRecord._id });
      return { status: 429, body: { error: "Too many invalid attempts. Please request a new OTP." } };
    }
    await otpRecord.save();
    const remaining = MAX_OTP_ATTEMPTS - otpRecord.attempts;
    return {
      status: 400,
      body: { error: `Invalid OTP. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.` },
    };
  }

  await ChildLinkOtp.deleteOne({ _id: otpRecord._id });

  // Guard against two links created by concurrent verify calls.
  const newChild = await Child.findOneAndUpdate(
    { parentId, childId: childUser._id },
    { $setOnInsert: { parentId, childId: childUser._id } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  const populatedChild = await Child.findById(newChild._id).populate("childId", "name email");

  return { status: 201, body: populatedChild };
}

// Get all children for a parent (with latest location + contacts summary)
router.get("/", auth, async (req, res) => {
  try {
    if (req.user.role !== "parent") {
      return res.status(403).json({ error: "Access denied." });
    }

    const childrenRecords = await Child.find({ parentId: req.user.id }).populate("childId", "name email");

    // Enrich each child with their latest location and contacts count
    const enriched = await Promise.all(
      childrenRecords.map(async (record) => {
        const childObj = record.toObject();
        const childId = record.childId?._id;

        // Expose the plain child USER id in addition to the populated childId
        // object, so clients never have to guess which id to send back to
        // /api/location/:childId and /api/contacts/:childId.
        childObj.childUserId = childId ? String(childId) : null;
        childObj.linkId = String(record._id);

        if (!childId) return childObj;

        try {
          const [lastLocation, contactDoc] = await Promise.all([
            Location.findOne({ childId }).sort({ timestamp: -1 }).lean(),
            Contact.findOne({ childId }).lean(),
          ]);

          childObj.lastLocation = lastLocation || null;
          childObj.contactsCount = contactDoc?.contacts?.length || 0;
          childObj.contactsLastSynced = contactDoc?.lastSynced || null;
        } catch (enrichErr) {
          console.error("Enrich child data error:", enrichErr.message);
          childObj.lastLocation = null;
          childObj.contactsCount = 0;
          childObj.contactsLastSynced = null;
        }
        return childObj;
      })
    );

    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch children" });
  }
});

// Step 1: Request OTP sent to child's email before connecting
router.post("/request-otp", auth, async (req, res) => {
  try {
    if (req.user.role !== "parent") {
      return res.status(403).json({ error: "Access denied." });
    }

    const { childEmail } = req.body;
    if (!childEmail || !String(childEmail).trim()) {
      return res.status(400).json({ error: "Child email is required." });
    }

    const childUser = await findChildByEmail(childEmail);
    if (!childUser) {
      return res.status(404).json({ error: "Child account not found." });
    }

    const existingChild = await Child.findOne({ parentId: req.user.id, childId: childUser._id });
    if (existingChild) {
      return res.status(400).json({ error: "Child already linked." });
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

    await ChildLinkOtp.deleteMany({ parentId: req.user.id, childId: childUser._id });
    const otpDoc = await ChildLinkOtp.create({
      parentId: req.user.id,
      childId: childUser._id,
      childEmail: childUser.email.toLowerCase(),
      otpHash,
      attempts: 0,
      expiresAt,
    });

    const parentUser = await User.findById(req.user.id).select("name email");

    try {
      const delivery = await sendChildLinkOtpEmail({
        to: childUser.email,
        childName: childUser.name,
        parentName: parentUser?.name,
        parentEmail: parentUser?.email,
        otp,
        expiresInMinutes: OTP_EXPIRY_MINUTES,
      });

      return res.json({
        message: `Verification OTP sent to ${childUser.email}.`,
        childEmail: childUser.email,
        expiresInMinutes: OTP_EXPIRY_MINUTES,
        delivery: delivery.mode,
      });
    } catch (mailErr) {
      await ChildLinkOtp.deleteOne({ _id: otpDoc._id });
      console.error("Send Child OTP Email Error:", mailErr);
      return res.status(500).json({ error: "Failed to send verification OTP email. Check server email configuration." });
    }
  } catch (err) {
    console.error("Request Child OTP Error:", err);
    return res.status(500).json({ error: "Failed to send OTP" });
  }
});

// Step 2: Verify OTP and link child to parent
router.post("/verify-otp", auth, async (req, res) => {
  try {
    if (req.user.role !== "parent") {
      return res.status(403).json({ error: "Access denied." });
    }

    const result = await verifyOtpAndConnect({
      parentId: req.user.id,
      childEmail: req.body.childEmail,
      otp: req.body.otp,
    });
    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error("Verify Child OTP Error:", err);
    return res.status(500).json({ error: "Failed to verify OTP" });
  }
});

// Legacy endpoint: requires OTP verification so direct callers cannot bypass OTP
router.post("/", auth, async (req, res) => {
  try {
    if (req.user.role !== "parent") {
      return res.status(403).json({ error: "Access denied." });
    }

    if (!req.body.otp) {
      return res.status(400).json({
        error: "OTP verification required. Please request an OTP sent to the child's email first.",
      });
    }

    const result = await verifyOtpAndConnect({
      parentId: req.user.id,
      childEmail: req.body.childEmail,
      otp: req.body.otp,
    });
    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error("Add Child Error:", err);
    return res.status(500).json({ error: "Failed to add child" });
  }
});

module.exports = router;
