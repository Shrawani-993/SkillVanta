import { auth, db, serverTimestamp } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { doc, setDoc } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const pageName = document.body.dataset.page;
const API_BASE_URL = "/api";
const protectedPages = ["dashboard", "explore", "profile", "requests"];
const categories = ["All skills", "Programming", "Web Development", "Database", "Designing", "Other"];

let currentUser = null;
let students = [];
let receivedRequests = [];
let sentRequests = [];

// Send an authenticated request to the Express API.
async function apiFetch(endpoint, options) {
  if (!auth.currentUser) {
    throw new Error("You must be signed in.");
  }

  const token = await auth.currentUser.getIdToken();
  const headers = {
    Authorization: `Bearer ${token}`
  };

  if (options && options.body) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(API_BASE_URL + endpoint, {
    method: options && options.method ? options.method : "GET",
    headers: headers,
    body: options && options.body ? options.body : undefined
  });

  const text = await response.text();
  let result = null;

  if (text) {
    result = JSON.parse(text);
  }

  if (!response.ok) {
    if (result && result.error) {
      throw new Error(result.error);
    }

    throw new Error("API request failed.");
  }

  return result;
}

// Convert a Firestore user into a browser-friendly student object.
function normalizeUser(user) {
  let offered = [];
  let wanted = [];

  if (Array.isArray(user.skillsOffered)) {
    offered = user.skillsOffered;
  }

  if (Array.isArray(user.skillsWanted)) {
    wanted = user.skillsWanted;
  }

  return {
    ...user,
    id: user.uid,
    skillsOffered: offered,
    skillsWanted: wanted
  };
}

// Load all student profiles through Express.
async function loadUsers() {
  const users = await apiFetch("/users");
  students = [];

  for (const user of users) {
    students.push(normalizeUser(user));
  }

  if (auth.currentUser) {
    const ownProfile = findStudent(auth.currentUser.uid);

    if (ownProfile) {
      currentUser = ownProfile;
    }
  }
}

// Find one student by Firebase UID.
function findStudent(studentId) {
  for (const student of students) {
    if (student.id === studentId) {
      return student;
    }
  }

  return null;
}

