const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const cors = require("cors");
const { cert, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");

const rootDir = path.join(__dirname, "..");
const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH
  ? path.resolve(rootDir, process.env.FIREBASE_SERVICE_ACCOUNT_PATH)
  : path.join(__dirname, "serviceAccountKey.json");

let useFirestore = false;
let db = null;

if (fs.existsSync(serviceAccountPath)) {
  const serviceAccount = require(serviceAccountPath);
  initializeApp({ credential: cert(serviceAccount) });
  db = getFirestore();
  useFirestore = true;
} else {
  console.warn(
    "[SkillVanta] backend/serviceAccountKey.json not found — running with in-memory data store."
  );
}

// In-memory fallback store used when Firebase Admin credentials are not configured
const memoryUsers = new Map();
const memoryRequests = new Map();

const decodeJwtPayload = (token) => {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    const uid = payload.user_id || payload.sub;
    if (!uid || typeof uid !== "string") return null;
    if (typeof payload.exp === "number" && payload.exp * 1000 < Date.now()) return null;
    return {
      uid,
      email: typeof payload.email === "string" ? payload.email : "",
      name: typeof payload.name === "string" ? payload.name : ""
    };
  } catch {
    return null;
  }
};

const app = express();
const port = Number(process.env.PORT) || 3000;
const host = "0.0.0.0";

app.use(cors());
app.use(express.json({ limit: "100kb" }));

const authenticate = async (req, res, next) => {
  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: "A Firebase ID token is required." });
  }

  if (useFirestore) {
    try {
      req.authUser = await getAuth().verifyIdToken(match[1]);
      return next();
    } catch (error) {
      console.error("Firebase token verification failed:", error);
      return res.status(401).json({ error: "The Firebase ID token is invalid or expired." });
    }
  }

  const decoded = decodeJwtPayload(match[1]);
  if (!decoded) {
    return res.status(401).json({ error: "The Firebase ID token is invalid or expired." });
  }
  req.authUser = decoded;
  if (!memoryUsers.has(decoded.uid)) {
    memoryUsers.set(decoded.uid, {
      uid: decoded.uid,
      name: decoded.name || decoded.email || "Student",
      email: decoded.email || "",
      college: "",
      bio: "",
      skillsOffered: [],
      skillsWanted: [],
      createdAt: new Date().toISOString()
    });
  }
  return next();
};

app.use("/api", authenticate);

const serializeRequest = (snapshot) => {
  const request = snapshot.data();
  const timestamp = request.timestamp;
  return {
    ...request,
    id: snapshot.id,
    timestamp: timestamp && typeof timestamp.toDate === "function"
      ? timestamp.toDate().toISOString()
      : timestamp || null
  };
};

app.get("/api/users", async (req, res) => {
  try {
    if (!useFirestore) {
      return res.json([...memoryUsers.values()]);
    }
    const snapshot = await db.collection("users").get();
    return res.json(snapshot.docs.map((userDoc) => ({
      ...userDoc.data(),
      uid: userDoc.id
    })));
  } catch (error) {
    console.error("Failed to fetch users:", error);
    return res.status(500).json({ error: "Failed to fetch users." });
  }
});

app.put("/api/users/:id", async (req, res) => {
  if (req.params.id !== req.authUser.uid) {
    return res.status(403).json({ error: "You may only update your own profile." });
  }

  const allowedFields = ["name", "college", "bio", "skillsOffered", "skillsWanted"];
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const updates = {};
  for (const field of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      updates[field] = body[field];
    }
  }
  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: "Provide at least one profile field to update." });
  }
  if (("name" in updates && typeof updates.name !== "string") ||
      ("college" in updates && typeof updates.college !== "string") ||
      ("bio" in updates && typeof updates.bio !== "string") ||
      (("skillsOffered" in updates) && (!Array.isArray(updates.skillsOffered) ||
        !updates.skillsOffered.every((skill) => typeof skill === "string"))) ||
      (("skillsWanted" in updates) && (!Array.isArray(updates.skillsWanted) ||
        !updates.skillsWanted.every((skill) => typeof skill === "string")))) {
    return res.status(400).json({ error: "Profile fields have invalid types." });
  }
  if ("name" in updates && !updates.name.trim()) {
    return res.status(400).json({ error: "Name cannot be empty." });
  }

  try {
    if (!useFirestore) {
      const existing = memoryUsers.get(req.params.id) || {
        uid: req.params.id,
        email: req.authUser.email || "",
        name: req.authUser.name || "Student",
        college: "",
        bio: "",
        skillsOffered: [],
        skillsWanted: [],
        createdAt: new Date().toISOString()
      };
      const updated = { ...existing, ...updates, uid: req.params.id };
      memoryUsers.set(req.params.id, updated);
      return res.json(updated);
    }

    const userRef = db.collection("users").doc(req.params.id);
    const existing = await userRef.get();
    if (!existing.exists) {
      return res.status(404).json({ error: "User profile not found." });
    }
    await userRef.update(updates);
    return res.json({ ...existing.data(), ...updates, uid: req.params.id });
  } catch (error) {
    console.error("Failed to update user profile:", error);
    return res.status(500).json({ error: "Failed to update user profile." });
  }
});

