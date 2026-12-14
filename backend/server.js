// SkillVanta Express + Firebase backend
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const cors = require("cors");
const { cert, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

// Load .env if present
const envFile = path.join(__dirname, "..", ".env");
if (fs.existsSync(envFile) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envFile);
}

// Initialize Firebase Admin when serviceAccountKey.json exists
const keyPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH
  ? path.resolve(__dirname, "..", process.env.FIREBASE_SERVICE_ACCOUNT_PATH)
  : path.join(__dirname, "serviceAccountKey.json");

let db = null;
let adminReady = false;
if (fs.existsSync(keyPath)) {
  try {
    initializeApp({ credential: cert(require(keyPath)) });
    db = getFirestore();
    adminReady = true;
  } catch (err) {
    console.error("Firebase Admin setup failed:", err.message);
  }
}

const app = express();
const port = Number(process.env.PORT) || 5000;

app.use(cors());
app.use(express.json());
app.use((err, req, res, next) => {
  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON request body." });
  }
  next(err);
});
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// Public status route
app.get("/api/status", (req, res) => {
  res.json({
    ready: adminReady,
    message: adminReady
      ? "Firebase is ready."
      : "Firebase Admin is not set up. Add backend/serviceAccountKey.json."
  });
});

// Fallback cloud file upload & download (used when Firebase Storage bucket is not enabled)
const uploadDir = path.join(__dirname, "uploads");
const safePart = (value) => path.basename(String(value || "")).replace(/[^a-zA-Z0-9._-]/g, "_");

app.post("/api/files", express.raw({ limit: "5mb", type: "*/*" }), async (req, res) => {
  try {
    let uid = safePart(req.headers["x-user-id"]);
    if (adminReady) {
      const header = req.headers.authorization || "";
      const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
      if (!token) return res.status(401).json({ error: "Please log in." });
      const decoded = await getAuth().verifyIdToken(token);
      uid = safePart(decoded.uid);
    }
    const rawName = decodeURIComponent(String(req.headers["x-file-name"] || "file"));
    const fileName = safePart(rawName) || "file";
    if (!uid || uid.length < 4 || !Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: "Invalid file upload." });
    }
    const userDir = path.join(uploadDir, uid);
    fs.mkdirSync(userDir, { recursive: true });
    fs.writeFileSync(path.join(userDir, fileName), req.body);
    res.status(201).json({
      url: "/api/files/" + encodeURIComponent(uid) + "/" + encodeURIComponent(fileName)
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not save file." });
  }
});

app.get("/api/files/:uid/:name", (req, res) => {
  const uid = safePart(req.params.uid);
  const name = safePart(req.params.name);
  const filePath = path.join(uploadDir, uid, name);
  if (!fs.existsSync(filePath)) return res.status(404).send("File not found.");
  res.download(filePath, name);
});

app.use((err, req, res, next) => {
  if (err && err.type === "entity.too.large") {
    return res.status(413).json({ error: "Choose a file smaller than 5 MB." });
  }
  next(err);
});

// Verify Firebase ID token on all protected /api routes
async function checkLogin(req, res, next) {
  if (!adminReady) {
    return res.status(503).json({
      error: "Firebase Admin is not set up. Add backend/serviceAccountKey.json."
    });
  }
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return res.status(401).json({ error: "Please log in." });

  try {
    req.user = await getAuth().verifyIdToken(token);
    next();
  } catch {
    res.status(401).json({ error: "Login is invalid or expired." });
  }
}

// Catch async route errors in one place
const simple = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error." });
  }
};

// Validate user profile fields for create/update
function parseProfile(body, allowEmail = false) {
  const allowed = ["name", "college", "bio", "skillsOffered", "skillsWanted"];
  if (allowEmail) allowed.push("email");

  for (const key of Object.keys(body || {})) {
    if (!allowed.includes(key)) {
      return { error: "One of those profile fields is not allowed." };
    }
  }

  const updates = {};
  const textLimits = { name: 60, college: 100, bio: 300 };
  for (const [field, max] of Object.entries(textLimits)) {
    if (field in body) {
      if (typeof body[field] !== "string" || body[field].trim().length > max) {
        return { error: `${field} must be text of ${max} characters or fewer.` };
      }
      updates[field] = body[field].trim();
      if (field === "name" && !updates.name) {
        return { error: "Name is required." };
      }
    }
  }

  for (const field of ["skillsOffered", "skillsWanted"]) {
    if (field in body) {
      if (!Array.isArray(body[field]) || body[field].length > 12) {
        return { error: "You can have up to 12 skills in each list." };
      }
      for (const item of body[field]) {
        if (typeof item !== "string" || item.trim().length > 30) {
          return { error: "Each skill must be 30 characters or fewer." };
        }
      }
      updates[field] = body[field].map((s) => s.trim()).filter(Boolean);
    }
  }
  return { updates };
}