// Convert comma-separated skills into an array.
function getSkills(value) {
  const parts = String(value || "").split(",");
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

// Prevent student names and skills from breaking generated HTML.
function escapeHTML(value) {
  const text = String(value || "");

  return text.replace(/[&<>"']/g, function replaceCharacter(character) {
    if (character === "&") return "&amp;";
    if (character === "<") return "&lt;";
    if (character === ">") return "&gt;";
    if (character === '"') return "&quot;";
    if (character === "'") return "&#39;";
    return character;
  });
}

// Create two-letter initials for an avatar.
function getInitials(name) {
  const safeName = String(name || "Student").trim();
  const parts = safeName.split(/\s+/);
  let initials = "";

  for (let index = 0; index < parts.length && index < 2; index++) {
    if (parts[index]) {
      initials += parts[index][0];
    }
  }

  return initials.toUpperCase() || "?";
}

// Create avatar HTML.
function createAvatar(person) {
  const initials = escapeHTML(person.avatar || getInitials(person.name));
  const color = escapeHTML(person.color || "lilac");

  return `<span class="avatar avatar-${color}">${initials}</span>`;
}

// Render the shared header and logout button.
function renderHeader() {
  const header = document.getElementById("site-header");

  if (!header) {
    return;
  }

  let links = "";
  const navigation = [
    ["Home", "index.html", "home"],
    ["Explore skills", "explore.html", "explore"],
    ["Dashboard", "dashboard.html", "dashboard"],
    ["Requests", "requests.html", "requests"]
  ];

  for (const item of navigation) {
    let activeClass = "";

    if (pageName === item[2]) {
      activeClass = "active";
    }

    links += `<a href="${item[1]}" class="${activeClass}">${item[0]}</a>`;
  }

  let actions =
    `<a class="nav-login" href="login.html">Log in</a>
     <a class="button button-primary nav-cta" href="signup.html">Get started →</a>`;

  if (currentUser) {
    const firstName = escapeHTML((currentUser.name || "Student").split(" ")[0]);

    actions =
      `<a class="nav-user" href="dashboard.html">
        ${createAvatar(currentUser)}
        <span>${firstName}</span>
      </a>
      <button class="nav-login" id="logout-button" type="button">Log out</button>`;
  }

  header.innerHTML =
    `<header class="site-header">
      <div class="nav-inner">
        <a class="brand" href="index.html">
          <span class="brand-mark">↗</span>
          <span>Skill<em>Vanta</em></span>
        </a>
        <nav class="main-nav" aria-label="Main navigation">${links}</nav>
        <div class="nav-actions">${actions}</div>
      </div>
    </header>`;

  const logoutButton = document.getElementById("logout-button");

  if (logoutButton) {
    logoutButton.addEventListener("click", async function handleLogout() {
      try {
        await signOut(auth);
        location.href = "index.html";
      } catch (error) {
        console.error("Could not log out:", error);
        alert("Unable to log out.");
      }
    });
  }
}

// Render the shared footer.
function renderFooter() {
  const footer = document.getElementById("site-footer");

  if (!footer) {
    return;
  }

  footer.innerHTML =
    `<footer class="site-footer">
      <div class="footer-inner">
        <a class="brand" href="index.html">
          <span class="brand-mark">↗</span>
          <span>Skill<em>Vanta</em></span>
        </a>
        <span class="footer-copy">A student peer-learning project · © SkillVanta</span>
        <div class="footer-links">
          <a href="explore.html">Explore</a>
          <a href="dashboard.html">Dashboard</a>
          <a href="requests.html">Requests</a>
        </div>
      </div>
    </footer>`;
}

// Display a login or signup error.
function showAuthError(element, error) {
  if (!element) {
    return;
  }

  if (error.code === "auth/email-already-in-use") {
    element.textContent = "An account already exists for this email.";
  } else if (error.code === "auth/invalid-credential") {
    element.textContent = "That email and password do not match.";
  } else if (error.message) {
    element.textContent = error.message;
  } else {
    element.textContent = "Something went wrong.";
  }

  element.classList.remove("success");
}

// Handle login form submission.
async function loginStudent(form) {
  const fields = new FormData(form);
  const email = String(fields.get("email") || "").trim();
  const password = String(fields.get("password") || "");
  const message = document.getElementById("login-message");

  try {
    await signInWithEmailAndPassword(auth, email, password);

    if (message) {
      message.textContent = "Login successful.";
      message.classList.add("success");
    }

    location.href = "dashboard.html";
  } catch (error) {
    showAuthError(message, error);
  }
}

// Create the initial Firestore student profile.
async function createFirestoreProfile(userId, email, profile) {
  try {
    await setDoc(doc(db, "users", userId), {
      name: profile.name,
      email: email,
      college: profile.college,
      skillsOffered: profile.skillsOffered,
      skillsWanted: profile.skillsWanted,
      bio: "",
      createdAt: serverTimestamp()
    });
  } catch (error) {
    console.warn("Firestore profile write skipped:", error);
  }
}

// Handle signup form submission.
async function signupStudent(form) {
  const fields = new FormData(form);
  const name = String(fields.get("name") || "").trim();
  const email = String(fields.get("email") || "").trim();
  const password = String(fields.get("password") || "");
  const college = String(fields.get("college") || "").trim();
  const profile = {
    name: name,
    college: college,
    skillsOffered: getSkills(fields.get("teaching")),
    skillsWanted: getSkills(fields.get("learning")),
    bio: ""
  };
  const message = document.getElementById("signup-message");

  try {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    await createFirestoreProfile(credential.user.uid, email, profile);

    try {
      const token = await credential.user.getIdToken();
      await fetch(API_BASE_URL + `/users/${encodeURIComponent(credential.user.uid)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(profile)
      });
    } catch (apiError) {
      console.warn("API profile sync skipped:", apiError);
    }

    if (message) {
      message.textContent = "Account created successfully.";
      message.classList.add("success");
    }

    location.href = "dashboard.html";
  } catch (error) {
    showAuthError(message, error);
  }
}

// Save changes made in the profile edit form.
async function saveProfile(form) {
  if (!currentUser) {
    location.href = "login.html";
    return;
  }

  const fields = new FormData(form);
  const updates = {
    name: String(fields.get("name") || "").trim(),
    bio: String(fields.get("bio") || "").trim(),
    skillsOffered: getSkills(fields.get("skillsOffered")),
    skillsWanted: getSkills(fields.get("skillsWanted"))
  };

  try {
    const updated = await apiFetch(`/users/${encodeURIComponent(currentUser.id)}`, {
      method: "PUT",
      body: JSON.stringify(updates)
    });

    currentUser = normalizeUser(updated);

    for (let index = 0; index < students.length; index++) {
      if (students[index].id === currentUser.id) {
        students[index] = currentUser;
      }
    }

    renderCurrentPage();

    const message = document.getElementById("profile-message");
    if (message) {
      message.textContent = "Profile updated successfully.";
      message.classList.add("success");
    }
  } catch (error) {
    console.error("Could not update profile:", error);
    const message = document.getElementById("profile-message");

    if (message) {
      message.textContent = "Unable to save your profile.";
      message.classList.remove("success");
    }
  }
}

// Add or remove dashboard skills.
async function updateSkill(fieldName, newSkills) {
  if (!currentUser) {
    return;
  }

  const updates = {};
  updates[fieldName] = newSkills;

  try {
    const updated = await apiFetch(`/users/${encodeURIComponent(currentUser.id)}`, {
      method: "PUT",
      body: JSON.stringify(updates)
    });

    currentUser = normalizeUser(updated);

    for (let index = 0; index < students.length; index++) {
      if (students[index].id === currentUser.id) {
        students[index] = currentUser;
      }
    }

    renderDashboard();
  } catch (error) {
    console.error("Could not update skills:", error);
    alert("Unable to update your skills.");
  }
}

// Filter and render the student directory.
function renderExplore() {
  const grid = document.getElementById("student-grid");
  if (!grid) {
    return;
  }

  const searchInput = document.getElementById("student-search");
  let query = "";

  if (searchInput) {
    query = searchInput.value.trim().toLowerCase();
  }

  const filterButtons = document.querySelectorAll(".filter-chip");
  let selectedCategory = "All skills";

  for (const button of filterButtons) {
    if (button.classList.contains("active")) {
      selectedCategory = button.dataset.category;
    }
  }

  let cardHTML = "";
  let studentCount = 0;

  for (const student of students) {
    if (currentUser && student.id === currentUser.id) {
      continue;
    }

    const offered = student.skillsOffered || [];
    const wanted = student.skillsWanted || [];
    const searchableText =
      `${student.name || ""} ${student.college || ""} ${student.bio || ""} ` +
      offered.join(" ") + " " +
      wanted.join(" ");

    if (query && !searchableText.toLowerCase().includes(query)) {
      continue;
    }

    if (selectedCategory !== "All skills") {
      let matchesCategory = false;

      const categoryWords = {
        Programming: ["python", "java", "coding", "programming", "c++"],
        "Web Development": ["html", "css", "javascript", "web", "frontend", "react"],
        Database: ["sql", "database", "mysql", "data"],
        Designing: ["design", "figma", "photoshop", "ui", "ux"]
      };

      if (student.category === selectedCategory) {
        matchesCategory = true;
      }

      if (categoryWords[selectedCategory]) {
        for (const skill of offered.concat(wanted)) {
          for (const word of categoryWords[selectedCategory]) {
            if (skill.toLowerCase().includes(word)) {
              matchesCategory = true;
            }
          }
        }
      }

      if (selectedCategory === "Other") {
        matchesCategory = true;

        for (const skill of offered.concat(wanted)) {
          for (const categoryName in categoryWords) {
            for (const word of categoryWords[categoryName]) {
              if (skill.toLowerCase().includes(word)) {
                matchesCategory = false;
              }
            }
          }
        }
      }

      if (!matchesCategory) {
        continue;
      }
    }

    studentCount++;

    let offeredHTML = "";
    let wantedHTML = "";

    for (let index = 0; index < offered.length && index < 3; index++) {
      offeredHTML += `<span class="skill-tag">${escapeHTML(offered[index])}</span>`;
    }

    for (let index = 0; index < wanted.length && index < 2; index++) {
      wantedHTML += `<span class="skill-tag learning">${escapeHTML(wanted[index])}</span>`;
    }

    cardHTML +=
      `<article class="student-card">
        <div class="student-card-head">
          ${createAvatar(student)}
          <div>
            <h3>${escapeHTML(student.name)}</h3>
            <p>${escapeHTML(student.college || "Student")} · ${escapeHTML(student.level || "Student")}</p>
          </div>
        </div>
        <p class="student-card-bio">${escapeHTML(student.bio || "")}</p>
        <span class="eyebrow">CAN TEACH</span>
        <div class="tag-list">${offeredHTML}</div>
        <span class="eyebrow">WANTS TO LEARN</span>
        <div class="tag-list">${wantedHTML}</div>
        <div class="student-card-actions">
          <a class="button button-secondary" href="profile.html?id=${encodeURIComponent(student.id)}">View profile</a>
          <button class="button button-primary connect-button" type="button" data-id="${escapeHTML(student.id)}">Request Swap →</button>
        </div>
      </article>`;
  }

  if (studentCount === 0) {
    cardHTML =
      `<div class="empty-state" style="grid-column:1/-1">
        <strong>No students found</strong>
        Try a different search or category.
      </div>`;
  }

  grid.innerHTML = cardHTML;

  const count = document.getElementById("results-count");
  if (count) {
    if (studentCount === 1) {
      count.textContent = "1 student";
    } else {
      count.textContent = `${studentCount} students`;
    }
  }

  const requestButtons = grid.querySelectorAll(".connect-button");
  for (const button of requestButtons) {
    button.addEventListener("click", function sendStudentRequest() {
      sendRequest(button.dataset.id);
    });
  }
}

// Create category buttons on the Explore page.
function setupExploreFilters() {
  const filterBox = document.getElementById("category-filters");

  if (!filterBox) {
    return;
  }

  let filterHTML = "";

  for (const category of categories) {
    let activeClass = "";

    if (category === "All skills") {
      activeClass = "active";
    }

    filterHTML +=
      `<button type="button" class="filter-chip ${activeClass}" data-category="${escapeHTML(category)}">
        ${escapeHTML(category)}
      </button>`;
  }

  filterBox.innerHTML = filterHTML;

  filterBox.addEventListener("click", function chooseCategory(event) {
    const button = event.target.closest("[data-category]");

    if (!button) {
      return;
    }

    const buttons = filterBox.querySelectorAll(".filter-chip");

    for (const filterButton of buttons) {
      filterButton.classList.remove("active");
    }

    button.classList.add("active");
    renderExplore();
  });

  const searchInput = document.getElementById("student-search");
  if (searchInput) {
    searchInput.addEventListener("input", renderExplore);
  }

  document.addEventListener("keydown", function focusSearch(event) {
    if (event.key === "/" && document.activeElement.tagName !== "INPUT" &&
        document.activeElement.tagName !== "TEXTAREA") {
      event.preventDefault();

      if (searchInput) {
        searchInput.focus();
      }
    }
  });
}

// Create a skill-exchange request.
async function sendRequest(studentId) {
  if (!auth.currentUser || !currentUser) {
    location.href = "login.html";
    return;
  }

  const student = findStudent(studentId);
  if (!student) {
    return;
  }

  let offered = "a skill I can share";
  let requested = "one of your skills";

  if (currentUser.skillsOffered && currentUser.skillsOffered.length > 0) {
    offered = currentUser.skillsOffered[0];
  }

  if (student.skillsOffered && student.skillsOffered.length > 0) {
    requested = student.skillsOffered[0];
  }

  try {
    await apiFetch("/requests", {
      method: "POST",
      body: JSON.stringify({
        senderId: auth.currentUser.uid,
        senderName: currentUser.name || "Student",
        receiverId: studentId,
        receiverName: student.name || "Student",
        skillOffered: offered,
        skillRequested: requested
      })
    });

    alert("Your skill exchange request has been sent!");
  } catch (error) {
    console.error("Could not send request:", error);
    alert("Unable to send your request.");
  }
}

// Render a public profile or the student's own profile editor.
function renderProfile() {
  const profileRoot = document.getElementById("student-profile");
  if (!profileRoot) {
    return;
  }

  const params = new URLSearchParams(location.search);
  let studentId = params.get("id");

  if (!studentId && currentUser) {
    studentId = currentUser.id;
  }

  if (!studentId) {
    profileRoot.innerHTML =
      `<div class="empty-state"><strong>Profile not found</strong>Please log in.</div>`;
    return;
  }

  const student = findStudent(studentId);

  if (!student) {
    profileRoot.innerHTML =
      `<div class="empty-state">
        <strong>Profile not found</strong>
        <a class="text-link" href="explore.html">Explore students →</a>
      </div>`;
    return;
  }

  let isOwnProfile = false;
  if (currentUser && currentUser.id === student.id) {
    isOwnProfile = true;
  }

  let skillHTML = "";

  if (isOwnProfile) {
    skillHTML =
      `<form id="profile-edit-form" class="form-stack">
        <label>Full name
          <input name="name" type="text" value="${escapeHTML(student.name)}" required>
        </label>
        <label>About me
          <textarea name="bio" rows="4">${escapeHTML(student.bio || "")}</textarea>
        </label>
        <label>Skills I can teach
          <input name="skillsOffered" type="text" value="${escapeHTML((student.skillsOffered || []).join(", "))}">
        </label>
        <label>Skills I want to learn
          <input name="skillsWanted" type="text" value="${escapeHTML((student.skillsWanted || []).join(", "))}">
        </label>
        <p class="form-message" id="profile-message" role="status"></p>
        <button class="button button-primary" type="submit">Save profile</button>
      </form>`;
  } else {
    let offeredHTML = "";
    let wantedHTML = "";

    for (const skill of student.skillsOffered || []) {
      offeredHTML += `<span class="skill-tag">${escapeHTML(skill)}</span>`;
    }

    for (const skill of student.skillsWanted || []) {
      wantedHTML += `<span class="skill-tag learning">${escapeHTML(skill)}</span>`;
    }

    skillHTML =
      `<div class="profile-skills">
        <h2>Skills I can teach</h2>
        <div class="tag-list">${offeredHTML || "<span class='muted'>Not added yet</span>"}</div>
      </div>
      <div class="profile-skills">
        <h2>Skills I want to learn</h2>
        <div class="tag-list">${wantedHTML || "<span class='muted'>Not added yet</span>"}</div>
      </div>`;
  }

  let asideHTML =
    `<button class="button button-primary" id="profile-connect" type="button">
      Request Swap →
    </button>`;

  if (isOwnProfile) {
    asideHTML =
      `<a class="button button-secondary" href="dashboard.html">Go to dashboard</a>`;
  }

  profileRoot.innerHTML =
    `<div class="profile-detail-head">
      ${createAvatar(student)}
      <div>
        <span class="eyebrow">SKILLVANTA STUDENT</span>
        <h1>${escapeHTML(student.name)}</h1>
        <p>${escapeHTML(student.college || "Student")} · ${escapeHTML(student.level || "Student")}</p>
        <span class="online-badge">Open to learning together</span>
      </div>
    </div>
    <div class="profile-detail-body">
      <div>
        <h2>A little about me</h2>
        <p>${escapeHTML(student.bio || "A student ready to share skills and learn something new.")}</p>
        ${isOwnProfile ? "<h2>Edit your profile</h2>" : ""}
        ${skillHTML}
      </div>
      <aside>
        <div class="panel" style="background:#faf9ff">
          <span class="eyebrow">MAKE IT A TWO-WAY THING</span>
          <h2 style="margin:8px 0;font:700 16px Manrope">
            ${isOwnProfile ? "Your learning profile" : "Learn together"}
          </h2>
          ${asideHTML}
          <p class="profile-note">No money involved. Just shared curiosity.</p>
        </div>
      </aside>
    </div>`;

  const connectButton = document.getElementById("profile-connect");
  if (connectButton) {
    connectButton.addEventListener("click", function requestFromProfile() {
      sendRequest(student.id);
    });
  }
}

// Render the dashboard skill lists.
function renderSkillList(fieldName, containerId, learning) {
  const container = document.getElementById(containerId);
  if (!container || !currentUser) {
    return;
  }

  const skills = currentUser[fieldName] || [];

  if (skills.length === 0) {
    container.innerHTML = "<span class='muted' style='font-size:11px'>No skills added yet.</span>";
  } else {
    let html = "";

    for (let index = 0; index < skills.length; index++) {
      html +=
        `<span class="skill-tag ${learning ? "learning" : ""}">
          ${escapeHTML(skills[index])}
          <button class="remove-tag" data-field="${fieldName}" data-index="${index}" type="button">×</button>
        </span>`;
    }

    container.innerHTML = html;
  }

  const buttons = container.querySelectorAll(".remove-tag");
  for (const button of buttons) {
    button.addEventListener("click", function removeSkill() {
      const field = button.dataset.field;
      const index = Number(button.dataset.index);
      const oldSkills = currentUser[field] || [];
      const newSkills = [];

      for (let skillIndex = 0; skillIndex < oldSkills.length; skillIndex++) {
        if (skillIndex !== index) {
          newSkills.push(oldSkills[skillIndex]);
        }
      }

      updateSkill(field, newSkills);
    });
  }
}

// Render dashboard recommendations.
function renderRecommendations() {
  const recommendationContainer = document.getElementById("recommended-students");
  if (!recommendationContainer || !currentUser) {
    return;
  }

  const wanted = currentUser.skillsWanted || [];
  const wantedLower = [];

  for (const skill of wanted) {
    wantedLower.push(skill.toLowerCase());
  }

  const ranked = [];

  for (const student of students) {
    if (student.id === currentUser.id) {
      continue;
    }

    let score = 0;
    const offered = student.skillsOffered || [];

    for (const skill of offered) {
      if (wantedLower.includes(skill.toLowerCase())) {
        score++;
      }
    }

    ranked.push({
      student: student,
      score: score
    });
  }

  ranked.sort(function compareScores(first, second) {
    return second.score - first.score;
  });

  if (ranked.length === 0) {
    recommendationContainer.innerHTML = "<div class='empty-state'>No recommendations yet.</div>";
    return;
  }

  let html = "";

  for (let index = 0; index < ranked.length && index < 3; index++) {
    const student = ranked[index].student;
    const offered = student.skillsOffered || [];

    html +=
      `<div class="mini-student">
        ${createAvatar(student)}
        <div class="mini-student-info">
          <strong>${escapeHTML(student.name)}</strong>
          <small>Can teach ${escapeHTML(offered.slice(0, 2).join(", "))}</small>
        </div>
        <a class="mini-action" href="profile.html?id=${encodeURIComponent(student.id)}">View</a>
      </div>`;
  }

  recommendationContainer.innerHTML = html;
}

// Render dashboard profile, skills and request summary.
function renderDashboard() {
  if (pageName !== "dashboard" || !currentUser) {
    return;
  }

  const heading = document.getElementById("welcome-heading");
  if (heading) {
    heading.textContent = `Welcome back, ${(currentUser.name || "Student").split(" ")[0]}!`;
  }

  const summary = document.getElementById("dashboard-profile");
  if (summary) {
    summary.innerHTML =
      `<div class="dashboard-user">
        ${createAvatar(currentUser)}
        <div>
          <h2>${escapeHTML(currentUser.name)}</h2>
          <p>${escapeHTML(currentUser.college || "Student")}</p>
        </div>
      </div>`;
  }

  renderSkillList("skillsOffered", "teach-skills", false);
  renderSkillList("skillsWanted", "learn-skills", true);

  const teachButton = document.getElementById("add-teach-skill");
  if (teachButton) {
    teachButton.onclick = async function addTeachingSkill() {
      const value = prompt("What skill would you like to add?");
      if (value && value.trim()) {
        const newSkills = (currentUser.skillsOffered || []).slice();
        const newSkill = value.trim();
        let alreadyExists = false;

        for (const skill of newSkills) {
          if (skill.toLowerCase() === newSkill.toLowerCase()) {
            alreadyExists = true;
          }
        }

        if (!alreadyExists) {
          newSkills.push(newSkill);
          await updateSkill("skillsOffered", newSkills);
        }
      }
    };
  }

  const learnButton = document.getElementById("add-learn-skill");
  if (learnButton) {
    learnButton.onclick = async function addWantedSkill() {
      const value = prompt("What skill would you like to learn?");
      if (value && value.trim()) {
        const newSkills = (currentUser.skillsWanted || []).slice();
        const newSkill = value.trim();
        let alreadyExists = false;

        for (const skill of newSkills) {
          if (skill.toLowerCase() === newSkill.toLowerCase()) {
            alreadyExists = true;
          }
        }

        if (!alreadyExists) {
          newSkills.push(newSkill);
          await updateSkill("skillsWanted", newSkills);
        }
      }
    };
  }

  let acceptedCount = 0;
  let pendingCount = 0;
  let pendingHTML = "";

  for (const request of receivedRequests) {
    if (request.status === "accepted") {
      acceptedCount++;
    }

    if (request.status === "pending" && pendingCount < 3) {
      pendingHTML +=
        `<div class="pending-item">
          ${createAvatar({ name: request.senderName })}
          <div class="pending-item-copy">
            <strong>${escapeHTML(request.senderName)}</strong>
            <small>Wants to exchange skills</small>
          </div>
          <a class="mini-action" href="requests.html">Respond</a>
        </div>`;
      pendingCount++;
    }
  }

  for (const request of sentRequests) {
    if (request.status === "accepted") {
      acceptedCount++;
    }
  }

  const connectionCount = document.getElementById("connection-count");
  if (connectionCount) {
    connectionCount.textContent = acceptedCount;
  }

  const pendingContainer = document.getElementById("dashboard-requests");
  if (pendingContainer) {
    if (pendingHTML) {
      pendingContainer.innerHTML = pendingHTML;
    } else {
      pendingContainer.innerHTML =
        `<div class="empty-state"><strong>You're all caught up</strong>New requests will show up here.</div>`;
    }
  }

  renderRecommendations();
}

// Convert a request timestamp for display.
function getRequestDate(request) {
  let date;

  if (request.timestamp && typeof request.timestamp.toDate === "function") {
    date = request.timestamp.toDate();
  } else {
    date = new Date(request.timestamp || 0);
  }

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric"
  });
}

