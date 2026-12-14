// SkillVanta frontend logic
import { auth, db, storage, serverTimestamp } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  sendPasswordResetEmail, signOut, onAuthStateChanged, deleteUser
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc, deleteDoc, query, where
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-storage.js";

let user = null;
let students = [];
let received = [];
let sent = [];
let signingUp = false;

const page = document.body.dataset.page;
const apiUrl = (location.port && location.port !== "5000")
  ? "http://" + (location.hostname || "localhost") + ":5000"
  : "";

const find = (id) => document.getElementById(id);

const escapeText = (text) => String(text || "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#39;");

function showMessage(text) {
  let box = find("page-message");
  if (!box) {
    box = document.createElement("p");
    box.id = "page-message";
    const status = find("firebase-status");
    if (status) status.after(box);
    else document.querySelector("main")?.prepend(box);
  }
  box.textContent = text;
}

const parseSkills = (text) => String(text || "")
  .split(",").map((s) => s.trim()).filter(Boolean)
  .slice(0, 12).map((s) => s.slice(0, 30));

const renderTags = (list) => (!list || !list.length)
  ? "None"
  : `<div class="tag-list">${list.map((s) => `<span class="skill-tag">${escapeText(s)}</span>`).join(" ")}</div>`;

function todayIso() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function firebaseError(err) {
  const messages = {
    "auth/email-already-in-use": "An account already uses this email.",
    "auth/invalid-email": "Enter a valid email address.",
    "auth/weak-password": "Use a stronger password with at least 6 characters.",
    "auth/invalid-credential": "Email or password is incorrect.",
    "auth/user-not-found": "No account found with this email.",
    "auth/wrong-password": "Email or password is incorrect.",
    "auth/missing-password": "Enter your password.",
    "auth/network-request-failed": "Network problem. Check your internet connection.",
    "auth/too-many-requests": "Too many tries. Please wait and try again."
  };
  return messages[err.code] || err.message || "Something went wrong.";
}

