const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const cors = require("cors");
const { cert, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");

const rootDir = path.join(__dirname, "..");
const serviceAccountPath = path.join(__dirname, "serviceAccountKey.json");

// Stop clearly if the private Firebase Admin key is missing.
if (!fs.existsSync(serviceAccountPath)) {
  throw new Error(
    "Missing backend/serviceAccountKey.json. " +
    "Add a local Firebase Admin service-account key. Never commit it."
  );
}

const serviceAccount = require(serviceAccountPath);
initializeApp({
  credential: cert(serviceAccount)
});

const db = getFirestore();
const app = express();
const port = Number(process.env.PORT) || 5000;

app.use(cors());
app.use(express.json({ limit: "100kb" }));

// Verify the Firebase ID token sent by the browser.
async function authenticate(req, res, next) {
  const authorization = req.get("authorization") || "";
  const tokenParts = authorization.match(/^Bearer\s+(.+)$/i);

  if (!tokenParts) {
    res.status(401).json({
      error: "A Firebase ID token is required."
    });
    return;
  }

  try {
    req.authUser = await getAuth().verifyIdToken(tokenParts[1]);
    next();
  } catch (error) {
    console.error("Firebase token verification failed:", error);
    res.status(401).json({
      error: "The Firebase ID token is invalid or expired."
    });
  }
}

app.use("/api", authenticate);

// Convert a Firestore request document into a browser-friendly JSON object.
function serializeRequest(snapshot) {
  const request = snapshot.data();
  let timestamp = null;

  if (request.timestamp && typeof request.timestamp.toDate === "function") {
    timestamp = request.timestamp.toDate().toISOString();
  } else if (request.timestamp) {
    timestamp = request.timestamp;
  }

  return {
    ...request,
    id: snapshot.id,
    timestamp: timestamp
  };
}

// Retrieve all student profiles from Firestore.
app.get("/api/users", async function getUsers(req, res) {
  try {
    const snapshot = await db.collection("users").get();
    const users = [];

    for (const userDocument of snapshot.docs) {
      users.push({
        ...userDocument.data(),
        uid: userDocument.id
      });
    }

    res.json(users);
  } catch (error) {
    console.error("Failed to fetch users:", error);
    res.status(500).json({
      error: "Failed to fetch users."
    });
  }
});

// Return the allowed profile fields that were included in the request.
function getProfileUpdates(body) {
  const allowedFields = [
    "name",
    "college",
    "bio",
    "skillsOffered",
    "skillsWanted"
  ];

  const updates = {};

  if (!body || typeof body !== "object") {
    return updates;
  }

  for (const field of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      updates[field] = body[field];
    }
  }

  return updates;
}

// Check profile field types before writing to Firestore.
function profileUpdatesAreValid(updates) {
  if ("name" in updates && typeof updates.name !== "string") {
    return false;
  }

  if ("college" in updates && typeof updates.college !== "string") {
    return false;
  }

  if ("bio" in updates && typeof updates.bio !== "string") {
    return false;
  }

  if ("skillsOffered" in updates) {
    if (!Array.isArray(updates.skillsOffered)) {
      return false;
    }

    for (const skill of updates.skillsOffered) {
      if (typeof skill !== "string") {
        return false;
      }
    }
  }

  if ("skillsWanted" in updates) {
    if (!Array.isArray(updates.skillsWanted)) {
      return false;
    }

    for (const skill of updates.skillsWanted) {
      if (typeof skill !== "string") {
        return false;
      }
    }
  }

  if ("name" in updates && !updates.name.trim()) {
    return false;
  }

  return true;
}

// Update only the profile of the logged-in student.
app.put("/api/users/:id", async function updateUser(req, res) {
  if (req.params.id !== req.authUser.uid) {
    res.status(403).json({
      error: "You may only update your own profile."
    });
    return;
  }

  const updates = getProfileUpdates(req.body);

  if (Object.keys(updates).length === 0) {
    res.status(400).json({
      error: "Provide at least one profile field to update."
    });
    return;
  }

  if (!profileUpdatesAreValid(updates)) {
    res.status(400).json({
      error: "Profile fields have invalid types."
    });
    return;
  }

  try {
    const userReference = db.collection("users").doc(req.params.id);
    const existingUser = await userReference.get();

    if (!existingUser.exists) {
      res.status(404).json({
        error: "User profile not found."
      });
      return;
    }

    await userReference.update(updates);

    res.json({
      ...existingUser.data(),
      ...updates,
      uid: req.params.id
    });
  } catch (error) {
    console.error("Failed to update user profile:", error);
    res.status(500).json({
      error: "Failed to update user profile."
    });
  }
});

// Check every required text field in a skill request.
function requestFieldsAreValid(body) {
  const fieldNames = [
    "senderId",
    "senderName",
    "receiverId",
    "receiverName",
    "skillOffered",
    "skillRequested"
  ];

  for (const fieldName of fieldNames) {
    if (!body[fieldName]) {
      return false;
    }

    if (typeof body[fieldName] !== "string") {
      return false;
    }

    if (!body[fieldName].trim()) {
      return false;
    }
  }

  return true;
}

