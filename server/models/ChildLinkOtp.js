const mongoose = require("mongoose");

const childLinkOtpSchema = new mongoose.Schema({
  parentId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  childId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  childEmail: { type: String, required: true, lowercase: true, trim: true },
  otpHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
});

childLinkOtpSchema.index({ parentId: 1, childId: 1 });

module.exports = mongoose.model("ChildLinkOtp", childLinkOtpSchema);