// Direct Firestore fallback when backend/serviceAccountKey.json is not configured
async function firestoreApi(path, method, data) {
  const uid = auth.currentUser.uid;
  const [, resource, id] = path.split("/");

  if (resource === "users") {
    if (method === "GET") {
      const snap = await getDocs(collection(db, "users"));
      return snap.docs.map((d) => {
        const u = d.data();
        return {
          uid: d.id, name: u.name || "", college: u.college || "", bio: u.bio || "",
          skillsOffered: Array.isArray(u.skillsOffered) ? u.skillsOffered : [],
          skillsWanted: Array.isArray(u.skillsWanted) ? u.skillsWanted : []
        };
      });
    }
    const refDoc = doc(db, "users", id || uid);
    if (method === "DELETE") {
      const [sentSnap, recvSnap] = await Promise.all([
        getDocs(query(collection(db, "requests"), where("senderId", "==", uid))),
        getDocs(query(collection(db, "requests"), where("receiverId", "==", uid)))
      ]);
      await Promise.all(sentSnap.docs.concat(recvSnap.docs).map((d) => deleteDoc(d.ref)));
      await deleteDoc(refDoc);
      await deleteUser(auth.currentUser);
      return { deleted: true };
    }
    const existingSnap = await getDoc(refDoc);
    const existing = existingSnap.exists() ? existingSnap.data() : {};
    const merged = {
      name: String((data?.name ?? existing.name ?? auth.currentUser.email) || "Student").trim().slice(0, 60),
      college: String(data?.college ?? existing.college ?? "").trim().slice(0, 100),
      bio: String(data?.bio ?? existing.bio ?? "").trim().slice(0, 300),
      skillsOffered: Array.isArray(data?.skillsOffered) ? data.skillsOffered : (Array.isArray(existing.skillsOffered) ? existing.skillsOffered : []),
      skillsWanted: Array.isArray(data?.skillsWanted) ? data.skillsWanted : (Array.isArray(existing.skillsWanted) ? existing.skillsWanted : [])
    };
    if (!existingSnap.exists() && auth.currentUser.email) merged.email = auth.currentUser.email;
    await setDoc(refDoc, merged, { merge: true });
    return { uid: id || uid, ...existing, ...merged };
  }

  if (resource === "requests") {
    if (method === "GET") {
      const [sentSnap, recvSnap] = await Promise.all([
        getDocs(query(collection(db, "requests"), where("senderId", "==", uid))),
        getDocs(query(collection(db, "requests"), where("receiverId", "==", uid)))
      ]);
      const all = {};
      for (const d of sentSnap.docs.concat(recvSnap.docs)) all[d.id] = { id: d.id, ...d.data() };
      return Object.values(all);
    }
    if (method === "POST") {
      const [senderSnap, recvSnap, sentSnap, inSnap] = await Promise.all([
        getDoc(doc(db, "users", uid)),
        getDoc(doc(db, "users", data.receiverId)),
        getDocs(query(collection(db, "requests"), where("senderId", "==", uid))),
        getDocs(query(collection(db, "requests"), where("receiverId", "==", uid)))
      ]);
      const duplicate = sentSnap.docs.some((d) => d.data().status === "pending" && d.data().receiverId === data.receiverId) ||
        inSnap.docs.some((d) => d.data().status === "pending" && d.data().senderId === data.receiverId);
      if (duplicate) throw new Error("A pending request already exists with this student.");

      const reqDoc = {
        senderId: uid,
        senderName: (senderSnap.exists() && senderSnap.data().name) || user?.name || "Student",
        receiverId: data.receiverId,
        receiverName: (recvSnap.exists() && recvSnap.data().name) || "Student",
        skillOffered: data.skillOffered,
        skillRequested: data.skillRequested,
        preferredDate: data.preferredDate,
        preferredTime: data.preferredTime,
        mode: data.mode,
        message: data.message || "",
        status: "pending",
        timestamp: serverTimestamp()
      };
      const saved = await addDoc(collection(db, "requests"), reqDoc);
      return { id: saved.id, ...reqDoc };
    }
    if (method === "PUT") {
      await updateDoc(doc(db, "requests", id), { status: data.status });
      return { id, status: data.status };
    }
    if (method === "DELETE") {
      await deleteDoc(doc(db, "requests", id));
      return { id, deleted: true };
    }
  }
  throw new Error("Unsupported route.");
}

// Authenticated API request helper (uses Express when Admin SDK is ready, otherwise Firestore)
async function api(path, method = "GET", data = null) {
  if (!auth.currentUser) throw new Error("Please log in.");
  const token = await auth.currentUser.getIdToken();
  const options = { method, headers: { Authorization: "Bearer " + token } };
  if (data) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(data);
  }

  const res = await fetch(apiUrl + "/api" + path, options);
  if (res.status === 503) {
    return firestoreApi(path, method, data);
  }
  const text = await res.text();
  let result = {};
  if (text) {
    try { result = JSON.parse(text); }
    catch { throw new Error("Server did not return JSON. Start the Express server."); }
  }
  if (!res.ok) throw new Error(result.error || "Something went wrong.");
  return result;
}

async function showSetupStatus() {
  try {
    const res = await fetch(apiUrl + "/api/status");
    const data = await res.json();
    if (!data.ready && find("firebase-status")) {
      find("firebase-status").textContent = "Using direct Firebase connection (add backend/serviceAccountKey.json for Express Admin mode).";
    }
  } catch (err) {
    console.error("Could not check Firebase setup:", err);
  }
}

