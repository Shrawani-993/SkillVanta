import { auth } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";

const page = document.body.dataset.page;
const protectedPages = ["dashboard", "explore", "requests", "profile"];
<<<<<<< HEAD
const API_BASE_URL = "/api";
=======
const API_BASE_URL = "http://localhost:5000/api";

>>>>>>> 2dc9b08 (Initial project upload)
let currentUser = null;
let students = [];
let loadingStudentsPromise = null;

// Make Firestore user data easy to use in the browser.
function normalizeUser(userData) {
  return {
    ...userData,
    id: userData.uid,
    skillsOffered: Array.isArray(userData.skillsOffered) ? userData.skillsOffered : [],
    skillsWanted: Array.isArray(userData.skillsWanted) ? userData.skillsWanted : []
  };
}

// Send an API request with the logged-in user's Firebase ID token.
async function apiFetch(endpoint, options = {}) {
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
}

// Convert special characters so student names cannot break the HTML.
function escapeHTML(value) {
  return String(value || "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[character]));
}

// Create initials such as "JM" for Jamie Morgan.
function getInitials(name) {
  const nameParts = String(name || "?").trim().split(/\s+/).slice(0, 2);
  const initials = nameParts
    .map((part) => part[0] || "")
    .join("")
    .toUpperCase();

  return initials || "?";
}

// Create the same avatar design used throughout the website.
function createAvatar(person, extraClass = "") {
  const safeColor = escapeHTML(person.color || "lilac");
  const safeInitials = escapeHTML(person.avatar || getInitials(person.name));

  return `<span class="avatar avatar-${safeColor} ${extraClass}">${safeInitials}</span>`;
}

// Convert a comma-separated input into a small list of skills.
function getSkillsFromText(value) {
  return String(value || "")
    .split(",")
    .map((skill) => skill.trim())
    .filter((skill) => skill)
    .slice(0, 12);
}

window.SkillSwap = {
  categories: ["All skills", "Programming", "Web Development", "Database", "Designing", "Other"],
  currentUser: () => currentUser,
  students: () => students,
  setStudents(value) {
    students = value;
  },
  apiFetch,

  // Load the student list once and reuse the same result until the page changes.
  async loadUsers() {
    if (!loadingStudentsPromise) {
      loadingStudentsPromise = apiFetch("/users")
        .then((users) => {
          students = users.map(normalizeUser);
          return students;
        })
        .catch((error) => {
          loadingStudentsPromise = null;
          throw error;
        });
    }

    return loadingStudentsPromise;
  },

  // Save profile changes and update the shared browser data.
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

  getSkillsFromText,
  getInitials,
  escape: escapeHTML,
  avatar: createAvatar,

  findStudent(id) {
    if (id === "current") {
      return currentUser;
    }

    return students.find((student) => student.id === id) || null;
  }
};

// Render the top navigation and login/logout buttons.
function renderHeader() {
  const header = document.getElementById("site-header");
  if (!header) {
    return;
  }

  const navLinks = [
    ["Home", "index.html", "home"],
    ["Explore skills", "explore.html", "explore"],
    ["Dashboard", "dashboard.html", "dashboard"],
    ["Requests", "requests.html", "requests"]
  ];

  let userActions = `
    <a class="nav-login" href="login.html">Log in</a>
    <a class="button button-primary nav-cta" href="signup.html">
      Get started <span>→</span>
    </a>
  `;

  if (currentUser) {
    const firstName = escapeHTML((currentUser.name || "Student").split(" ")[0]);
    userActions = `
      <a class="nav-user" href="dashboard.html">
        ${createAvatar(currentUser)}
        <span>${firstName}</span>
      </a>
      <button class="nav-login" id="logout-button" type="button">Log out</button>
    `;
  }

  const navigation = navLinks.map(([label, link, pageName]) => {
    const activeClass = page === pageName ? "active" : "";
    return `<a href="${link}" class="${activeClass}">${label}</a>`;
  }).join("");

  header.innerHTML = `
    <header class="site-header">
      <div class="nav-inner">
        <a class="brand" href="index.html">
          <span class="brand-mark">↗</span>
          <span>Skill<em>Vanta</em></span>
        </a>
        <nav class="main-nav" aria-label="Main navigation">${navigation}</nav>
        <div class="nav-actions">${userActions}</div>
      </div>
    </header>
  `;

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

// Render the shared footer.
const footer = document.getElementById("site-footer");
if (footer) {
  footer.innerHTML = `<footer class="site-footer"><div class="footer-inner"><a class="brand" href="index.html"><span class="brand-mark">↗</span><span>Skill<em>Vanta</em></span></a><span class="footer-copy">A student peer-learning project · © SkillVanta</span><div class="footer-links"><a href="explore.html">Explore</a><a href="dashboard.html">Dashboard</a><a href="requests.html">Requests</a></div></div></footer>`;
}

// Save changes made in the own-profile editing form.
document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || form.id !== "profile-edit-form") {
    return;
  }

  event.preventDefault();

  if (!currentUser) {
    location.href = "login.html";
    return;
  }

  const fields = new FormData(form);
  const updates = {
    name: String(fields.get("name") || "").trim(),
    bio: String(fields.get("bio") || "").trim(),
    skillsOffered: getSkillsFromText(fields.get("skillsOffered")),
    skillsWanted: getSkillsFromText(fields.get("skillsWanted"))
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

// Check login state whenever the page is opened or Firebase login state changes.
onAuthStateChanged(auth, async (firebaseUser) => {
  if (!firebaseUser) {
    currentUser = null;
    students = [];
    loadingStudentsPromise = null;
    renderHeader();

    if (protectedPages.includes(page)) {
      location.href = "login.html";
    }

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
