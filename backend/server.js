const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const cors = require("cors");
const { cert, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");

const serviceAccountPath = path.join(__dirname, "serviceAccountKey.json");
if (!fs.existsSync(serviceAccountPath)) {
  throw new Error(
    "Missing backend/serviceAccountKey.json. Add your Firebase Admin service-account key locally; never commit it."
  );
}

const serviceAccount = require(serviceAccountPath);
initializeApp({ credential: cert(serviceAccount) });

const db = getFirestore();
const app = express();
const port = Number(process.env.PORT) || 5000;

app.use(cors());
app.use(express.json({ limit: "100kb" }));

const authenticate = async (req, res, next) => {
  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: "A Firebase ID token is required." });
  }

  try {
    req.authUser = await getAuth().verifyIdToken(match[1]);
    return next();
  } catch (error) {
    console.error("Firebase token verification failed:", error);
    return res.status(401).json({ error: "The Firebase ID token is invalid or expired." });
  }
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

  const allowedFields = ["name", "bio", "skillsOffered", "skillsWanted"];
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

app.use((req, res) => res.status(404).json({ error: "Route not found." }));

app.use((error, req, res, next) => {
  console.error("Unhandled API error:", error);
  if (res.headersSent) return next(error);
  return res.status(error.status || 500).json({ error: "Internal server error." });
});

app.listen(port, () => {
  console.log(`SkillVanta API listening on http://localhost:${port}`);
});