function isFutureOrToday(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const d = new Date(dateStr + "T00:00:00");
  const valid = d.getFullYear() === Number(dateStr.slice(0, 4)) &&
    d.getMonth() + 1 === Number(dateStr.slice(5, 7)) &&
    d.getDate() === Number(dateStr.slice(8, 10));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return valid && !isNaN(d.getTime()) && d >= today;
}

app.use("/api", checkLogin);

// CREATE: Send a session request
app.post("/api/requests", simple(async (req, res) => {
  const data = req.body || {};
  const skillOffered = typeof data.skillOffered === "string" ? data.skillOffered.trim() : "";
  const skillRequested = typeof data.skillRequested === "string" ? data.skillRequested.trim() : "";
  const message = typeof data.message === "string" ? data.message.trim() : "";

  if (!data.senderId || data.senderId !== req.user.uid) {
    return res.status(403).json({ error: "Invalid sender." });
  }
  if (!data.receiverId || data.senderId === data.receiverId) {
    return res.status(400).json({ error: "Choose a different student." });
  }
  if (!skillOffered || !skillRequested || !data.preferredDate || !data.preferredTime || !data.mode) {
    return res.status(400).json({ error: "Please fill in all required fields." });
  }
  if (data.mode !== "Online" && data.mode !== "Offline") {
    return res.status(400).json({ error: "Mode must be Online or Offline." });
  }
  if (!isFutureOrToday(data.preferredDate)) {
    return res.status(400).json({ error: "Preferred date is invalid or in the past." });
  }
  if (!/^\d{2}:\d{2}$/.test(data.preferredTime)) {
    return res.status(400).json({ error: "Preferred time is invalid." });
  }
  if (skillOffered.length > 30 || skillRequested.length > 30) {
    return res.status(400).json({ error: "Each skill must be 30 characters or fewer." });
  }
  if (message.length > 500) {
    return res.status(400).json({ error: "Message must be 500 characters or fewer." });
  }

  const [senderDoc, receiverDoc, sentSnap, recvSnap] = await Promise.all([
    db.collection("users").doc(data.senderId).get(),
    db.collection("users").doc(data.receiverId).get(),
    db.collection("requests").where("senderId", "==", data.senderId).get(),
    db.collection("requests").where("receiverId", "==", data.senderId).get()
  ]);

  if (!senderDoc.exists) return res.status(404).json({ error: "Sender profile not found." });
  if (!receiverDoc.exists) return res.status(404).json({ error: "Receiver not found." });

  const duplicate = sentSnap.docs.some((d) => d.data().status === "pending" && d.data().receiverId === data.receiverId) ||
    recvSnap.docs.some((d) => d.data().status === "pending" && d.data().senderId === data.receiverId);
  if (duplicate) {
    return res.status(409).json({ error: "A pending request already exists with this student." });
  }

  const request = {
    senderId: data.senderId,
    senderName: senderDoc.data().name || "Student",
    receiverId: data.receiverId,
    receiverName: receiverDoc.data().name || "Student",
    skillOffered,
    skillRequested,
    preferredDate: data.preferredDate,
    preferredTime: data.preferredTime,
    mode: data.mode,
    message,
    status: "pending",
    timestamp: FieldValue.serverTimestamp()
  };

  const saved = await db.collection("requests").add(request);
  res.status(201).json({ id: saved.id, ...request, timestamp: new Date().toISOString() });
}));

// READ: Get sent and received requests for logged-in user
app.get("/api/requests", simple(async (req, res) => {
  const [sent, received] = await Promise.all([
    db.collection("requests").where("senderId", "==", req.user.uid).get(),
    db.collection("requests").where("receiverId", "==", req.user.uid).get()
  ]);
  const all = {};
  for (const doc of sent.docs.concat(received.docs)) {
    all[doc.id] = { id: doc.id, ...doc.data() };
  }
  res.json(Object.values(all));
}));