// Create one received or sent request card.
function createRequestCard(request, incoming) {
  const status = request.status || "pending";
  const statusLabel = status[0].toUpperCase() + status.slice(1);
  let personName = request.receiverName;
  let person = findStudent(request.receiverId);

  if (incoming) {
    personName = request.senderName;
    person = findStudent(request.senderId);
  }

  if (!person) {
    person = { name: personName || "Student" };
  }

  let actions = "";

  if (incoming && status === "pending") {
    actions =
      `<div class="request-actions">
        <button class="accept-button" data-action="accepted" data-id="${escapeHTML(request.id)}">Accept</button>
        <button class="reject-button" data-action="rejected" data-id="${escapeHTML(request.id)}">Reject</button>
      </div>`;
  } else if (!incoming) {
    actions =
      `<div class="request-actions">
        <button class="reject-button" data-delete-id="${escapeHTML(request.id)}">Cancel / Delete</button>
      </div>`;
  }

  return `
    <article class="request-card">
      <div class="request-card-head">
        ${createAvatar(person)}
        <div class="request-copy">
          <strong>${escapeHTML(person.name)}</strong>
          <small>${escapeHTML(person.college || "Student")}</small>
        </div>
        <span class="status-pill ${escapeHTML(status)}">${escapeHTML(statusLabel)}</span>
      </div>
      <p class="request-message">
        ${escapeHTML(request.skillOffered || "A skill")} ↔ ${escapeHTML(request.skillRequested || "a skill")}
      </p>
      ${actions}
      <p class="request-date">${escapeHTML(getRequestDate(request))}</p>
    </article>`;
}