// Header & Footer
function showHeader() {
  const header = find("site-header");
  if (!header) return;
  const actions = user
    ? `<a href="profile.html">${escapeText(user.name || "Student")}</a><button id="logout" type="button">Log out</button>`
    : `<a href="login.html">Log in</a><a class="button" href="signup.html">Sign up</a>`;

  header.innerHTML = `
    <header class="header">
      <a class="logo" href="index.html">SkillVanta</a>
      <nav>
        <a href="index.html">Home</a>
        <a href="explore.html">Explore</a>
        <a href="dashboard.html">Dashboard</a>
        <a href="profile.html">Profile</a>
        <a href="requests.html">Requests</a>
      </nav>
      <div class="header-actions">${actions}</div>
    </header>`;

  if (find("logout")) {
    find("logout").onclick = async () => {
      await signOut(auth);
      location.href = "index.html";
    };
  }
}

function showFooter() {
  if (find("site-footer")) find("site-footer").innerHTML = "<footer>SkillVanta - Student peer learning</footer>";
}

// Auth: Login & Signup
async function login(form) {
  const data = new FormData(form);
  try {
    await signInWithEmailAndPassword(auth, String(data.get("email") || "").trim(), data.get("password"));
    location.href = "dashboard.html";
  } catch (err) {
    find("login-message").textContent = firebaseError(err);
  }
}

async function signup(form) {
  const data = new FormData(form);
  const email = String(data.get("email") || "").trim();
  const profile = {
    name: String(data.get("name") || "").trim().slice(0, 60),
    college: String(data.get("college") || "").trim().slice(0, 100),
    bio: "",
    skillsOffered: parseSkills(data.get("teaching")),
    skillsWanted: parseSkills(data.get("learning"))
  };
  if (!profile.name || !profile.college) {
    find("signup-message").textContent = "Please enter your name and college.";
    return;
  }

  signingUp = true;
  try {
    let account;
    try {
      account = await createUserWithEmailAndPassword(auth, email, data.get("password"));
    } catch (err) {
      find("signup-message").textContent = firebaseError(err);
      return;
    }

    let saved = false;
    try {
      await setDoc(doc(db, "users", account.user.uid), { ...profile, email, createdAt: serverTimestamp() });
      saved = true;
    } catch (err) {
      console.error("Firestore profile save failed, trying API:", err);
      try {
        await api("/users/" + account.user.uid, "POST", { ...profile, email });
        saved = true;
      } catch (apiErr) {
        console.error(apiErr);
      }
    }

    if (!saved) {
      await deleteUser(account.user).catch(() => {});
      find("signup-message").textContent = "Your profile could not be saved. Please try again.";
      return;
    }
    location.href = "dashboard.html";
  } finally {
    signingUp = false;
  }
}

// Explore & Category Filtering
const CATEGORY_KEYWORDS = {
  Programming: ["programming", "python", "java", "c++", "c#", "javascript", "typescript", "coding", "dsa", "algorithm", "rust", "go", "kotlin", "swift", "ruby", "c"],
  Web: ["web", "html", "css", "react", "node", "express", "angular", "vue", "frontend", "backend", "fullstack", "next", "django", "flask", "php", "api"],
  Database: ["database", "sql", "mysql", "postgres", "postgresql", "mongodb", "firestore", "firebase", "oracle", "redis", "sqlite", "nosql"],
  Design: ["design", "ui", "ux", "figma", "photoshop", "illustrator", "canva", "graphic", "sketch", "wireframe"]
};

function matchesCategory(skillList, category) {
  const list = skillList.map((s) => String(s).toLowerCase());
  if (category === "All") return true;
  if (category === "Other") {
    return !Object.keys(CATEGORY_KEYWORDS).some((cat) => matchesCategory(list, cat));
  }
  const keywords = CATEGORY_KEYWORDS[category] || [category.toLowerCase()];
  return list.some((skill) => keywords.some((kw) => kw.length <= 2 ? skill === kw : skill.includes(kw)));
}

