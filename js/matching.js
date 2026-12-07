import { auth } from "./firebase-config.js";

const categories = SkillSwap.categories;
let activeCategory = "All skills";
const urlParams = new URLSearchParams(location.search);
const requestedCategory = urlParams.get("category");

if (categories.includes(requestedCategory)) {
  activeCategory = requestedCategory;
}

const grid = document.getElementById("student-grid");
const profileRoot = document.getElementById("student-profile");

const categoryTerms = {
  Programming: ["python", "java", "programming", "coding", "c++"],
  "Web Development": ["html", "css", "javascript", "web", "frontend", "react"],
  Database: ["sql", "database", "mysql", "data"],
  Designing: ["design", "figma", "photoshop", "ui", "ux"]
};

// Convert loaded Firestore users into the format used by SkillVanta.
function normalizeLoadedUsers(users) {
  const normalizedUsers = [];

  for (const user of users) {
    let offeredSkills = [];
    let wantedSkills = [];

    if (Array.isArray(user.skillsOffered)) {
      offeredSkills = user.skillsOffered;
    }

    if (Array.isArray(user.skillsWanted)) {
      wantedSkills = user.skillsWanted;
    }

    normalizedUsers.push({
      ...user,
      id: user.uid,
      skillsOffered: offeredSkills,
      skillsWanted: wantedSkills
    });
  }

  return normalizedUsers;
}

// Display a simple message if student profiles cannot be loaded.
function showLoadError(element, error) {
  console.error("Could not load SkillVanta data:", error);

  if (element) {
    element.innerHTML =
      `<div class="empty-state">
        <strong>Unable to load profiles</strong>
        Please refresh the page and try again.
      </div>`;
  }
}

