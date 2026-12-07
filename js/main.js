import { auth } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";

const pageName = document.body.dataset.page;
const protectedPages = ["dashboard", "explore", "requests", "profile"];
const API_BASE_URL = "/api";

let currentUser = null;
let students = [];

// Make Firestore user data easy to use on every page.
function normalizeUser(userData) {
  let skillsOffered = [];
  let skillsWanted = [];

  if (Array.isArray(userData.skillsOffered)) {
    skillsOffered = userData.skillsOffered;
  }

  if (Array.isArray(userData.skillsWanted)) {
    skillsWanted = userData.skillsWanted;
  }

  return {
    ...userData,
    id: userData.uid,
    skillsOffered: skillsOffered,
    skillsWanted: skillsWanted
  };
}

// Send an API request and include the logged-in student's Firebase token.
async function apiFetch(endpoint, options = {}) {
  if (!auth.currentUser) {
    throw new Error("You must be signed in to access the API.");
  }

  const token = await auth.currentUser.getIdToken();
  const headers = {
    Authorization: `Bearer ${token}`
  };

  if (options.body) {
    headers["Content-Type"] = "application/json";
  }

  if (options.headers) {
    for (const headerName in options.headers) {
      headers[headerName] = options.headers[headerName];
    }
  }

  const response = await fetch(API_BASE_URL + endpoint, {
    ...options,
    headers: headers
  });

  const responseText = await response.text();
  let result = null;

  if (responseText) {
    result = JSON.parse(responseText);
  }

  if (!response.ok) {
    if (result && result.error) {
      throw new Error(result.error);
    }

    throw new Error(`API request failed with status ${response.status}.`);
  }

  return result;
}

// Convert special characters before inserting text into generated HTML.
function escapeHTML(value) {
  const text = String(value || "");
  const result = text.replace(/[&<>"']/g, function replaceCharacter(character) {
    if (character === "&") return "&amp;";
    if (character === "<") return "&lt;";
    if (character === ">") return "&gt;";
    if (character === '"') return "&quot;";
    if (character === "'") return "&#39;";
    return character;
  });

  return result;
}

// Create initials for an avatar, for example Jamie Morgan becomes JM.
function getInitials(name) {
  const safeName = String(name || "?").trim();
  if (!safeName) {
    return "?";
  }

  const nameParts = safeName.split(/\s+/);
  const usedParts = nameParts.slice(0, 2);
  let initials = "";

  for (const namePart of usedParts) {
    if (namePart) {
      initials = initials + namePart[0];
    }
  }

  if (!initials) {
    return "?";
  }

  return initials.toUpperCase();
}

// Create the avatar HTML used by the header and profile sections.
function createAvatar(person, extraClass = "") {
  const color = escapeHTML(person.color || "lilac");
  const initials = person.avatar || getInitials(person.name);
  const safeInitials = escapeHTML(initials);

  return `<span class="avatar avatar-${color} ${extraClass}">${safeInitials}</span>`;
}

// Convert a comma-separated text box into a list of skills.
function getSkillsFromText(value) {
  const text = String(value || "");
  const parts = text.split(",");
  const skills = [];

  for (const part of parts) {
    const skill = part.trim();

    if (skill) {
      skills.push(skill);
    }

    if (skills.length === 12) {
      break;
    }
  }

  return skills;
}

// Find a student in the shared student list.
function findStudent(studentId) {
  if (studentId === "current") {
    return currentUser;
  }

  for (const student of students) {
    if (student.id === studentId) {
      return student;
    }
  }

  return null;
}

// Create the shared object used by matching.js and dashboard.js.
window.SkillSwap = {
  categories: ["All skills", "Programming", "Web Development", "Database", "Designing", "Other"],

  currentUser: function getCurrentUser() {
    return currentUser;
  },

  students: function getStudents() {
    return students;
  },

  setStudents: function setStudentList(studentList) {
    students = studentList;
  },

  apiFetch: apiFetch,
  getSkillsFromText: getSkillsFromText,
  getInitials: getInitials,
  escape: escapeHTML,
  avatar: createAvatar,
  findStudent: findStudent,

  // Load the real student profiles from the Express API.
  async loadUsers() {
    const users = await apiFetch("/users");
    students = [];

    for (const user of users) {
      students.push(normalizeUser(user));
    }

    return students;
  },

  // Save changes to the student's profile through the Express API.
  async updateProfile(updates) {
    if (!currentUser) {
      throw new Error("You must be signed in to update a profile.");
    }

    const endpoint = `/users/${encodeURIComponent(currentUser.id)}`;
    const updatedUser = await apiFetch(endpoint, {
      method: "PUT",
      body: JSON.stringify(updates)
    });

    currentUser = normalizeUser(updatedUser);

    const updatedStudents = [];

    for (const student of students) {
      if (student.id === currentUser.id) {
        updatedStudents.push(currentUser);
      } else {
        updatedStudents.push(student);
      }
    }

    students = updatedStudents;
    renderHeader();

    window.setTimeout(function notifyProfileChange() {
      window.dispatchEvent(new Event("skillvanta:synced"));
    }, 0);
  }
};