async function loadUsers() {
  if (find("student-grid")) find("student-grid").innerHTML = "<p>Loading...</p>";
  try {
    const list = await api("/users");
    students = list.map((p) => ({
      ...p,
      id: p.uid,
      skillsOffered: Array.isArray(p.skillsOffered) ? p.skillsOffered : [],
      skillsWanted: Array.isArray(p.skillsWanted) ? p.skillsWanted : []
    }));
    user = students.find((p) => p.id === auth.currentUser.uid) || user;
  } catch (err) {
    students = [];
    showMessage(err.message);
  }
}

function showExplore() {
  const grid = find("student-grid");
  if (!grid) return;
  const search = find("student-search").value.trim().toLowerCase();
  const active = document.querySelector(".filter.active");
  const category = active ? active.textContent : "All";

  const matches = students.filter((p) => {
    if (auth.currentUser && p.id === auth.currentUser.uid) return false;
    const text = [p.name, p.college, p.bio, ...p.skillsOffered, ...p.skillsWanted].join(" ").toLowerCase();
    if (search && !text.includes(search)) return false;
    return matchesCategory(p.skillsOffered.concat(p.skillsWanted), category);
  });

  grid.innerHTML = matches.map((p) => `
    <article class="card">
      <h3>${escapeText(p.name)}</h3>
      <p>${escapeText(p.college || "Student")}</p>
      <p><b>Can teach:</b></p>${renderTags(p.skillsOffered)}
      <p><b>Wants:</b></p>${renderTags(p.skillsWanted)}
      <a class="button" href="profile.html?id=${encodeURIComponent(p.id)}">View profile</a>
      <button class="book" data-id="${escapeText(p.id)}">Book session</button>
    </article>`).join("") || "<p>No students found.</p>";

  find("results-count").textContent = matches.length + (matches.length === 1 ? " student" : " students");
  document.querySelectorAll(".book").forEach((btn) => {
    btn.onclick = () => openBooking(btn.dataset.id);
  });
}

function makeFilters() {
  const box = find("category-filters");
  if (!box) return;
  const names = ["All", "Programming", "Web", "Database", "Design", "Other"];
  const requested = new URLSearchParams(location.search).get("category");
  const initial = names.includes(requested) ? requested : "All";

  box.innerHTML = names.map((name) =>
    `<button class="filter ${name === initial ? "active" : ""}" type="button">${name}</button>`
  ).join("");

  box.onclick = (e) => {
    if (!e.target.classList.contains("filter")) return;
    document.querySelectorAll(".filter").forEach((b) => b.classList.remove("active"));
    e.target.classList.add("active");
    showExplore();
  };
  find("student-search").oninput = showExplore;
}

// Booking Modal
function openBooking(receiverId) {
  const person = students.find((p) => p.id === receiverId);
  if (!person) return;
  find("booking-modal")?.remove();

  document.querySelector("main").insertAdjacentHTML("beforeend", `
    <div id="booking-modal" class="modal">
      <section class="modal-card">
        <h2>Book a session with ${escapeText(person.name)}</h2>
        <form id="booking-form">
          <label>Skill I will teach<input name="skillOffered" required maxlength="30" value="${escapeText((user?.skillsOffered || [])[0] || "")}"></label>
          <label>Skill I want to learn<input name="skillRequested" required maxlength="30" value="${escapeText((person.skillsOffered || [])[0] || "")}"></label>
          <label>Preferred date<input name="preferredDate" type="date" required min="${todayIso()}"></label>
          <label>Preferred time<input name="preferredTime" type="time" required></label>
          <label>Mode<select name="mode" required><option value="Online">Online</option><option value="Offline">Offline</option></select></label>
          <label>Message (optional)<textarea name="message" maxlength="500"></textarea></label>
          <button type="submit">Send booking request</button>
          <button id="close-booking" type="button">Close</button>
        </form>
        <p id="booking-message"></p>
      </section>
    </div>`);

  find("close-booking").onclick = () => find("booking-modal").remove();
  find("booking-modal").onclick = (e) => { if (e.target === find("booking-modal")) find("booking-modal").remove(); };
  find("booking-form").onsubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(e.target);
    try {
      await api("/requests", "POST", {
        senderId: auth.currentUser.uid,
        receiverId,
        skillOffered: String(data.get("skillOffered") || "").trim(),
        skillRequested: String(data.get("skillRequested") || "").trim(),
        preferredDate: data.get("preferredDate"),
        preferredTime: data.get("preferredTime"),
        mode: data.get("mode"),
        message: String(data.get("message") || "").trim()
      });
      find("booking-message").textContent = "Session request sent.";
      e.target.reset();
      await loadRequests();
    } catch (err) {
      find("booking-message").textContent = err.message;
    }
  };
}