// Send a new exchange request to a selected student.
async function sendRequest(studentId) {
  const firebaseUser = auth.currentUser;
  const currentUser = SkillSwap.currentUser();

  if (!firebaseUser || !currentUser) {
    location.href = "login.html";
    return;
  }

  const selectedStudent = SkillSwap.findStudent(studentId);

  if (!selectedStudent) {
    return;
  }

  let offeredSkill = "a skill I can share";
  if (currentUser.skillsOffered && currentUser.skillsOffered.length > 0) {
    offeredSkill = currentUser.skillsOffered[0];
  }

  let requestedSkill = "one of your skills";
  if (selectedStudent.skillsOffered && selectedStudent.skillsOffered.length > 0) {
    requestedSkill = selectedStudent.skillsOffered[0];
  }

  try {
    await SkillSwap.apiFetch("/requests", {
      method: "POST",
      body: JSON.stringify({
        senderId: firebaseUser.uid,
        senderName: currentUser.name || firebaseUser.displayName || "Student",
        receiverId: studentId,
        receiverName: selectedStudent.name || "Student",
        skillOffered: offeredSkill,
        skillRequested: requestedSkill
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

// Check whether a student belongs to the selected category.
function matchesCategory(student) {
  const offeredSkills = student.skillsOffered || [];
  const wantedSkills = student.skillsWanted || [];
  const categorySkills = offeredSkills.concat(wantedSkills);

  if (activeCategory === "All skills") {
    return true;
  }

  if (student.category === activeCategory) {
    return true;
  }

  if (activeCategory === "Other") {
    let isInKnownCategory = false;

    for (const categoryName in categoryTerms) {
      const terms = categoryTerms[categoryName];

      for (const term of terms) {
        for (const skill of categorySkills) {
          if (skill.toLowerCase().includes(term)) {
            isInKnownCategory = true;
          }
        }
      }
    }

    return !isInKnownCategory;
  }

  const terms = categoryTerms[activeCategory] || [];

  for (const term of terms) {
    for (const skill of categorySkills) {
      if (skill.toLowerCase().includes(term)) {
        return true;
      }
    }
  }

  return false;
}

// Create the HTML for one student card.
function createStudentCard(student) {
  const offeredSkills = student.skillsOffered || [];
  const wantedSkills = student.skillsWanted || [];
  let offeredTags = "";
  let wantedTags = "";

  const offeredLimit = Math.min(offeredSkills.length, 3);
  for (let index = 0; index < offeredLimit; index++) {
    offeredTags +=
      `<span class="skill-tag">${SkillSwap.escape(offeredSkills[index])}</span>`;
  }

  const wantedLimit = Math.min(wantedSkills.length, 2);
  for (let index = 0; index < wantedLimit; index++) {
    wantedTags +=
      `<span class="skill-tag learning">${SkillSwap.escape(wantedSkills[index])}</span>`;
  }

  const studentName = SkillSwap.escape(student.name);
  const studentCollege = SkillSwap.escape(student.college || "Student");
  const studentLevel = SkillSwap.escape(student.level || "Student");
  const studentBio = SkillSwap.escape(student.bio || "");
  const studentId = encodeURIComponent(student.id);
  const safeStudentId = SkillSwap.escape(student.id);

  return `
    <article class="student-card">
      <div class="student-card-head">
        ${SkillSwap.avatar(student)}
        <div>
          <h3>${studentName}</h3>
          <p>${studentCollege} · ${studentLevel}</p>
        </div>
      </div>

      <p class="student-card-bio">${studentBio}</p>

      <span class="eyebrow">CAN TEACH</span>
      <div class="tag-list">${offeredTags}</div>

      <span class="eyebrow">WANTS TO LEARN</span>
      <div class="tag-list">${wantedTags}</div>

      <div class="student-card-actions">
        <a class="button button-secondary" href="profile.html?id=${studentId}">
          View profile
        </a>
        <button
          class="button button-primary connect-button"
          type="button"
          data-id="${safeStudentId}"
        >
          Request Swap →
        </button>
      </div>
    </article>
  `;
}

// Filter all students and display matching student cards.
function renderExplore() {
  if (!grid) {
    return;
  }

  const searchInput = document.getElementById("student-search");
  let queryText = "";

  if (searchInput) {
    queryText = searchInput.value.trim().toLowerCase();
  }

  const currentUser = SkillSwap.currentUser();
  const candidates = [];
  const allStudents = SkillSwap.students();

  for (const student of allStudents) {
    if (currentUser && student.id === currentUser.id) {
      continue;
    }

    if (!matchesCategory(student)) {
      continue;
    }

    const offeredSkills = student.skillsOffered || [];
    const wantedSkills = student.skillsWanted || [];
    const searchableValues = [
      student.name,
      student.college,
      student.bio
    ];

    for (const skill of offeredSkills.concat(wantedSkills)) {
      searchableValues.push(skill);
    }

    const searchableText = searchableValues
      .join(" ")
      .toLowerCase();

    if (searchableText.includes(queryText)) {
      candidates.push(student);
    }
  }

  const count = document.getElementById("results-count");

  if (count) {
    if (candidates.length === 1) {
      count.textContent = "1 student";
    } else {
      count.textContent = `${candidates.length} students`;
    }
  }

  if (candidates.length === 0) {
    grid.innerHTML =
      `<div class="empty-state" style="grid-column:1/-1">
        <strong>No students found</strong>
        Try a different search or category.
      </div>`;
  } else {
    let cardsHTML = "";

    for (const student of candidates) {
      cardsHTML += createStudentCard(student);
    }

    grid.innerHTML = cardsHTML;
  }

  const requestButtons = grid.querySelectorAll(".connect-button");

  for (const button of requestButtons) {
    button.addEventListener("click", function sendSwapRequest() {
      sendRequest(button.dataset.id);
    });
  }
}

// Create category filter buttons and connect the search box.
function setupCategoryFilters() {
  const filterBox = document.getElementById("category-filters");

  if (!filterBox) {
    return;
  }

  let categoryHTML = "";

  for (const category of categories) {
    let activeClass = "";

    if (category === activeCategory) {
      activeClass = "active";
    }

    categoryHTML +=
      `<button
        type="button"
        class="filter-chip ${activeClass}"
        data-category="${SkillSwap.escape(category)}"
      >
        ${SkillSwap.escape(category)}
      </button>`;
  }

  filterBox.innerHTML = categoryHTML;

  filterBox.addEventListener("click", function chooseCategory(event) {
    const button = event.target.closest("[data-category]");

    if (!button) {
      return;
    }

    activeCategory = button.dataset.category;
    const filterButtons = filterBox.querySelectorAll(".filter-chip");

    for (const filterButton of filterButtons) {
      if (filterButton === button) {
        filterButton.classList.add("active");
      } else {
        filterButton.classList.remove("active");
      }
    }

    renderExplore();
  });

  const searchInput = document.getElementById("student-search");

  if (searchInput) {
    searchInput.addEventListener("input", renderExplore);
  }

  document.addEventListener("keydown", function focusSearch(event) {
    if (event.key !== "/") {
      return;
    }

    const activeElement = document.activeElement;
    const activeTag = activeElement.tagName;

    if (activeTag !== "INPUT" && activeTag !== "TEXTAREA") {
      event.preventDefault();

      if (searchInput) {
        searchInput.focus();
      }
    }
  });
}

setupCategoryFilters();

// Create the edit form displayed on the logged-in student's profile.
function createProfileEditForm(student) {
  return `
    <form id="profile-edit-form" class="form-stack">
      <label>
        Full name
        <input name="name" type="text" value="${SkillSwap.escape(student.name)}" required>
      </label>

      <label>
        About me
        <textarea name="bio" rows="4">${SkillSwap.escape(student.bio || "")}</textarea>
      </label>

      <label>
        Skills I can teach
        <input
          name="skillsOffered"
          type="text"
          value="${SkillSwap.escape((student.skillsOffered || []).join(", "))}"
        >
      </label>

      <label>
        Skills I want to learn
        <input
          name="skillsWanted"
          type="text"
          value="${SkillSwap.escape((student.skillsWanted || []).join(", "))}"
        >
      </label>

      <p class="form-message" id="profile-message" role="status"></p>
      <button class="button button-primary" type="submit">Save profile</button>
    </form>
  `;
}

// Create the skill sections displayed on a profile.
function createProfileSkillSections(student) {
  const offeredSkills = student.skillsOffered || [];
  const wantedSkills = student.skillsWanted || [];
  let offeredHTML = "";
  let wantedHTML = "";

  for (const skill of offeredSkills) {
    offeredHTML +=
      `<span class="skill-tag">${SkillSwap.escape(skill)}</span>`;
  }

  for (const skill of wantedSkills) {
    wantedHTML +=
      `<span class="skill-tag learning">${SkillSwap.escape(skill)}</span>`;
  }

  if (!offeredHTML) {
    offeredHTML = "<span class='muted'>Not added yet</span>";
  }

  if (!wantedHTML) {
    wantedHTML = "<span class='muted'>Not added yet</span>";
  }

  return `
    <div class="profile-skills">
      <h2>Skills I can teach</h2>
      <div class="tag-list">${offeredHTML}</div>
    </div>
    <div class="profile-skills">
      <h2>Skills I want to learn</h2>
      <div class="tag-list">${wantedHTML}</div>
    </div>
  `;
}

// Render a student's public profile or the logged-in student's edit form.
function renderProfile() {
  if (!profileRoot) {
    return;
  }

  const currentUser = SkillSwap.currentUser();
  let id = urlParams.get("id");

  if (!id && currentUser) {
    id = currentUser.id;
  }

  if (!id) {
    profileRoot.innerHTML =
      `<div class="empty-state">
        <strong>Profile not found</strong>
        Please log in to view your profile.
      </div>`;
    return;
  }

  const student = SkillSwap.findStudent(id);

  if (!student) {
    profileRoot.innerHTML =
      `<div class="empty-state">
        <strong>Profile not found</strong>
        This student may no longer be available.
        <a class="text-link" href="explore.html">Explore students →</a>
      </div>`;
    return;
  }

  let isOwnProfile = false;

  if (currentUser && currentUser.id === student.id) {
    isOwnProfile = true;
  }

  let profileFields = "";

  if (isOwnProfile) {
    profileFields = createProfileEditForm(student);
  } else {
    profileFields = createProfileSkillSections(student);
  }

  let asideTitle = `Learn from ${SkillSwap.escape((student.name || "Student").split(" ")[0])}`;
  let asideText = "Send a request to start a conversation about a skill swap.";
  let asideAction =
    `<button class="button button-primary" id="profile-connect" type="button">
      Request Swap →
    </button>`;

  if (isOwnProfile) {
    asideTitle = "Your learning profile";
    asideText = "Update your skills and bio using the form.";
    asideAction =
      `<a class="button button-secondary" href="dashboard.html">
        Go to dashboard
      </a>`;
  }

  profileRoot.innerHTML = `
    <div class="profile-detail-head">
      ${SkillSwap.avatar(student)}
      <div>
        <span class="eyebrow">SKILLVANTA STUDENT</span>
        <h1>${SkillSwap.escape(student.name)}</h1>
        <p>
          ${SkillSwap.escape(student.college || "Student")} ·
          ${SkillSwap.escape(student.level || "Student")}
        </p>
        <span class="online-badge">Open to learning together</span>
      </div>
    </div>

    <div class="profile-detail-body">
      <div>
        <h2>A little about me</h2>
        <p>
          ${SkillSwap.escape(student.bio || "A student ready to share skills and learn something new.")}
        </p>

        ${isOwnProfile ? "<h2>Edit your profile</h2>" : ""}
        ${profileFields}
      </div>

      <aside>
        <div class="panel" style="background:#faf9ff">
          <span class="eyebrow">MAKE IT A TWO-WAY THING</span>
          <h2 style="margin:8px 0;font:700 16px Manrope">${asideTitle}</h2>
          <p style="font-size:11px;color:var(--muted);margin:0 0 15px">
            ${asideText}
          </p>
          ${asideAction}
          <p class="profile-note">No money involved. Just shared curiosity.</p>
        </div>
      </aside>
    </div>
  `;

  const connectButton = document.getElementById("profile-connect");

  if (connectButton) {
    connectButton.addEventListener("click", function sendProfileRequest() {
      sendRequest(student.id);
    });
  }
}

// Load students through the shared authenticated API client.
async function loadExploreUsers() {
  if (!auth.currentUser) {
    return;
  }

  try {
    const users = await SkillSwap.apiFetch("/users");
    SkillSwap.setStudents(normalizeLoadedUsers(users));
    renderExplore();
    await renderProfile();
  } catch (error) {
    showLoadError(grid || profileRoot, error);
  }
}

window.addEventListener("skillvanta:auth-ready", loadExploreUsers);

window.addEventListener("skillvanta:synced", function refreshMatchingPages() {
  renderExplore();
  renderProfile();
});