// UPDATE: Accept or reject a pending request (receiver only)
app.put("/api/requests/:id", simple(async (req, res) => {
  const status = req.body && req.body.status;
  if (status !== "accepted" && status !== "rejected") {
    return res.status(400).json({ error: "Status is invalid." });
  }

  const ref = db.collection("requests").doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return res.status(404).json({ error: "Request not found." });

  const data = doc.data();
  if (data.receiverId !== req.user.uid) return res.status(403).json({ error: "Only the receiver can answer." });
  if (data.status !== "pending") return res.status(400).json({ error: "This request has already been answered." });

  await ref.update({ status });
  res.json({ id: doc.id, ...data, status });
}));

// DELETE: Cancel a pending request (sender only)
app.delete("/api/requests/:id", simple(async (req, res) => {
  const ref = db.collection("requests").doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return res.status(404).json({ error: "Request not found." });

  const data = doc.data();
  if (data.senderId !== req.user.uid) return res.status(403).json({ error: "Only the sender can cancel this request." });
  if (data.status !== "pending") return res.status(400).json({ error: "Only pending requests can be cancelled." });

  await ref.delete();
  res.json({ id: req.params.id, deleted: true });
}));

// READ: Get public student profiles
app.get("/api/users", simple(async (req, res) => {
  const result = await db.collection("users").get();
  const users = result.docs.map((doc) => {
    const d = doc.data();
    return {
      uid: doc.id,
      name: d.name || "",
      college: d.college || "",
      bio: d.bio || "",
      skillsOffered: Array.isArray(d.skillsOffered) ? d.skillsOffered : [],
      skillsWanted: Array.isArray(d.skillsWanted) ? d.skillsWanted : []
    };
  });
  res.json(users);
}));

// CREATE: Create or restore user profile
app.post("/api/users/:id", simple(async (req, res) => {
  if (req.params.id !== req.user.uid) {
    return res.status(403).json({ error: "You cannot create this profile." });
  }
  const parsed = parseProfile(req.body || {}, true);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  if (!parsed.updates.name) return res.status(400).json({ error: "Name is required." });

  const ref = db.collection("users").doc(req.params.id);
  await ref.set({
    name: parsed.updates.name,
    college: parsed.updates.college || "",
    bio: parsed.updates.bio || "",
    skillsOffered: parsed.updates.skillsOffered || [],
    skillsWanted: parsed.updates.skillsWanted || [],
    email: req.user.email || String((req.body && req.body.email) || "").trim()
  }, { merge: true });

  const doc = await ref.get();
  res.status(201).json({ uid: req.params.id, ...doc.data() });
}));

// UPDATE: Edit own profile
app.put("/api/users/:id", simple(async (req, res) => {
  if (req.params.id !== req.user.uid) {
    return res.status(403).json({ error: "You cannot edit this profile." });
  }
  const parsed = parseProfile(req.body || {});
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  if (Object.keys(parsed.updates).length === 0) {
    return res.status(400).json({ error: "No valid profile fields provided." });
  }

  const ref = db.collection("users").doc(req.params.id);
  const doc = await ref.get();
  if (!doc.exists) return res.status(404).json({ error: "Profile not found." });

  await ref.update(parsed.updates);
  res.json({ uid: req.params.id, ...doc.data(), ...parsed.updates });
}));

// DELETE: Delete account, profile, and requests
app.delete("/api/users/:id", simple(async (req, res) => {
  if (req.params.id !== req.user.uid) {
    return res.status(403).json({ error: "You cannot delete this account." });
  }
  const [sent, received] = await Promise.all([
    db.collection("requests").where("senderId", "==", req.params.id).get(),
    db.collection("requests").where("receiverId", "==", req.params.id).get()
  ]);

  const refs = sent.docs.concat(received.docs).map((d) => d.ref);
  refs.push(db.collection("users").doc(req.params.id));

  for (let i = 0; i < refs.length; i += 450) {
    const batch = db.batch();
    refs.slice(i, i + 450).forEach((r) => batch.delete(r));
    await batch.commit();
  }
  await getAuth().deleteUser(req.params.id);
  res.json({ deleted: true });
}));

app.use("/api", (req, res) => res.status(404).json({ error: "API route not found." }));

// Serve only frontend pages and assets
const publicFiles = [
  "index.html", "login.html", "signup.html", "dashboard.html",
  "explore.html", "profile.html", "requests.html",
  "style.css", "app.js", "firebase-config.js"
];
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "..", "index.html")));
for (const file of publicFiles) {
  app.get("/" + file, (req, res) => res.sendFile(path.join(__dirname, "..", file)));
}
app.use((req, res) => res.status(404).send("Page not found."));

app.listen(port, () => console.log("SkillVanta is running on http://localhost:" + port));