// Requests Page
async function loadRequests() {
  try {
    const list = await api("/requests");
    received = list.filter((r) => r.receiverId === auth.currentUser.uid);
    sent = list.filter((r) => r.senderId === auth.currentUser.uid);
  } catch (err) {
    received = [];
    sent = [];
    showMessage(err.message);
  }
  showRequests();
  showDashboard();
}

function requestCard(item, isReceived) {
  const name = isReceived ? item.senderName : item.receiverName;
  let actions = "";
  if (isReceived && item.status === "pending") {
    actions = `<button data-status="accepted" data-id="${escapeText(item.id)}">Accept</button>
               <button data-status="rejected" data-id="${escapeText(item.id)}">Reject</button>`;
  } else if (!isReceived && item.status === "pending") {
    actions = `<button data-delete="${escapeText(item.id)}">Cancel/Delete</button>`;
  }
  return `
    <article class="request-card">
      <strong>${escapeText(name)}</strong>
      <p>${isReceived ? "They teach" : "You teach"}: ${escapeText(item.skillOffered)}</p>
      <p>${isReceived ? "They want to learn" : "You want to learn"}: ${escapeText(item.skillRequested)}</p>
      <p>Date: ${escapeText(item.preferredDate || "Not set")} | Time: ${escapeText(item.preferredTime || "Not set")} | Mode: ${escapeText(item.mode || "Not set")}</p>
      <p>Message: ${escapeText(item.message || "None")}</p>
      <p>Status: ${escapeText(item.status)}</p>
      ${actions}
    </article>`;
}

function showRequests() {
  const left = find("received-requests");
  const right = find("sent-requests");
  if (!left || !right) return;

  left.innerHTML = received.map((r) => requestCard(r, true)).join("") || "<p>No received requests.</p>";
  right.innerHTML = sent.map((r) => requestCard(r, false)).join("") || "<p>No sent requests.</p>";
  find("received-count").textContent = received.filter((r) => r.status === "pending").length;
  find("sent-count").textContent = sent.length;

  document.querySelectorAll("[data-status]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api("/requests/" + encodeURIComponent(btn.dataset.id), "PUT", { status: btn.dataset.status });
        await loadRequests();
      } catch (err) { showMessage(err.message); }
    };
  });
  document.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api("/requests/" + encodeURIComponent(btn.dataset.delete), "DELETE");
        await loadRequests();
      } catch (err) { showMessage(err.message); }
    };
  });
}