// Load sent and received requests.
async function loadRequests() {
  if (!auth.currentUser) {
    return;
  }

  try {
    const requests = await apiFetch("/requests");
    receivedRequests = [];
    sentRequests = [];

    for (const request of requests) {
      if (request.receiverId === auth.currentUser.uid) {
        receivedRequests.push(request);
      }

      if (request.senderId === auth.currentUser.uid) {
        sentRequests.push(request);
      }
    }

    renderDashboard();
    renderRequests();
  } catch (error) {
    console.error("Could not load requests:", error);

    const received = document.getElementById("received-requests");
    const pending = document.getElementById("dashboard-requests");
    const message =
      "<div class='empty-state'>Unable to load requests. Please refresh and try again.</div>";

    if (received) {
      received.innerHTML = message;
    }

    if (pending) {
      pending.innerHTML = message;
    }
  }
}

// Render received and sent request lists.
function renderRequests() {
  const receivedRoot = document.getElementById("received-requests");
  const sentRoot = document.getElementById("sent-requests");

  if (!receivedRoot || !sentRoot) {
    return;
  }

  let pendingCount = 0;
  let receivedHTML = "";

  for (const request of receivedRequests) {
    if (request.status === "pending") {
      pendingCount++;
    }

    receivedHTML += createRequestCard(request, true);
  }

  let sentHTML = "";

  for (const request of sentRequests) {
    sentHTML += createRequestCard(request, false);
  }

  receivedRoot.innerHTML = receivedHTML ||
    "<div class='empty-state'><strong>No requests just yet</strong></div>";
  sentRoot.innerHTML = sentHTML ||
    "<div class='empty-state'><strong>No sent requests</strong></div>";

  const receivedCount = document.getElementById("received-count");
  if (receivedCount) {
    receivedCount.textContent = pendingCount;
  }

  const sentCount = document.getElementById("sent-count");
  if (sentCount) {
    sentCount.textContent = sentRequests.length;
  }

  const actionButtons = receivedRoot.querySelectorAll("[data-action]");
  for (const button of actionButtons) {
    button.addEventListener("click", async function updateRequestStatus() {
      const requestId = button.dataset.id;
      const status = button.dataset.action;

      try {
        await apiFetch(`/requests/${encodeURIComponent(requestId)}`, {
          method: "PUT",
          body: JSON.stringify({ status: status })
        });
        await loadRequests();
      } catch (error) {
        console.error("Could not update request:", error);
        alert("Unable to update this request.");
      }
    });
  }

  const deleteButtons = sentRoot.querySelectorAll("[data-delete-id]");
  for (const button of deleteButtons) {
    button.addEventListener("click", async function deleteRequest() {
      const requestId = button.dataset.deleteId;

      try {
        await apiFetch(`/requests/${encodeURIComponent(requestId)}`, {
          method: "DELETE"
        });
        await loadRequests();
      } catch (error) {
        console.error("Could not delete request:", error);
        alert("Unable to delete this request.");
      }
    });
  }
}

