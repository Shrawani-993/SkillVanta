import { auth } from "./firebase-config.js";

const API_BASE_URL = "http://localhost:5000/api";
const categories = SkillSwap.categories;
let activeCategory = "All skills";
const params = new URLSearchParams(location.search);
if (categories.includes(params.get("category"))) activeCategory = params.get("category");

const grid = document.getElementById("student-grid");
const profileRoot = document.getElementById("student-profile");
const categoryTerms = {
  Programming: ["python", "java", "programming", "coding", "c++"],
  "Web Development": ["html", "css", "javascript", "web", "frontend", "react"],
  Database: ["sql", "database", "mysql", "data"],
  Designing: ["design", "figma", "photoshop", "ui", "ux"]
};

const showLoadError = (element, error) => {
  console.error("Could not load SkillVanta data:", error);
  if (element) {
    element.innerHTML = `<div class="empty-state"><strong>Unable to load profiles</strong>Please refresh the page and try again.</div>`;
  }
};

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

async function sendRequest(studentId) {
  const firebaseUser = auth.currentUser;
  const user = SkillSwap.currentUser();
  if (!firebaseUser || !user) {
    location.href = "login.html";
    return;
  }

  const student = SkillSwap.findStudent(studentId);
  if (!student) return;
  try {
    await apiFetch("/requests", {
      method: "POST",
      body: JSON.stringify({
        senderId: firebaseUser.uid,
        senderName: user.name || firebaseUser.displayName || "Student",
        receiverId: studentId,
        receiverName: student.name || "Student",
        skillOffered: user.skillsOffered?.[0] || "a skill I can share",
        skillRequested: student.skillsOffered?.[0] || "one of your skills"
      })
    });
    alert("Your skill exchange request has been sent!");
    renderExplore();
    renderProfile();
  } catch (error) {
    console.error("Could not send skill request:", error);
    alert("Unable to send your request. Please try again.");
  }
}

function renderExplore() {
  if (!grid) return;
  const queryText = (document.getElementById("student-search")?.value || "").trim().toLowerCase();
  const user = SkillSwap.currentUser();
  const candidates = SkillSwap.students().filter((student) => student.id !== user?.id).filter((student) => {
    const categorySkills = [...(student.skillsOffered || []), ...(student.skillsWanted || [])];
    const categorized = Object.values(categoryTerms)
      .some((terms) => terms.some((term) => categorySkills.some((skill) => skill.toLowerCase().includes(term))));
    const matchesCategory = activeCategory === "All skills" ||
      student.category === activeCategory ||
      (activeCategory === "Other" && !categorized) ||
      (categoryTerms[activeCategory] || []).some((term) => categorySkills.some((skill) => skill.toLowerCase().includes(term)));
    const searchable = [student.name, student.college, student.bio, ...categorySkills].join(" ").toLowerCase();
    return matchesCategory && searchable.includes(queryText);
  });
  const count = document.getElementById("results-count");
  if (count) count.textContent = `${candidates.length} ${candidates.length === 1 ? "student" : "students"}`;
  grid.innerHTML = candidates.length ? candidates.map((student) => {
    return `<article class="student-card"><div class="student-card-head">${SkillSwap.avatar(student)}<div><h3>${SkillSwap.escape(student.name)}</h3><p>${SkillSwap.escape(student.college || "Student")} · ${SkillSwap.escape(student.level || "Student")}</p></div></div><p class="student-card-bio">${SkillSwap.escape(student.bio || "")}</p><span class="eyebrow">CAN TEACH</span><div class="tag-list">${(student.skillsOffered || []).slice(0, 3).map((skill) => `<span class="skill-tag">${SkillSwap.escape(skill)}</span>`).join("")}</div><span class="eyebrow">WANTS TO LEARN</span><div class="tag-list">${(student.skillsWanted || []).slice(0, 2).map((skill) => `<span class="skill-tag learning">${SkillSwap.escape(skill)}</span>`).join("")}</div><div class="student-card-actions"><a class="button button-secondary" href="profile.html?id=${encodeURIComponent(student.id)}">View profile</a><button class="button button-primary connect-button" type="button" data-id="${SkillSwap.escape(student.id)}">Request Swap →</button></div></article>`;
  }).join("") : `<div class="empty-state" style="grid-column:1/-1"><strong>No students found</strong>Try a different search or category.</div>`;
  grid.querySelectorAll(".connect-button").forEach((button) => {
    button.addEventListener("click", () => sendRequest(button.dataset.id));
  });
}