// Profile Page
function showProfile() {
  const box = find("student-profile");
  if (!box) return;
  const id = new URLSearchParams(location.search).get("id") || user?.id;
  const person = students.find((p) => p.id === id);
  if (!person) {
    box.innerHTML = "<p>Profile not found.</p>";
    return;
  }

  const own = person.id === auth.currentUser.uid;
  const content = own
    ? `<form id="profile-form">
        <label>Name<input name="name" value="${escapeText(person.name)}" required maxlength="60"></label>
        <label>College<input name="college" value="${escapeText(person.college || "")}" maxlength="100"></label>
        <label>About<textarea name="bio" maxlength="300">${escapeText(person.bio || "")}</textarea></label>
        <label>Teach (comma separated)<input name="teach" value="${escapeText((person.skillsOffered || []).join(", "))}" maxlength="373"></label>
        <label>Learn (comma separated)<input name="learn" value="${escapeText((person.skillsWanted || []).join(", "))}" maxlength="373"></label>
        <button type="submit">Save profile</button>
      </form><p id="profile-message"></p>`
    : `<p><b>College:</b> ${escapeText(person.college || "Student")}</p>
       <p><b>About:</b> ${escapeText(person.bio || "No details")}</p>
       <p><b>Can teach:</b></p>${renderTags(person.skillsOffered)}
       <p><b>Wants:</b></p>${renderTags(person.skillsWanted)}
       <button id="profile-request">Book session</button>`;

  box.innerHTML = `<h1>${escapeText(person.name)}</h1>${content}`;
  if (own) find("profile-form").onsubmit = saveProfile;
  else find("profile-request").onclick = () => openBooking(person.id);
}

async function saveProfile(e) {
  e.preventDefault();
  const data = new FormData(e.target);
  const updates = {
    name: String(data.get("name") || "").trim(),
    college: String(data.get("college") || "").trim(),
    bio: String(data.get("bio") || "").trim(),
    skillsOffered: parseSkills(data.get("teach")),
    skillsWanted: parseSkills(data.get("learn"))
  };
  if (!updates.name) {
    find("profile-message").textContent = "Name is required.";
    return;
  }
  try {
    user = await api("/users/" + auth.currentUser.uid, "PUT", updates);
    user.id = user.uid;
    find("profile-message").textContent = "Profile saved.";
    await loadUsers();
    showHeader();
  } catch (err) {
    find("profile-message").textContent = err.message;
  }
}

// Dashboard
function showDashboard() {
  if (page !== "dashboard") return;
  if (find("welcome-heading")) find("welcome-heading").textContent = "Welcome, " + (user ? user.name : "Student");
  if (find("dashboard-profile")) {
    find("dashboard-profile").innerHTML = `<h2>${escapeText(user?.name || "Student")}</h2><p>${escapeText(user?.college || "Student")}</p>`;
  }
  find("teach-skills").innerHTML = renderTags(user?.skillsOffered);
  find("learn-skills").innerHTML = renderTags(user?.skillsWanted);

  const today = todayIso();
  const accepted = received.concat(sent)
    .filter((r) => r.status === "accepted" && (!r.preferredDate || r.preferredDate >= today))
    .sort((a, b) => String(a.preferredDate + " " + a.preferredTime).localeCompare(String(b.preferredDate + " " + b.preferredTime)));

  find("connection-count").textContent = accepted.length;
  find("dashboard-requests").innerHTML = received
    .filter((r) => r.status === "pending")
    .map((r) => `<p>${escapeText(r.senderName)} wants to book a session.</p>`).join("") || "<p>No pending requests.</p>";

  if (find("upcoming-sessions")) {
    find("upcoming-sessions").innerHTML = accepted.map((item) => {
      const isSender = item.senderId === auth.currentUser.uid;
      const other = isSender ? item.receiverName : item.senderName;
      const swap = isSender
        ? `You teach ${item.skillOffered} / Learn ${item.skillRequested}`
        : `They teach ${item.skillOffered} / You teach ${item.skillRequested}`;
      return `
        <article class="request-card">
          <strong>${escapeText(other)}</strong>
          <p>${escapeText(swap)}</p>
          <p>${escapeText(item.preferredDate)} at ${escapeText(item.preferredTime)} (${escapeText(item.mode)})</p>
        </article>`;
    }).join("") || "<p>No upcoming sessions.</p>";
  }
}

async function updateSkills(field, list) {
  try {
    user = await api("/users/" + auth.currentUser.uid, "PUT", { [field]: list });
    user.id = user.uid;
    const idx = students.findIndex((s) => s.id === user.id);
    if (idx >= 0) students[idx] = user;
    showDashboard();
  } catch (err) {
    showMessage(err.message);
  }
}

