const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const { authorizeChildAccess } = require("../utils/childAccess");
const Contact = require("../models/Contact");

// Sync contacts (used by child app)
router.post("/sync", auth, async (req, res) => {
  try {
    // Only a child device may sync contacts.
    if (req.user.role !== "child") {
      return res.status(403).json({ error: "Only a child account can sync contacts." });
    }

    const { contacts } = req.body;
    if (!Array.isArray(contacts)) {
      return res.status(400).json({ error: "contacts must be an array." });
    }
    if (contacts.length > 5000) {
      return res.status(413).json({ error: "Too many contacts in one sync (max 5000)." });
    }

    // Keep only the shape the schema knows about, and cap phone numbers per contact.
    const sanitized = contacts.map((contact) => ({
      name: contact?.name ? String(contact.name).slice(0, 200) : "",
      phoneNumbers: Array.isArray(contact?.phoneNumbers)
        ? contact.phoneNumbers.slice(0, 20).map((phone) => ({
          number: phone?.number ? String(phone.number).slice(0, 50) : String(phone ?? "").slice(0, 50),
        }))
        : [],
    }));

    // Upsert contacts
    const updatedContact = await Contact.findOneAndUpdate(
      { childId: req.user.id },
      { contacts: sanitized, lastSynced: Date.now() },
      { new: true, upsert: true }
    );

    res.json(updatedContact);
  } catch (err) {
    console.error("Contact Sync Error:", err);
    res.status(500).json({ error: "Failed to sync contacts" });
  }
});

// Get contacts (used by parent app)
router.get("/:childId", auth, authorizeChildAccess, async (req, res) => {
  try {
    const contactData = await Contact.findOne({ childId: req.childUserId });
    res.json(contactData || { childId: req.childUserId, contacts: [], lastSynced: null });
  } catch (err) {
    console.error("Fetch Contacts Error:", err);
    res.status(500).json({ error: "Failed to fetch contacts" });
  }
});

module.exports = router;
