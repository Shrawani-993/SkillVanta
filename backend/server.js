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
let port = 5000;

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

// Create a session request
app.post("/api/requests", simple(async function (req, res) {
  let data = req.body;
  if (!data.senderId || data.senderId !== req.user.uid) {
    return res.status(403).json({ error: "Invalid sender." });
  }
  if (!data.receiverId || data.senderId === data.receiverId) {
    return res.status(400).json({ error: "Choose a different student." });
  }
  if (!data.skillOffered || !data.skillRequested ||
      !data.preferredDate || !data.preferredTime || !data.mode) {
    return res.status(400).json({ error: "Please fill in all required fields." });
  }
  if (data.mode !== "Online" && data.mode !== "Offline") {
    return res.status(400).json({ error: "Mode must be Online or Offline." });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.preferredDate)) {
    return res.status(400).json({ error: "Preferred date is invalid." });
  }
  let dateObject = new Date(data.preferredDate + "T00:00:00");
  if (dateObject.getFullYear() !== Number(data.preferredDate.slice(0, 4)) ||
      dateObject.getMonth() + 1 !== Number(data.preferredDate.slice(5, 7)) ||
      dateObject.getDate() !== Number(data.preferredDate.slice(8, 10))) {
    return res.status(400).json({ error: "Preferred date is invalid." });
  }
  let today = new Date();
  today.setHours(0, 0, 0, 0);
  if (isNaN(dateObject.getTime()) || dateObject < today) {
    return res.status(400).json({ error: "Preferred date cannot be in the past." });
  }
  if (!/^\d{2}:\d{2}$/.test(data.preferredTime)) {
    return res.status(400).json({ error: "Preferred time is invalid." });
  }
  if (String(data.skillOffered).length > 30 || String(data.skillRequested).length > 30) {
    return res.status(400).json({ error: "Each skill must be 30 characters or fewer." });
  }
  if (String(data.message || "").length > 500) {
    return res.status(400).json({ error: "Message must be 500 characters or fewer." });
  }

  let senderDoc = await db.collection("users").doc(data.senderId).get();
  let receiverDoc = await db.collection("users").doc(data.receiverId).get();
  if (!senderDoc.exists) return res.status(404).json({ error: "Sender profile not found." });
  if (!receiverDoc.exists) return res.status(404).json({ error: "Receiver not found." });

  let sentPending = await db.collection("requests")
    .where("senderId", "==", data.senderId).get();
  let duplicate = sentPending.docs.some(function (doc) {
    let old = doc.data();
    return old.status === "pending" && old.receiverId === data.receiverId;
  });
  if (!duplicate) {
    let receivedPending = await db.collection("requests")
      .where("receiverId", "==", data.senderId).get();
    duplicate = receivedPending.docs.some(function (doc) {
      let old = doc.data();
      return old.status === "pending" && old.senderId === data.receiverId;
    });
  }
  if (duplicate) {
    return res.status(409).json({ error: "You already sent a request." });
  }

  let request = {
    senderId: data.senderId,
    senderName: senderDoc.data().name || "Student",
    receiverId: data.receiverId,
    receiverName: receiverDoc.data().name || "Student",
    skillOffered: String(data.skillOffered).trim(),
    skillRequested: String(data.skillRequested).trim(),
    preferredDate: data.preferredDate,
    preferredTime: data.preferredTime,
    mode: data.mode,
    message: String(data.message || "").trim(),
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

// Accept or reject a request
app.put("/api/requests/:id", simple(async function (req, res) {
  let status = req.body.status;
  if (status !== "accepted" && status !== "rejected") {
    return res.status(400).json({ error: "Status is invalid." });
  }

  let ref = db.collection("requests").doc(req.params.id);
  let doc = await ref.get();
  if (!doc.exists) return res.status(404).json({ error: "Request not found." });
  let data = doc.data();
  if (data.receiverId !== req.user.uid) {
    return res.status(403).json({ error: "Only the receiver can answer." });
  }
  if (data.status !== "pending") {
    return res.status(400).json({ error: "This request has already been answered." });
  }

  await ref.update({ status: status });
  res.json({ id: doc.id, ...data, status: status });
}));

// Cancel a pending request
app.delete("/api/requests/:id", simple(async function (req, res) {
  let ref = db.collection("requests").doc(req.params.id);
  let doc = await ref.get();
  if (!doc.exists) return res.status(404).json({ error: "Request not found." });

  let data = doc.data();
  if (data.senderId !== req.user.uid) {
    return res.status(403).json({ error: "Only the sender can cancel this request." });
  }
  if (data.status !== "pending") {
    return res.status(400).json({ error: "Only pending requests can be cancelled." });
  }

  await ref.delete();
  res.json({ id: req.params.id, deleted: true });
}));

// Read profiles, but do not return private fields
app.get("/api/users", simple(async function (req, res) {
  let result = await db.collection("users").get();
  let users = result.docs.map(function (doc) {
    let data = doc.data();
    return {
      uid: doc.id,
      name: data.name || "",
      college: data.college || "",
      bio: data.bio || "",
      skillsOffered: Array.isArray(data.skillsOffered) ? data.skillsOffered : [],
      skillsWanted: Array.isArray(data.skillsWanted) ? data.skillsWanted : []
    };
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
    name: String(req.body.name || "").trim(),
    college: String(req.body.college || "").trim(),
    bio: String(req.body.bio || "").trim(),
    skillsOffered: Array.isArray(req.body.skillsOffered) ? req.body.skillsOffered : [],
    skillsWanted: Array.isArray(req.body.skillsWanted) ? req.body.skillsWanted : [],
    email: req.body.email || req.user.email || ""
  }, { merge: true });

  let doc = await ref.get();
  res.status(201).json({ uid: req.params.id, ...doc.data() });
}));

// Update only the allowed profile fields
app.put("/api/users/:id", simple(async function (req, res) {
  if (req.params.id !== req.user.uid) {
    return res.status(403).json({ error: "You cannot edit this profile." });
  }
  let allowed = ["name", "college", "bio", "skillsOffered", "skillsWanted"];
  for (let key of Object.keys(req.body)) {
    if (!allowed.includes(key)) {
      return res.status(400).json({ error: "One of those profile fields is not allowed." });
    }
  }
  let updates = {};
  if ("name" in req.body) {
    if (typeof req.body.name !== "string" || req.body.name.length > 60) {
      return res.status(400).json({ error: "Name must be text and 60 characters or fewer." });
    }
    updates.name = req.body.name.trim();
  }
  if ("college" in req.body) {
    if (typeof req.body.college !== "string" || req.body.college.length > 100) {
      return res.status(400).json({ error: "College must be text and 100 characters or fewer." });
    }
    updates.college = req.body.college.trim();
  }
  if ("bio" in req.body) {
    if (typeof req.body.bio !== "string" || req.body.bio.length > 300) {
      return res.status(400).json({ error: "Bio must be text and 300 characters or fewer." });
    }
    updates.bio = req.body.bio.trim();
  }
  for (let key of ["skillsOffered", "skillsWanted"]) {
    if (key in req.body) {
      if (!Array.isArray(req.body[key]) || req.body[key].length > 12) {
        return res.status(400).json({ error: "You can have up to 12 skills in each list." });
      }
      for (let item of req.body[key]) {
        if (typeof item !== "string" || item.length > 30) {
          return res.status(400).json({ error: "Each skill must be 30 characters or fewer." });
        }
      }
      updates[key] = req.body[key].map(function (item) { return item.trim(); }).filter(Boolean);
    }
  }

  let ref = db.collection("users").doc(req.params.id);
  let doc = await ref.get();
  if (!doc.exists) return res.status(404).json({ error: "Profile not found." });
  await ref.update(updates);
  res.json({ uid: req.params.id, ...doc.data(), ...updates });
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

app.use("/api", function (req, res) {
  res.status(404).json({ error: "API route not found." });
});

let pages = ["index.html", "login.html", "signup.html", "dashboard.html", "explore.html", "profile.html", "requests.html"];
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
