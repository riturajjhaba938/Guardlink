const mongoose = require("mongoose");

const childSchema = new mongoose.Schema({
  parentId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  childId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  pairingCode: { type: String }, // Optional: if using codes to pair
});

// One link per (parent, child) pair, and fast lookups by child.
childSchema.index({ parentId: 1, childId: 1 }, { unique: true });
childSchema.index({ childId: 1 });

module.exports = mongoose.model("Child", childSchema);
