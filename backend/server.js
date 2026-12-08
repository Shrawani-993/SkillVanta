// Simple Express and Firebase server
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const cors = require("cors");
const { cert, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

let keyFile = path.join(__dirname, "serviceAccountKey.json");
let db = null;
let adminReady = false;

if (fs.existsSync(keyFile)) {
  initializeApp({ credential: cert(require(keyFile)) });
  db = getFirestore();
  adminReady = true;
}
let app = express();
let port = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use(function (req, res, next) {
  res.set("Cache-Control", "no-store");
  next();
});

app.get("/api/status", function (req, res) {
  res.json({
    ready: adminReady,
    message: adminReady
      ? "Firebase is ready."
      : "Firebase Admin is not set up. Add backend/serviceAccountKey.json."
  });
});

// Check login token
async function checkLogin(req, res, next) {
  if (!adminReady) {
    return res.status(503).json({
      error: "Firebase Admin is not set up. Add backend/serviceAccountKey.json."
    });
  }
  let header = req.headers.authorization || "";
  let token = header.replace("Bearer ", "");
  if (!token) return res.status(401).json({ error: "Please log in." });

  try {
    req.user = await getAuth().verifyIdToken(token);
    next();
  } catch (error) {
    res.status(401).json({ error: "Login is invalid or expired." });
  }
}

// Run database code and catch errors
function simple(handler) {
  return async function (req, res) {
    try {
      await handler(req, res);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: "Server error." });
    }
  };
}

app.use("/api", checkLogin);

// Create request
app.post("/api/requests", simple(async function (req, res) {
  let data = req.body;
  if (data.senderId !== req.user.uid) {
    return res.status(403).json({ error: "Invalid sender." });
  }
  if (!data.senderId || !data.receiverId || data.senderId === data.receiverId) {
    return res.status(400).json({ error: "Invalid request." });
  }

  let request = {
    senderId: data.senderId,
    senderName: data.senderName,
    receiverId: data.receiverId,
    receiverName: data.receiverName,
    skillOffered: data.skillOffered,
    skillRequested: data.skillRequested,
    status: "pending",
    timestamp: FieldValue.serverTimestamp()
  };
  let saved = await db.collection("requests").add(request);
  res.status(201).json({ id: saved.id, ...request });
}));

// Read requests
app.get("/api/requests", simple(async function (req, res) {
  let sent = await db.collection("requests")
    .where("senderId", "==", req.user.uid).get();
  let received = await db.collection("requests")
    .where("receiverId", "==", req.user.uid).get();

  let all = {};
  sent.docs.concat(received.docs).forEach(function (doc) {
    all[doc.id] = { id: doc.id, ...doc.data() };
  });
  res.json(Object.values(all));
}));

// Update request status
app.put("/api/requests/:id", simple(async function (req, res) {
  let status = req.body.status;
  if (status !== "accepted" && status !== "rejected") {
    return res.status(400).json({ error: "Status is invalid." });
  }

  let ref = db.collection("requests").doc(req.params.id);
  let doc = await ref.get();
  if (!doc.exists) return res.status(404).json({ error: "Request not found." });
  if (doc.data().receiverId !== req.user.uid) {
    return res.status(403).json({ error: "Only the receiver can answer." });
  }

  await ref.update({ status: status });
  res.json({ id: doc.id, ...doc.data(), status: status });
}));

// Delete request
app.delete("/api/requests/:id", simple(async function (req, res) {
  let ref = db.collection("requests").doc(req.params.id);
  let doc = await ref.get();
  if (!doc.exists) return res.status(404).json({ error: "Request not found." });

  let data = doc.data();
  if (data.senderId !== req.user.uid && data.receiverId !== req.user.uid) {
    return res.status(403).json({ error: "You cannot delete this request." });
  }

  await ref.delete();
  res.json({ id: req.params.id, deleted: true });
}));

// Read all profiles
app.get("/api/users", simple(async function (req, res) {
  let result = await db.collection("users").get();
  let users = result.docs.map(function (doc) {
    return { uid: doc.id, ...doc.data() };
  });
  res.json(users);
}));

// Create or restore one profile
app.post("/api/users/:id", simple(async function (req, res) {
  if (req.params.id !== req.user.uid) {
    return res.status(403).json({ error: "You cannot create this profile." });
  }

  let ref = db.collection("users").doc(req.params.id);
  await ref.set({
    ...req.body,
    email: req.body.email || req.user.email || ""
  }, { merge: true });

  let doc = await ref.get();
  res.status(201).json({ uid: req.params.id, ...doc.data() });
}));

// Update one profile
app.put("/api/users/:id", simple(async function (req, res) {
  if (req.params.id !== req.user.uid) {
    return res.status(403).json({ error: "You cannot edit this profile." });
  }

  let ref = db.collection("users").doc(req.params.id);
  let doc = await ref.get();
  if (!doc.exists) return res.status(404).json({ error: "Profile not found." });

  await ref.update(req.body);
  res.json({ uid: req.params.id, ...doc.data(), ...req.body });
}));

// Delete account profile and requests
app.delete("/api/users/:id", simple(async function (req, res) {
  if (req.params.id !== req.user.uid) {
    return res.status(403).json({ error: "You cannot delete this account." });
  }

  let requests = db.collection("requests");
  let sent = await requests.where("senderId", "==", req.params.id).get();
  let received = await requests.where("receiverId", "==", req.params.id).get();

  let batch = db.batch();
  sent.docs.concat(received.docs).forEach(function (doc) {
    batch.delete(doc.ref);
  });
  batch.delete(db.collection("users").doc(req.params.id));
  await batch.commit();
  await getAuth().deleteUser(req.params.id);

  res.json({ deleted: true });
}));

// 404 for missing API
app.use("/api", function (req, res) {
  res.status(404).json({ error: "API route not found." });
});

// Open simple web pages
let pages = [
  "index.html",
  "login.html",
  "signup.html",
  "dashboard.html",
  "explore.html",
  "profile.html",
  "requests.html"
];

for (let file of pages) {
  app.get("/" + file, function (req, res) {
    res.sendFile(path.join(__dirname, "..", file));
  });
}

app.get("/", function (req, res) {
  res.sendFile(path.join(__dirname, "..", "index.html"));
});

let files = ["style.css", "app.js", "firebase-config.js"];
for (let file of files) {
  app.get("/" + file, function (req, res) {
    res.sendFile(path.join(__dirname, "..", file));
  });
}

app.use(function (req, res) {
  res.status(404).send("Page not found.");
});

app.listen(port, function () {
  console.log("SkillVanta is running on http://localhost:" + port);
});