// Create a pending skill-exchange request in Firestore.
app.post("/api/requests", async function createRequest(req, res) {
  const body = req.body || {};

  if (!requestFieldsAreValid(body)) {
    res.status(400).json({
      error: "All sender, receiver, and skill fields are required."
    });
    return;
  }

  if (body.senderId !== req.authUser.uid) {
    res.status(403).json({
      error: "The sender must be the authenticated user."
    });
    return;
  }

  if (body.senderId === body.receiverId) {
    res.status(400).json({
      error: "You cannot send a request to yourself."
    });
    return;
  }

  try {
    const request = {
      senderId: body.senderId,
      senderName: body.senderName,
      receiverId: body.receiverId,
      receiverName: body.receiverName,
      skillOffered: body.skillOffered,
      skillRequested: body.skillRequested,
      status: "pending",
      timestamp: FieldValue.serverTimestamp()
    };

    const requestReference =
      await db.collection("requests").add(request);

    res.status(201).json({
      id: requestReference.id,
      senderId: request.senderId,
      senderName: request.senderName,
      receiverId: request.receiverId,
      receiverName: request.receiverName,
      skillOffered: request.skillOffered,
      skillRequested: request.skillRequested,
      status: request.status,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error("Failed to create request:", error);
    res.status(500).json({
      error: "Failed to create request."
    });
  }
});

// Retrieve sent and received requests for the logged-in student.
app.get("/api/requests", async function getRequests(req, res) {
  try {
    const requestCollection = db.collection("requests");
    const sentQuery = requestCollection
      .where("senderId", "==", req.authUser.uid)
      .get();
    const receivedQuery = requestCollection
      .where("receiverId", "==", req.authUser.uid)
      .get();

    const queryResults = await Promise.all([sentQuery, receivedQuery]);
    const sentRequests = queryResults[0];
    const receivedRequests = queryResults[1];
    const requestMap = new Map();

    for (const snapshot of sentRequests.docs) {
      requestMap.set(snapshot.id, serializeRequest(snapshot));
    }

    for (const snapshot of receivedRequests.docs) {
      requestMap.set(snapshot.id, serializeRequest(snapshot));
    }

    res.json(Array.from(requestMap.values()));
  } catch (error) {
    console.error("Failed to fetch requests:", error);
    res.status(500).json({
      error: "Failed to fetch requests."
    });
  }
});

// Accept or reject a request only if the logged-in student is the receiver.
app.put("/api/requests/:id", async function updateRequest(req, res) {
  const status = req.body && req.body.status;

  if (status !== "accepted" && status !== "rejected") {
    res.status(400).json({
      error: "Status must be 'accepted' or 'rejected'."
    });
    return;
  }

  try {
    const requestReference =
      db.collection("requests").doc(req.params.id);
    const snapshot = await requestReference.get();

    if (!snapshot.exists) {
      res.status(404).json({
        error: "Request not found."
      });
      return;
    }

    const request = snapshot.data();

    if (request.receiverId !== req.authUser.uid) {
      res.status(403).json({
        error: "Only the request recipient may respond."
      });
      return;
    }

    await requestReference.update({ status: status });

    res.json({
      ...serializeRequest(snapshot),
      status: status
    });
  } catch (error) {
    console.error("Failed to update request:", error);
    res.status(500).json({
      error: "Failed to update request."
    });
  }
});

// Delete a request if the logged-in student is a sender or receiver.
app.delete("/api/requests/:id", async function deleteRequest(req, res) {
  try {
    const requestReference =
      db.collection("requests").doc(req.params.id);
    const snapshot = await requestReference.get();

    if (!snapshot.exists) {
      res.status(404).json({
        error: "Request not found."
      });
      return;
    }

    const request = snapshot.data();
    const isSender = request.senderId === req.authUser.uid;
    const isReceiver = request.receiverId === req.authUser.uid;

    if (!isSender && !isReceiver) {
      res.status(403).json({
        error: "You are not a participant in this request."
      });
      return;
    }

    await requestReference.delete();

    res.json({
      id: req.params.id,
      deleted: true
    });
  } catch (error) {
    console.error("Failed to delete request:", error);
    res.status(500).json({
      error: "Failed to delete request."
    });
  }
});

app.use("/api", function apiNotFound(req, res) {
  res.status(404).json({
    error: "Route not found."
  });
});

// Serve the static frontend files used by the pages.
app.get("/style.css", function serveStyles(req, res) {
  res.sendFile(path.join(rootDir, "style.css"));
});

app.get("/app.js", function serveApp(req, res) {
  res.sendFile(path.join(rootDir, "app.js"));
});

app.get("/firebase-config.js", function serveFirebaseConfig(req, res) {
  res.sendFile(path.join(rootDir, "firebase-config.js"));
});

app.get("/", function serveHome(req, res) {
  res.sendFile(path.join(rootDir, "index.html"));
});

const htmlPages = [
  "index.html",
  "explore.html",
  "dashboard.html",
  "login.html",
  "signup.html",
  "profile.html",
  "requests.html"
];

app.get("/:page", function servePage(req, res, next) {
  if (htmlPages.includes(req.params.page)) {
    res.sendFile(path.join(rootDir, req.params.page));
  } else {
    next();
  }
});

app.use(function pageNotFound(req, res) {
  res.status(404).json({
    error: "Route not found."
  });
});

app.use(function handleUnexpectedError(error, req, res, next) {
  console.error("Unhandled API error:", error);

  if (res.headersSent) {
    next(error);
    return;
  }

  res.status(error.status || 500).json({
    error: "Internal server error."
  });
});

app.listen(port, function serverStarted() {
  console.log(`SkillVanta listening on http://localhost:${port}`);
});