// Create navigation links for the header.
function getNavigationLinks() {
  const navigationItems = [
    ["Home", "index.html", "home"],
    ["Explore skills", "explore.html", "explore"],
    ["Dashboard", "dashboard.html", "dashboard"],
    ["Requests", "requests.html", "requests"]
  ];

  let navigationHTML = "";

  for (const navigationItem of navigationItems) {
    const label = navigationItem[0];
    const link = navigationItem[1];
    const itemPageName = navigationItem[2];
    let activeClass = "";

    if (pageName === itemPageName) {
      activeClass = "active";
    }

    navigationHTML += `<a href="${link}" class="${activeClass}">${label}</a>`;
  }

  return navigationHTML;
}

// Create login/signup or student/logout controls for the header.
function getUserActions() {
  if (!currentUser) {
    return `
      <a class="nav-login" href="login.html">Log in</a>
      <a class="button button-primary nav-cta" href="signup.html">
        Get started <span>→</span>
      </a>
    `;
  }

  const firstName = escapeHTML((currentUser.name || "Student").split(" ")[0]);

  return `
    <a class="nav-user" href="dashboard.html">
      ${createAvatar(currentUser)}
      <span>${firstName}</span>
    </a>
    <button class="nav-login" id="logout-button" type="button">Log out</button>
  `;
}

// Prepare the logout button after the header has been inserted.
function addLogoutAction() {
  const logoutButton = document.getElementById("logout-button");

  if (!logoutButton) {
    return;
  }

  logoutButton.addEventListener("click", async function handleLogout() {
    try {
      await signOut(auth);
      location.href = "index.html";
    } catch (error) {
      console.error("Could not log out:", error);
      alert("Unable to log out. Please try again.");
    }
  });
}

// Render the shared top navigation.
function renderHeader() {
  const header = document.getElementById("site-header");

  if (!header) {
    return;
  }

  header.innerHTML = `
    <header class="site-header">
      <div class="nav-inner">
        <a class="brand" href="index.html">
          <span class="brand-mark">↗</span>
          <span>Skill<em>Vanta</em></span>
        </a>
        <nav class="main-nav" aria-label="Main navigation">
          ${getNavigationLinks()}
        </nav>
        <div class="nav-actions">
          ${getUserActions()}
        </div>
      </div>
    </header>
  `;

  addLogoutAction();
}

// Render the shared page footer.
function renderFooter() {
  const footer = document.getElementById("site-footer");

  if (!footer) {
    return;
  }

  footer.innerHTML = `
    <footer class="site-footer">
      <div class="footer-inner">
        <a class="brand" href="index.html">
          <span class="brand-mark">↗</span>
          <span>Skill<em>Vanta</em></span>
        </a>
        <span class="footer-copy">
          A student peer-learning project · © SkillVanta
        </span>
        <div class="footer-links">
          <a href="explore.html">Explore</a>
          <a href="dashboard.html">Dashboard</a>
          <a href="requests.html">Requests</a>
        </div>
      </div>
    </footer>
  `;
}

renderFooter();

// Save the profile form when the student edits their own profile.
document.addEventListener("submit", async function handleProfileSubmit(event) {
  const form = event.target;

  if (!(form instanceof HTMLFormElement)) {
    return;
  }

  if (form.id !== "profile-edit-form") {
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

// Create a basic student object before Firestore profile data is loaded.
function createBasicUser(firebaseUser) {
  return {
    uid: firebaseUser.uid,
    id: firebaseUser.uid,
    name: firebaseUser.displayName || firebaseUser.email || "Student",
    email: firebaseUser.email || "",
    skillsOffered: [],
    skillsWanted: []
  };
}

// Notify the other JavaScript files that authentication is ready.
function notifyAuthenticationReady() {
  window.dispatchEvent(new Event("skillvanta:auth-ready"));
}

// Notify the other JavaScript files that profile data changed.
function notifyProfileChanged() {
  window.dispatchEvent(new Event("skillvanta:synced"));
}

// Handle a student who is logged out.
function handleLoggedOut() {
  currentUser = null;
  students = [];
  renderHeader();

  if (protectedPages.includes(pageName)) {
    location.href = "login.html";
  }

  notifyAuthenticationReady();
}

// Handle a student who is logged in.
async function handleLoggedIn(firebaseUser) {
  currentUser = createBasicUser(firebaseUser);

  try {
    await window.SkillSwap.loadUsers();
    currentUser = findStudent(firebaseUser.uid) || currentUser;
  } catch (error) {
    console.error("Could not load SkillVanta profiles:", error);
  }

  renderHeader();
  notifyProfileChanged();
  notifyAuthenticationReady();
}

// Run whenever Firebase detects login or logout.
onAuthStateChanged(auth, function checkAuthentication(firebaseUser) {
  if (!firebaseUser) {
    handleLoggedOut();
  } else {
    handleLoggedIn(firebaseUser);
  }
});