app.post("/api/requests", async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const {
    senderId,
    senderName,
    receiverId,
    receiverName,
    skillOffered,
    skillRequested
  } = body;

  if (!senderId || !senderName || !receiverId || !receiverName || !skillOffered || !skillRequested) {
    return res.status(400).json({ error: "All sender, receiver, and skill fields are required." });
  }
  if (senderId !== req.authUser.uid) {
    return res.status(403).json({ error: "The sender must be the authenticated user." });
  }
  if ([senderId, senderName, receiverId, receiverName, skillOffered, skillRequested]
    .some((value) => typeof value !== "string" || !value.trim())) {
    return res.status(400).json({ error: "Request fields must be strings." });
  }
  if (senderId === receiverId) {
    return res.status(400).json({ error: "You cannot send a request to yourself." });
  }

  try {
    if (!useFirestore) {
      const id = crypto.randomUUID();
      const created = {
        id,
        senderId,
        senderName,
        receiverId,
        receiverName,
        skillOffered,
        skillRequested,
        status: "pending",
        timestamp: new Date().toISOString()
      };
      memoryRequests.set(id, created);
      return res.status(201).json(created);
    }

    const request = {
      senderId,
      senderName,
      receiverId,
      receiverName,
      skillOffered,
      skillRequested,
      status: "pending",
      timestamp: FieldValue.serverTimestamp()
    };
    const requestRef = await db.collection("requests").add(request);
    return res.status(201).json({
      id: requestRef.id,
      ...request,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error("Failed to create request:", error);
    return res.status(500).json({ error: "Failed to create request." });
  }
});

app.get("/api/requests", async (req, res) => {
  try {
    if (!useFirestore) {
      const result = [...memoryRequests.values()].filter(
        (request) => request.senderId === req.authUser.uid || request.receiverId === req.authUser.uid
      );
      return res.json(result);
    }

    const requests = db.collection("requests");
    const [sent, received] = await Promise.all([
      requests.where("senderId", "==", req.authUser.uid).get(),
      requests.where("receiverId", "==", req.authUser.uid).get()
    ]);
    const uniqueRequests = new Map();
    for (const snapshot of [...sent.docs, ...received.docs]) {
      uniqueRequests.set(snapshot.id, serializeRequest(snapshot));
    }
    return res.json([...uniqueRequests.values()]);
  } catch (error) {
    console.error("Failed to fetch requests:", error);
    return res.status(500).json({ error: "Failed to fetch requests." });
  }
});

app.put("/api/requests/:id", async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const { status } = body;
  if (!["accepted", "rejected"].includes(status)) {
    return res.status(400).json({ error: "Status must be 'accepted' or 'rejected'." });
  }

  try {
    if (!useFirestore) {
      const existing = memoryRequests.get(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: "Request not found." });
      }
      if (existing.receiverId !== req.authUser.uid) {
        return res.status(403).json({ error: "Only the request recipient may respond." });
      }
      const updated = { ...existing, status };
      memoryRequests.set(req.params.id, updated);
      return res.json(updated);
    }

    const requestRef = db.collection("requests").doc(req.params.id);
    const snapshot = await requestRef.get();
    if (!snapshot.exists) {
      return res.status(404).json({ error: "Request not found." });
    }
    if (snapshot.data().receiverId !== req.authUser.uid) {
      return res.status(403).json({ error: "Only the request recipient may respond." });
    }
    await requestRef.update({ status });
    return res.json({ ...serializeRequest(snapshot), status });
  } catch (error) {
    console.error("Failed to update request:", error);
    return res.status(500).json({ error: "Failed to update request." });
  }
});

app.delete("/api/requests/:id", async (req, res) => {
  try {
    if (!useFirestore) {
      const existing = memoryRequests.get(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: "Request not found." });
      }
      if (existing.senderId !== req.authUser.uid && existing.receiverId !== req.authUser.uid) {
        return res.status(403).json({ error: "You are not a participant in this request." });
      }
      memoryRequests.delete(req.params.id);
      return res.json({ id: req.params.id, deleted: true });
    }

    const requestRef = db.collection("requests").doc(req.params.id);
    const snapshot = await requestRef.get();
    if (!snapshot.exists) {
      return res.status(404).json({ error: "Request not found." });
    }
    const request = snapshot.data();
    if (request.senderId !== req.authUser.uid && request.receiverId !== req.authUser.uid) {
      return res.status(403).json({ error: "You are not a participant in this request." });
    }
    await requestRef.delete();
    return res.json({ id: req.params.id, deleted: true });
  } catch (error) {
    console.error("Failed to delete request:", error);
    return res.status(500).json({ error: "Failed to delete request." });
  }
});

app.use("/api", (req, res) => res.status(404).json({ error: "Route not found." }));

// Serve static frontend assets without exposing backend/config files
app.use("/css", express.static(path.join(rootDir, "css")));
app.use("/js", express.static(path.join(rootDir, "js")));

const htmlPages = new Set([
  "index.html",
  "explore.html",
  "dashboard.html",
  "login.html",
  "signup.html",
  "profile.html",
  "requests.html"
]);

app.get("/", (req, res) => {
  return res.sendFile(path.join(rootDir, "index.html"));
});

app.get("/:page", (req, res, next) => {
  if (htmlPages.has(req.params.page)) {
    return res.sendFile(path.join(rootDir, req.params.page));
  }
  return next();
});

app.use((req, res) => res.status(404).json({ error: "Route not found." }));

app.use((error, req, res, next) => {
  console.error("Unhandled API error:", error);
  if (res.headersSent) return next(error);
  return res.status(error.status || 500).json({ error: "Internal server error." });
});

app.listen(port, host, () => {
  console.log(`SkillVanta listening on http://${host}:${port}`);
});
