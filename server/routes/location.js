const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const { authorizeChildAccess } = require("../utils/childAccess");
const Location = require("../models/Location");
const Child = require("../models/Child");

// Post location (used by child app)
router.post("/", auth, async (req, res) => {
  try {
    // Only a child device may report location.
    if (req.user.role !== "child") {
      return res.status(403).json({ error: "Only a child account can report location." });
    }

    const { latitude, longitude, speed } = req.body;
    if (
      typeof latitude !== "number" ||
      typeof longitude !== "number" ||
      Number.isNaN(latitude) ||
      Number.isNaN(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return res.status(400).json({ error: "Valid latitude and longitude are required." });
    }

    const numericSpeed = Number.isFinite(Number(speed)) ? Number(speed) : 0;

    const location = await Location.create({
      childId: req.user.id,
      latitude,
      longitude,
      speed: numericSpeed
    });

    const io = req.app.get("io");
    if (io) {
      io.to(`child_${req.user.id}`).emit("location-update", {
        childId: req.user.id,
        latitude,
        longitude,
        speed: numericSpeed,
        timestamp: location.timestamp
      });
    }

    // Check if speed exceeds 60 km/h (speed from expo-location is in m/s)
    // 60 km/h = 16.6667 m/s
    if (numericSpeed > 16.67) {
      const User = require("../models/User");
      const { sendPushNotification } = require("../utils/push");

      const childLinks = await Child.find({ childId: req.user.id }).populate("parentId");
      const childUser = await User.findById(req.user.id);

      for (let link of childLinks) {
        const parent = link.parentId;
        if (parent && parent.expoPushToken) {
          await sendPushNotification(
            parent.expoPushToken,
            "⚠️ Speeding Alert ⚠️",
            `${childUser.name} is travelling at over 60 km/h!`,
            { type: "speeding", childId: req.user.id, speed: numericSpeed }
          );
        }
      }
    }

    res.status(201).json(location);
  } catch (err) {
    console.error("Location Save Error:", err);
    res.status(500).json({ error: "Failed to save location" });
  }
});

// Get location history (used by parent app)
router.get("/:childId", auth, authorizeChildAccess, async (req, res) => {
  try {
    const targetChildId = req.childUserId;

    const locations = await Location.find({ childId: targetChildId })
      .sort({ timestamp: -1 })
      .limit(50); // get last 50 locations

    res.json(locations);
  } catch (err) {
    console.error("Fetch Locations Error:", err);
    res.status(500).json({ error: "Failed to fetch locations" });
  }
});

module.exports = router;