// Render the correct content for the open page.
function renderCurrentPage() {
  if (pageName === "explore") {
    renderExplore();
  }

  if (pageName === "profile") {
    renderProfile();
  }

  if (pageName === "dashboard") {
    renderDashboard();
  }

  if (pageName === "requests") {
    renderRequests();
  }
}

// Handle signup, login and profile forms.
function setupForms() {
  const loginForm = document.getElementById("login-form");
  if (loginForm) {
    loginForm.addEventListener("submit", function submitLogin(event) {
      event.preventDefault();
      loginStudent(loginForm);
    });
  }

  const signupForm = document.getElementById("signup-form");
  if (signupForm) {
    signupForm.addEventListener("submit", function submitSignup(event) {
      event.preventDefault();
      signupStudent(signupForm);
    });
  }

  document.addEventListener("submit", function submitProfile(event) {
    const form = event.target;

    if (form instanceof HTMLFormElement && form.id === "profile-edit-form") {
      event.preventDefault();
      saveProfile(form);
    }
  });
}

renderFooter();
renderHeader();
setupForms();
setupExploreFilters();

// Run when Firebase detects login or logout.
onAuthStateChanged(auth, async function checkAuthentication(firebaseUser) {
  if (!firebaseUser) {
    currentUser = null;
    students = [];
    receivedRequests = [];
    sentRequests = [];
    renderHeader();

    if (protectedPages.includes(pageName)) {
      location.href = "login.html";
    }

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
    await loadUsers();
  } catch (error) {
    console.error("Could not load student profiles:", error);
  }

  renderHeader();
  renderCurrentPage();

  if (pageName === "dashboard" || pageName === "requests") {
    await loadRequests();
  }
});
