require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const jwt = require("jsonwebtoken");
const Child = require("./models/Child");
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
app.use(express.json());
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
      const targetChildId = String(childId);

      if (socket.user?.role === "child") {
        if (String(socket.user.id) !== targetChildId) {
          return;
        }
      } else if (socket.user?.role === "parent") {
        const isLinked = await Child.exists({
          parentId: socket.user.id,
          childId: targetChildId,
        });
        if (!isLinked) {
          return;
        }
      } else {
        return;
      }

      socket.join(`child_${targetChildId}`);
      console.log(`[Socket] Joined child room: child_${targetChildId}`);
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

// Connect to MongoDB
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB connected successfully"))
  .catch((err) => console.error("MongoDB connection error:", err));

server.listen(PORT, () => {
  console.log(`Server & WebSockets running on port ${PORT}`);
});