// Local JSON + Cloud Storage + Account Deletion
function setupFiles() {
  if (find("export-profile")) {
    find("export-profile").onclick = () => {
      if (!user) return;
      const json = JSON.stringify({
        name: user.name, college: user.college || "", bio: user.bio || "",
        skillsOffered: user.skillsOffered || [], skillsWanted: user.skillsWanted || []
      }, null, 2);
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const link = Object.assign(document.createElement("a"), { href: url, download: "profile.json" });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
  }

  if (find("import-profile")) {
    find("import-profile").onchange = function () {
      const input = this;
      const file = input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const data = JSON.parse(reader.result);
          if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Could not read the profile file.");
          const name = typeof data.name === "string" && data.name.trim() ? data.name.trim().slice(0, 60) : user?.name;
          if (!name) throw new Error("Profile name is missing.");

          user = await api("/users/" + auth.currentUser.uid, "PUT", {
            name,
            college: typeof data.college === "string" ? data.college.trim().slice(0, 100) : "",
            bio: typeof data.bio === "string" ? data.bio.trim().slice(0, 300) : "",
            skillsOffered: Array.isArray(data.skillsOffered) ? parseSkills(data.skillsOffered.join(",")) : [],
            skillsWanted: Array.isArray(data.skillsWanted) ? parseSkills(data.skillsWanted.join(",")) : []
          });
          user.id = user.uid;
          showHeader();
          showDashboard();
          showMessage("Profile imported.");
        } catch (err) {
          showMessage(err instanceof SyntaxError ? "Could not read the profile file." : err.message);
        } finally {
          input.value = "";
        }
      };
      reader.readAsText(file);
    };
  }

  if (find("cloud-upload")) {
    find("cloud-upload").onclick = async () => {
      const file = find("cloud-file").files[0];
      if (!file) return (find("file-message").textContent = "Choose a file.");
      if (file.size > 5 * 1024 * 1024) return (find("file-message").textContent = "Choose a file smaller than 5 MB.");
      find("file-message").textContent = "Uploading...";

      let downloadUrl = "";
      try {
        const fileRef = ref(storage, "files/" + auth.currentUser.uid + "/" + file.name);
        await uploadBytes(fileRef, file);
        downloadUrl = await getDownloadURL(fileRef);
      } catch (storageErr) {
        console.warn("Firebase Storage unavailable, using Express file fallback:", storageErr.code || storageErr.message);
        try {
          const token = await auth.currentUser.getIdToken();
          const res = await fetch(apiUrl + "/api/files", {
            method: "POST",
            headers: {
              "Authorization": "Bearer " + token,
              "x-user-id": auth.currentUser.uid,
              "x-file-name": encodeURIComponent(file.name),
              "Content-Type": file.type || "application/octet-stream"
            },
            body: file
          });
          const data = await res.json();
          if (!res.ok || !data.url) throw new Error(data.error || "Upload failed");
          downloadUrl = apiUrl + data.url;
        } catch (err) {
          find("file-message").textContent = "Cloud upload failed: " + err.message;
          return;
        }
      }

      const link = find("cloud-download");
      link.href = downloadUrl;
      link.download = file.name;
      link.target = "_blank";
      link.rel = "noopener";
      link.hidden = false;
      find("file-message").textContent = "File uploaded.";
    };
  }

  if (find("delete-account")) {
    find("delete-account").onclick = async () => {
      if (!confirm("Delete account and requests?")) return;
      try {
        await api("/users/" + auth.currentUser.uid, "DELETE");
        await signOut(auth);
        location.href = "index.html";
      } catch (err) { showMessage(err.message); }
    };
  }
}

