require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const jwt = require("jsonwebtoken");
const { resolveChildAccess } = require("./utils/childAccess");
const { getEmailProvider } = require("./utils/mailer");

const authRoutes = require("./routes/auth");
const childrenRoutes = require("./routes/children");
const locationRoutes = require("./routes/location");
const contactsRoutes = require("./routes/contacts");
const usersRoutes = require("./routes/users");
const emergencyRoutes = require("./routes/emergency");

const app = express();
app.set("trust proxy", 1);
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

const PORT = process.env.PORT || 5000;

// Store io instance for routes
app.set("io", io);

// Middleware
app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

// Socket.IO JWT Authentication
io.use((socket, next) => {
  try {
    const authHeader = socket.handshake.headers?.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : null;
    const token = socket.handshake.auth?.token || bearerToken;

    if (!token) {
      return next(new Error("Authentication error: No token provided."));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    socket.user = decoded;
    return next();
  } catch (err) {
    return next(new Error("Authentication error: Invalid token."));
  }
});

// Socket.IO Real-time Connection
io.on("connection", (socket) => {
  console.log(`[Socket] Client connected: ${socket.id} (${socket.user?.role})`);

  socket.on("join-child", async (childId) => {
    try {
      if (!childId) return;

      // Accepts either the Child link _id or the child USER _id, so both
      // parent app builds join the right room.
      const result = await resolveChildAccess(socket.user || {}, childId);
      if (!result.ok) {
        console.warn(`[Socket] join-child denied (${result.status}): ${result.error}`);
        socket.emit("join-child-error", { error: result.error });
        return;
      }

      const targetChildId = result.childUserId;
      socket.join(`child_${targetChildId}`);
      console.log(`[Socket] Joined child room: child_${targetChildId}`);
      socket.emit("join-child-ok", { childId: targetChildId });
    } catch (err) {
      console.error("[Socket] join-child error:", err.message);
    }
  });

  socket.on("child-location-update", (data) => {
    if (socket.user?.role !== "child" || !data) return;
    const childId = String(socket.user.id);
    const payload = {
      latitude: data.latitude,
      longitude: data.longitude,
      speed: data.speed || 0,
      timestamp: data.timestamp || new Date().toISOString(),
      childId,
    };
    io.to(`child_${childId}`).emit("location-update", payload);
  });

  socket.on("disconnect", () => {
    console.log(`[Socket] Client disconnected: ${socket.id}`);
  });
});

// Health check endpoints for Render & keep-alive monitors
const healthHandler = (req, res) => {
  res.json({
    status: "ok",
    service: "GuardianLink API",
    database: mongoose.connection.readyState === 1 ? "connected" : "connecting",
    emailProvider: getEmailProvider() || "none",
  });
};
app.get("/", healthHandler);
app.get("/health", healthHandler);

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/children", childrenRoutes);
app.use("/api/location", locationRoutes);
app.use("/api/contacts", contactsRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/emergency", emergencyRoutes);

// JSON 404 for unknown API routes
app.use((req, res, next) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
  }
  return next();
});

// Central error handler so multer/validation errors return JSON, not HTML
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error("Unhandled error:", err);
  if (res.headersSent) return;
  const status = err.status || err.statusCode || 500;
  const message =
    err.code === "LIMIT_FILE_SIZE"
      ? "Image is too large (max 2MB)."
      : err.message || "Internal server error";
  res.status(status).json({ error: message });
});

// Connect to MongoDB
if (!process.env.MONGO_URI) {
  console.error("FATAL: MONGO_URI is not set. The API cannot run without a database.");
  process.exit(1);
}

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB connected successfully"))
  .catch((err) => console.error("MongoDB connection error:", err));

server.listen(PORT, () => {
  console.log(`Server & WebSockets running on port ${PORT}`);
});
