import { auth } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";

const page = document.body.dataset.page;
const protectedPages = ["dashboard", "explore", "requests", "profile"];
const API_BASE_URL = "http://localhost:5000/api";
let currentUser = null;
let students = [];
let usersPromise = null;

const normalizeUser = (data) => ({
  ...data,
  id: data.uid,
  skillsOffered: Array.isArray(data.skillsOffered) ? data.skillsOffered : [],
  skillsWanted: Array.isArray(data.skillsWanted) ? data.skillsWanted : []
});

const apiFetch = async (endpoint, options = {}) => {
  if (!auth.currentUser) throw new Error("You must be signed in to access the API.");
  const token = await auth.currentUser.getIdToken();
  const headers = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...options.headers,
    Authorization: `Bearer ${token}`
  };
  const response = await fetch(`${API_BASE_URL}${endpoint}`, { ...options, headers });
  const responseText = await response.text();
  const result = responseText ? JSON.parse(responseText) : null;
  if (!response.ok) {
    throw new Error(result?.error || `API request failed with status ${response.status}.`);
  }
  return result;
};

const escape = (value) =>
  String(value || "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));

const initials = (name) =>
  String(name || "?").trim().split(/\s+/).slice(0, 2)
    .map((part) => part[0] || "").join("").toUpperCase() || "?";

const avatar = (person, extraClass = "") =>
  `<span class="avatar avatar-${escape(person.color || "lilac")} ${extraClass}">${escape(person.avatar || initials(person.name))}</span>`;

window.SkillSwap = {
  categories: ["All skills", "Programming", "Web Development", "Database", "Designing", "Other"],
  currentUser: () => currentUser,
  students: () => students,
  setStudents: (value) => { students = value; },
  apiFetch,
  async loadUsers() {
    if (!usersPromise) {
      usersPromise = apiFetch("/users")
        .then((users) => {
          students = users.map(normalizeUser);
          return students;
        })
        .catch((error) => {
          usersPromise = null;
          throw error;
        });
    }
    return usersPromise;
  },
  async updateProfile(updates) {
    if (!currentUser) throw new Error("You must be signed in to update a profile.");
    const updatedUser = await apiFetch(`/users/${encodeURIComponent(currentUser.id)}`, {
      method: "PUT",
      body: JSON.stringify(updates)
    });
    currentUser = normalizeUser(updatedUser);
    students = students.map((student) => student.id === currentUser.id ? currentUser : student);
    renderHeader();
    window.setTimeout(() => window.dispatchEvent(new Event("skillvanta:synced")), 0);
  },
  initials,
  escape,
  avatar,
  findStudent(id) {
    if (id === "current") return currentUser;
    return students.find((student) => student.id === id) || null;
  },
};

function renderHeader() {
  const header = document.getElementById("site-header");
  if (!header) return;
  const navLinks = [
    ["Home", "index.html", "home"],
    ["Explore skills", "explore.html", "explore"],
    ["Dashboard", "dashboard.html", "dashboard"],
    ["Requests", "requests.html", "requests"]
  ];
  header.innerHTML = `<header class="site-header"><div class="nav-inner"><a class="brand" href="index.html"><span class="brand-mark">↗</span><span>Skill<em>Vanta</em></span></a><nav class="main-nav" aria-label="Main navigation">${navLinks.map(([label, href, key]) => `<a href="${href}" class="${page === key ? "active" : ""}">${label}</a>`).join("")}</nav><div class="nav-actions">${currentUser ? `<a class="nav-user" href="dashboard.html">${avatar(currentUser)}<span>${escape((currentUser.name || "Student").split(" ")[0])}</span></a><button class="nav-login" id="logout-button" type="button">Log out</button>` : `<a class="nav-login" href="login.html">Log in</a><a class="button button-primary nav-cta" href="signup.html">Get started <span>→</span></a>`}</div></div></header>`;
  const logout = document.getElementById("logout-button");
  if (logout) {
    logout.addEventListener("click", async () => {
      try {
        await signOut(auth);
        location.href = "index.html";
      } catch (error) {
        console.error("Could not log out:", error);
        alert("Unable to log out. Please try again.");
      }
    });
  }
}

const footer = document.getElementById("site-footer");
if (footer) {
  footer.innerHTML = `<footer class="site-footer"><div class="footer-inner"><a class="brand" href="index.html"><span class="brand-mark">↗</span><span>Skill<em>Vanta</em></span></a><span class="footer-copy">A student peer-learning project · © SkillVanta</span><div class="footer-links"><a href="explore.html">Explore</a><a href="dashboard.html">Dashboard</a><a href="requests.html">Requests</a></div></div></footer>`;
}

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || form.id !== "profile-edit-form") return;
  event.preventDefault();
  if (!currentUser) {
    location.href = "login.html";
    return;
  }

  const fields = new FormData(form);
  const toSkills = (value) => String(value || "").split(",").map((skill) => skill.trim()).filter(Boolean).slice(0, 12);
  const updates = {
    name: String(fields.get("name") || "").trim(),
    bio: String(fields.get("bio") || "").trim(),
    skillsOffered: toSkills(fields.get("skillsOffered")),
    skillsWanted: toSkills(fields.get("skillsWanted"))
  };
  const message = document.getElementById("profile-message");
  try {
    await window.SkillSwap.updateProfile(updates);
    if (message) {
      message.textContent = "Profile updated successfully.";
      message.classList.add("success");
    }
  } catch (error) {
    console.error("Could not update profile:", error);
    if (message) {
      message.textContent = "Unable to save your profile. Please try again.";
      message.classList.remove("success");
    }
  }
});

onAuthStateChanged(auth, async (firebaseUser) => {
  if (!firebaseUser) {
    currentUser = null;
    students = [];
    usersPromise = null;
    renderHeader();
    if (protectedPages.includes(page)) location.href = "login.html";
    window.dispatchEvent(new Event("skillvanta:auth-ready"));
    return;
  }

  currentUser = {
    uid: firebaseUser.uid,
    id: firebaseUser.uid,
    name: firebaseUser.displayName || firebaseUser.email || "Student",
    email: firebaseUser.email || "",
    skillsOffered: [],
    skillsWanted: []
  };
  try {
    await window.SkillSwap.loadUsers();
    currentUser = students.find((student) => student.id === firebaseUser.uid) || currentUser;
    renderHeader();
    window.dispatchEvent(new Event("skillvanta:synced"));
    window.dispatchEvent(new Event("skillvanta:auth-ready"));
  } catch (error) {
    console.error("Could not load SkillVanta profiles:", error);
    renderHeader();
    window.dispatchEvent(new Event("skillvanta:synced"));
    window.dispatchEvent(new Event("skillvanta:auth-ready"));
  }
});
