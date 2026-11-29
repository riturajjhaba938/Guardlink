const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const Contact = require("../models/Contact");
const Child = require("../models/Child");

// Sync contacts (used by child app)
router.post("/sync", auth, async (req, res) => {
  try {
    const { contacts } = req.body;
    
    // Upsert contacts
    const updatedContact = await Contact.findOneAndUpdate(
      { childId: req.user.id },
      { contacts, lastSynced: Date.now() },
      { new: true, upsert: true }
    );

    res.json(updatedContact);
  } catch (err) {
    res.status(500).json({ error: "Failed to sync contacts" });
  }
});

// Get contacts (used by parent app)
router.get("/:childId", auth, async (req, res) => {
  try {
    const targetChildId = String(req.params.childId);
    const isSelf = String(req.user.id) === targetChildId;
    if (!isSelf) {
      const isLinkedParent = await Child.exists({
        parentId: req.user.id,
        childId: targetChildId,
      });
      if (!isLinkedParent) {
        return res.status(403).json({ error: "Access denied for this child." });
      }
    }

    const contactData = await Contact.findOne({ childId: targetChildId });
    res.json(contactData || { contacts: [] });
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch contacts" });
  }
});

module.exports = router;