// External APIs: Advice, Country, Weather
async function setupAdvice() {
  if (page !== "dashboard" || !find("advice-result")) return;
  try {
    const res = await fetch("https://api.adviceslip.com/advice");
    const data = await res.json();
    if (!res.ok || !data.slip?.advice) throw new Error();
    find("advice-result").textContent = data.slip.advice;
  } catch {
    find("advice-result").textContent = "Advice unavailable.";
  }
}

function setupOtherApis() {
  if (find("country-button")) {
    find("country-button").onclick = async () => {
      const raw = find("country-name").value.trim();
      if (!raw) return (find("country-result").textContent = "Enter a country name.");
      const aliases = { uk: "united kingdom", usa: "united states", us: "united states", uae: "united arab emirates" };
      const country = aliases[raw.toLowerCase()] || raw;
      try {
        const res = await fetch("https://countriesnow.space/api/v0.1/countries/capital", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ country })
        });
        const data = await res.json();
        if (!res.ok || data.error || !data.data?.name) throw new Error();
        find("country-result").textContent = data.data.name + ", capital " + (data.data.capital || "Unknown");
      } catch {
        find("country-result").textContent = "Country not found.";
      }
    };
  }

  if (find("weather-button")) {
    find("weather-button").onclick = async () => {
      const city = find("city-name").value.trim();
      if (!city) return (find("weather-result").textContent = "Enter a city name.");
      try {
        const geoRes = await fetch("https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(city) + "&count=1");
        const geo = await geoRes.json();
        if (!geoRes.ok || !geo.results?.length) throw new Error();
        const place = geo.results[0];
        const wRes = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m`);
        const w = await wRes.json();
        if (!wRes.ok || !w.current) throw new Error();
        find("weather-result").textContent = `${place.name}: ${w.current.temperature_2m} C`;
      } catch {
        find("weather-result").textContent = "Weather not found.";
      }
    };
  }
}

// Page Event Listeners
if (find("login-form")) {
  find("login-form").onsubmit = (e) => { e.preventDefault(); login(e.target); };
}
if (find("forgot-password")) {
  find("forgot-password").onclick = async (e) => {
    e.preventDefault();
    const email = find("login-form").elements.email.value.trim();
    if (!email) return (find("login-message").textContent = "Enter your email first.");
    try {
      await sendPasswordResetEmail(auth, email);
      find("login-message").textContent = "Password reset email sent.";
    } catch (err) {
      find("login-message").textContent = firebaseError(err);
    }
  };
}
if (find("signup-form")) {
  find("signup-form").onsubmit = (e) => { e.preventDefault(); signup(e.target); };
}

function addSkillPrompt(field, label) {
  if (!user) return;
  const current = user[field] || [];
  if (current.length >= 12) return showMessage("You can have up to 12 skills in each list.");
  const input = prompt(label);
  if (!input || !input.trim()) return;
  updateSkills(field, parseSkills(current.concat(input.trim()).join(",")));
}
if (find("add-teach-skill")) find("add-teach-skill").onclick = () => addSkillPrompt("skillsOffered", "Skill to teach?");
if (find("add-learn-skill")) find("add-learn-skill").onclick = () => addSkillPrompt("skillsWanted", "Skill to learn?");

// Boot
showHeader();
showFooter();
makeFilters();
setupFiles();
setupOtherApis();
showSetupStatus();

onAuthStateChanged(auth, async (firebaseUser) => {
  if (signingUp) return;
  if (!firebaseUser) {
    user = null;
    if (["dashboard", "explore", "profile", "requests"].includes(page)) location.href = "login.html";
    showHeader();
    return;
  }
  if (page === "login" || page === "signup") {
    location.href = "dashboard.html";
    return;
  }

  user = { id: firebaseUser.uid, uid: firebaseUser.uid, name: firebaseUser.email, skillsOffered: [], skillsWanted: [] };
  await loadUsers();
  showHeader();
  if (page === "explore") showExplore();
  if (page === "profile") showProfile();
  if (page === "dashboard" || page === "requests") await loadRequests();
  if (page === "dashboard") setupAdvice();
});