const filterBox = document.getElementById("category-filters");
if (filterBox) {
  filterBox.innerHTML = categories.map((category) => `<button type="button" class="filter-chip ${category === activeCategory ? "active" : ""}" data-category="${SkillSwap.escape(category)}">${SkillSwap.escape(category)}</button>`).join("");
  filterBox.addEventListener("click", (event) => {
    const button = event.target.closest("[data-category]");
    if (!button) return;
    activeCategory = button.dataset.category;
    filterBox.querySelectorAll(".filter-chip").forEach((chip) => chip.classList.toggle("active", chip === button));
    renderExplore();
  });
  document.getElementById("student-search").addEventListener("input", renderExplore);
  document.addEventListener("keydown", (event) => {
    if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
      event.preventDefault();
      document.getElementById("student-search").focus();
    }
  });
}

async function renderProfile() {
  if (!profileRoot) return;
  const id = params.get("id") || SkillSwap.currentUser()?.id;
  if (!id) {
    profileRoot.innerHTML = `<div class="empty-state"><strong>Profile not found</strong>Please log in to view your profile.</div>`;
    return;
  }
  let student = SkillSwap.findStudent(id);
  if (!student) {
    profileRoot.innerHTML = `<div class="empty-state"><strong>Profile not found</strong>This student may no longer be available. <a class="text-link" href="explore.html">Explore students →</a></div>`;
    return;
  }

  const isOwn = SkillSwap.currentUser()?.id === student.id;
  const profileFields = isOwn
    ? `<form id="profile-edit-form" class="form-stack"><label>Full name<input name="name" type="text" value="${SkillSwap.escape(student.name)}" required></label><label>About me<textarea name="bio" rows="4">${SkillSwap.escape(student.bio || "")}</textarea></label><label>Skills I can teach<input name="skillsOffered" type="text" value="${SkillSwap.escape((student.skillsOffered || []).join(", "))}"></label><label>Skills I want to learn<input name="skillsWanted" type="text" value="${SkillSwap.escape((student.skillsWanted || []).join(", "))}"></label><p class="form-message" id="profile-message" role="status"></p><button class="button button-primary" type="submit">Save profile</button></form>`
    : `<div class="profile-skills"><h2>Skills I can teach</h2><div class="tag-list">${(student.skillsOffered || []).map((skill) => `<span class="skill-tag">${SkillSwap.escape(skill)}</span>`).join("") || "<span class='muted'>Not added yet</span>"}</div></div><div class="profile-skills"><h2>Skills I want to learn</h2><div class="tag-list">${(student.skillsWanted || []).map((skill) => `<span class="skill-tag learning">${SkillSwap.escape(skill)}</span>`).join("") || "<span class='muted'>Not added yet</span>"}</div></div>`;

  profileRoot.innerHTML = `<div class="profile-detail-head">${SkillSwap.avatar(student)}<div><span class="eyebrow">SKILLVANTA STUDENT</span><h1>${SkillSwap.escape(student.name)}</h1><p>${SkillSwap.escape(student.college || "Student")} · ${SkillSwap.escape(student.level || "Student")}</p><span class="online-badge">Open to learning together</span></div></div><div class="profile-detail-body"><div><h2>A little about me</h2><p>${SkillSwap.escape(student.bio || "A student ready to share skills and learn something new.")}</p>${isOwn ? `<h2>Edit your profile</h2>${profileFields}` : profileFields}</div><aside><div class="panel" style="background:#faf9ff"><span class="eyebrow">MAKE IT A TWO-WAY THING</span><h2 style="margin:8px 0;font:700 16px Manrope">${isOwn ? "Your learning profile" : `Learn from ${SkillSwap.escape((student.name || "Student").split(" ")[0])}`}</h2><p style="font-size:11px;color:var(--muted);margin:0 0 15px">${isOwn ? "Update your skills and bio using the form." : "Send a request to start a conversation about a skill swap."}</p>${isOwn ? `<a class="button button-secondary" href="dashboard.html">Go to dashboard</a>` : `<button class="button button-primary" id="profile-connect" type="button">Request Swap →</button>`}<p class="profile-note">No money involved. Just shared curiosity.</p></div></aside></div>`;
  const connect = document.getElementById("profile-connect");
  if (connect) connect.addEventListener("click", () => sendRequest(student.id));
}

async function loadExploreUsers() {
  if (!auth.currentUser) return;
  try {
    const users = await apiFetch("/users");
    SkillSwap.setStudents(users.map((user) => ({
      ...user,
      id: user.uid,
      skillsOffered: Array.isArray(user.skillsOffered) ? user.skillsOffered : [],
      skillsWanted: Array.isArray(user.skillsWanted) ? user.skillsWanted : []
    })));
    renderExplore();
    await renderProfile();
  } catch (error) {
    showLoadError(grid || profileRoot, error);
  }
}

window.addEventListener("skillvanta:auth-ready", loadExploreUsers);
window.addEventListener("skillvanta:synced", () => {
  renderExplore();
  renderProfile();
});
