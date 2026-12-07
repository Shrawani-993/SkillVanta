import { auth } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";

const pageName = document.body.dataset.page;
let requestMap = new Map();
let latestIncoming = [];
let latestOutgoing = [];

// Get the name of the other student in a request.
function getRequestUserName(request, incoming) {
  let personId = request.receiverId;
  let savedName = request.receiverName;

  if (incoming) {
    personId = request.senderId;
    savedName = request.senderName;
  }

  if (savedName) {
    return savedName;
  }

  const person = SkillSwap.findStudent(personId);

  if (person && person.name) {
    return person.name;
  }

  return "Student";
}

// Render one skill list and connect its add/remove buttons.
function renderSkillList(fieldName, containerId, kind) {
  const target = document.getElementById(containerId);
  const user = SkillSwap.currentUser();

  if (!target || !user) {
    return;
  }

  let values = user[fieldName];

  if (!Array.isArray(values)) {
    values = [];
  }

  if (values.length === 0) {
    target.innerHTML =
      `<span class="muted" style="font-size:11px">
        Add a skill to get better recommendations.
      </span>`;
  } else {
    let skillsHTML = "";

    for (let index = 0; index < values.length; index++) {
      let learningClass = "";

      if (kind === "learning") {
        learningClass = "learning";
      }

      skillsHTML +=
        `<span class="skill-tag ${learningClass}">
          ${SkillSwap.escape(values[index])}
          <button
            class="remove-tag"
            data-field="${fieldName}"
            data-index="${index}"
            aria-label="Remove ${SkillSwap.escape(values[index])}"
            type="button"
          >×</button>
        </span>`;
    }

    target.innerHTML = skillsHTML;
  }

  const removeButtons = target.querySelectorAll(".remove-tag");

  for (const button of removeButtons) {
    button.addEventListener("click", async function removeSkill() {
      const field = button.dataset.field;
      const index = Number(button.dataset.index);
      const updatedSkills = [];
      const existingSkills = user[field] || [];

      for (let skillIndex = 0; skillIndex < existingSkills.length; skillIndex++) {
        if (skillIndex !== index) {
          updatedSkills.push(existingSkills[skillIndex]);
        }
      }

      const updates = {};
      updates[field] = updatedSkills;

      try {
        await SkillSwap.updateProfile(updates);
      } catch (error) {
        console.error("Could not remove profile skill:", error);
        alert("Unable to update your skills. Please try again.");
      }
    });
  }
}

// Add a skill through the dashboard prompt.
async function addSkill(fieldName, promptText) {
  const value = prompt(promptText);

  if (!value) {
    return;
  }

  const newSkill = value.trim();

  if (!newSkill) {
    return;
  }

  const user = SkillSwap.currentUser();

  if (!user) {
    return;
  }

  let existingSkills = user[fieldName];

  if (!Array.isArray(existingSkills)) {
    existingSkills = [];
  }

  let alreadyExists = false;

  for (const existingSkill of existingSkills) {
    if (existingSkill.toLowerCase() === newSkill.toLowerCase()) {
      alreadyExists = true;
    }
  }

  if (alreadyExists) {
    return;
  }

  const updatedSkills = [];

  for (const existingSkill of existingSkills) {
    updatedSkills.push(existingSkill);
  }

  updatedSkills.push(newSkill);

  const updates = {};
  updates[fieldName] = updatedSkills;

  try {
    await SkillSwap.updateProfile(updates);
  } catch (error) {
    console.error("Could not update profile skills:", error);
    alert("Unable to update your skills. Please try again.");
  }
}

// Render the student's welcome, skills, activity and recommendations.
function renderDashboard(incoming, outgoing) {
  const user = SkillSwap.currentUser();

  if (!user) {
    return;
  }

  const heading = document.getElementById("welcome-heading");
  if (heading) {
    const name = user.name || "Student";
    const firstName = name.split(" ")[0];
    heading.textContent = `Welcome back, ${firstName}!`;
  }

  const summary = document.getElementById("dashboard-profile");
  if (summary) {
    summary.innerHTML =
      `<div class="dashboard-user">
        ${SkillSwap.avatar(user)}
        <div>
          <h2>${SkillSwap.escape(user.name)}</h2>
          <p>${SkillSwap.escape(user.college || "Student")}</p>
        </div>
      </div>`;
  }

  renderSkillList("skillsOffered", "teach-skills", "teaching");
  renderSkillList("skillsWanted", "learn-skills", "learning");

  const addTeachButton = document.getElementById("add-teach-skill");
  if (addTeachButton) {
    addTeachButton.onclick = function openTeachSkillPrompt() {
      addSkill("skillsOffered", "What skill would you like to add?");
    };
  }

  const addLearnButton = document.getElementById("add-learn-skill");
  if (addLearnButton) {
    addLearnButton.onclick = function openLearnSkillPrompt() {
      addSkill("skillsWanted", "What skill would you like to learn?");
    };
  }

  let acceptedCount = 0;

  for (const request of incoming) {
    if (request.status === "accepted") {
      acceptedCount++;
    }
  }

  for (const request of outgoing) {
    if (request.status === "accepted") {
      acceptedCount++;
    }
  }

  const connectionCount = document.getElementById("connection-count");
  if (connectionCount) {
    connectionCount.textContent = acceptedCount;
  }

  const pendingRequests = [];

  for (const request of incoming) {
    if (request.status === "pending") {
      pendingRequests.push(request);
    }

    if (pendingRequests.length === 3) {
      break;
    }
  }

  const pendingElement = document.getElementById("dashboard-requests");

  if (pendingElement) {
    if (pendingRequests.length === 0) {
      pendingElement.innerHTML =
        `<div class="empty-state">
          <strong>You're all caught up</strong>
          New exchange requests will show up here.
        </div>`;
    } else {
      let pendingHTML = "";

      for (const request of pendingRequests) {
        const personName = getRequestUserName(request, true);

        pendingHTML +=
          `<div class="pending-item">
            ${SkillSwap.avatar({ name: personName })}
            <div class="pending-item-copy">
              <strong>${SkillSwap.escape(personName)}</strong>
              <small>Wants to exchange skills</small>
            </div>
            <a class="mini-action" href="requests.html">Respond</a>
          </div>`;
      }

      pendingElement.innerHTML = pendingHTML;
    }
  }

  renderRecommendations(user);
}

// Rank other students by the number of wanted skills they can offer.
function renderRecommendations(user) {
  const recommendations = document.getElementById("recommended-students");

  if (!recommendations) {
    return;
  }

  let wantedSkills = user.skillsWanted;

  if (!Array.isArray(wantedSkills)) {
    wantedSkills = [];
  }

  const wantedLowercase = [];

  for (const skill of wantedSkills) {
    wantedLowercase.push(skill.toLowerCase());
  }

  const rankedStudents = [];
  const allStudents = SkillSwap.students();

  for (const student of allStudents) {
    if (student.id === user.id) {
      continue;
    }

    let offeredSkills = student.skillsOffered;

    if (!Array.isArray(offeredSkills)) {
      offeredSkills = [];
    }

    let score = 0;

    for (const offeredSkill of offeredSkills) {
      if (wantedLowercase.includes(offeredSkill.toLowerCase())) {
        score++;
      }
    }

    rankedStudents.push({
      student: student,
      score: score
    });
  }

  rankedStudents.sort(function compareScores(first, second) {
    return second.score - first.score;
  });

  const topStudents = rankedStudents.slice(0, 3);

  if (topStudents.length === 0) {
    recommendations.innerHTML =
      `<div class="empty-state">No recommendations yet.</div>`;
    return;
  }

  let recommendationHTML = "";

  for (const result of topStudents) {
    const student = result.student;
    let offeredSkills = student.skillsOffered;

    if (!Array.isArray(offeredSkills)) {
      offeredSkills = [];
    }

    recommendationHTML +=
      `<div class="mini-student">
        ${SkillSwap.avatar(student)}
        <div class="mini-student-info">
          <strong>${SkillSwap.escape(student.name)}</strong>
          <small>
            Can teach ${SkillSwap.escape(offeredSkills.slice(0, 2).join(", "))}
          </small>
        </div>
        <a class="mini-action" href="profile.html?id=${encodeURIComponent(student.id)}">
          View
        </a>
      </div>`;
  }

  recommendations.innerHTML = recommendationHTML;
}

// Convert the Firestore timestamp or API text value into a display date.
function getRequestDate(request) {
  let timestamp = request.timestamp;
  let date;

  if (timestamp && typeof timestamp.toDate === "function") {
    date = timestamp.toDate();
  } else {
    date = new Date(timestamp || 0);
  }

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric"
  });
}

// Create the HTML for one received or sent request card.
function createRequestCard(request, incoming) {
  const user = SkillSwap.currentUser();
  let personId = request.receiverId;
  let personName = request.receiverName;

  if (incoming) {
    personId = request.senderId;
    personName = request.senderName;
  }

  let person = SkillSwap.findStudent(personId);

  if (!person) {
    person = {
      name: personName || getRequestUserName(request, incoming)
    };
  }

  let actionButtons = "";

  if (incoming && request.status === "pending") {
    actionButtons =
      `<div class="request-actions">
        <button
          class="accept-button"
          data-action="accepted"
          data-id="${SkillSwap.escape(request.id)}"
        >Accept</button>
        <button
          class="reject-button"
          data-action="rejected"
          data-id="${SkillSwap.escape(request.id)}"
        >Reject</button>
      </div>`;
  } else if (!incoming) {
    actionButtons =
      `<div class="request-actions">
        <button
          class="reject-button"
          data-delete-id="${SkillSwap.escape(request.id)}"
        >Cancel / Delete</button>
      </div>`;
  }

  const status = request.status || "pending";
  const statusLabel = status[0].toUpperCase() + status.slice(1);
  const date = getRequestDate(request);
  const skillText =
    `${request.skillOffered || "A skill"} ↔ ${request.skillRequested || "a skill"}`;

  return `
    <article class="request-card">
      <div class="request-card-head">
        ${SkillSwap.avatar(person)}
        <div class="request-copy">
          <strong>${SkillSwap.escape(person.name)}</strong>
          <small>${SkillSwap.escape(person.college || "Student")}</small>
        </div>
        <span class="status-pill ${SkillSwap.escape(status)}">
          ${SkillSwap.escape(statusLabel)}
        </span>
      </div>
      <p class="request-message">${SkillSwap.escape(skillText)}</p>
      ${actionButtons}
      <p class="request-date">${SkillSwap.escape(date)}</p>
    </article>
  `;
}

// Accept or reject an incoming request using PUT.
async function updateRequestStatus(button, user) {
  const request = requestMap.get(button.dataset.id);

  if (!request) {
    return;
  }

  if (request.receiverId !== user.id) {
    return;
  }

  if (request.status !== "pending") {
    return;
  }

  try {
    await SkillSwap.apiFetch(
      `/requests/${encodeURIComponent(request.id)}`,
      {
        method: "PUT",
        body: JSON.stringify({
          status: button.dataset.action
        })
      }
    );

    await loadRequests();
  } catch (error) {
    console.error("Could not update request:", error);
    alert("Unable to update this request. Please try again.");
  }
}

// Cancel or delete a sent request using DELETE.
async function deleteRequest(button, user) {
  const request = requestMap.get(button.dataset.deleteId);

  if (!request) {
    return;
  }

  if (request.senderId !== user.id) {
    return;
  }

  try {
    await SkillSwap.apiFetch(
      `/requests/${encodeURIComponent(request.id)}`,
      {
        method: "DELETE"
      }
    );

    await loadRequests();
  } catch (error) {
    console.error("Could not delete request:", error);
    alert("Unable to delete this request. Please try again.");
  }
}

// Render received and sent request cards.
function renderRequests(incoming, outgoing) {
  const user = SkillSwap.currentUser();
  const receivedRoot = document.getElementById("received-requests");
  const sentRoot = document.getElementById("sent-requests");

  if (!user || !receivedRoot || !sentRoot) {
    return;
  }

  let pendingReceivedCount = 0;

  for (const request of incoming) {
    if (request.status === "pending") {
      pendingReceivedCount++;
    }
  }

  const receivedCount = document.getElementById("received-count");
  if (receivedCount) {
    receivedCount.textContent = pendingReceivedCount;
  }

  const sentCount = document.getElementById("sent-count");
  if (sentCount) {
    sentCount.textContent = outgoing.length;
  }

  if (incoming.length === 0) {
    receivedRoot.innerHTML =
      `<div class="empty-state">
        <strong>No requests just yet</strong>
        When someone wants to learn with you, you'll find it here.
      </div>`;
  } else {
    let receivedHTML = "";

    for (const request of incoming) {
      receivedHTML += createRequestCard(request, true);
    }

    receivedRoot.innerHTML = receivedHTML;
  }

  if (outgoing.length === 0) {
    sentRoot.innerHTML =
      `<div class="empty-state">
        <strong>Your next connection starts here</strong>
        <a class="text-link" href="explore.html">Explore students →</a>
      </div>`;
  } else {
    let sentHTML = "";

    for (const request of outgoing) {
      sentHTML += createRequestCard(request, false);
    }

    sentRoot.innerHTML = sentHTML;
  }

  const actionButtons = receivedRoot.querySelectorAll("[data-action]");

  for (const button of actionButtons) {
    button.addEventListener("click", function handleRequestStatus() {
      updateRequestStatus(button, user);
    });
  }

  const deleteButtons = sentRoot.querySelectorAll("[data-delete-id]");

  for (const button of deleteButtons) {
    button.addEventListener("click", function handleRequestDelete() {
      deleteRequest(button, user);
    });
  }
}

// Load received and sent requests from the Express API.
async function loadRequests() {
  try {
    const firebaseUser = auth.currentUser;

    if (!firebaseUser) {
      return;
    }

    const requests = await SkillSwap.apiFetch("/requests");
    latestIncoming = [];
    latestOutgoing = [];
    requestMap = new Map();

    for (const request of requests) {
      requestMap.set(request.id, request);

      if (request.receiverId === firebaseUser.uid) {
        latestIncoming.push(request);
      }

      if (request.senderId === firebaseUser.uid) {
        latestOutgoing.push(request);
      }
    }

    if (pageName === "dashboard") {
      renderDashboard(latestIncoming, latestOutgoing);
    }

    if (pageName === "requests") {
      renderRequests(latestIncoming, latestOutgoing);
    }
  } catch (error) {
    console.error("Could not load requests:", error);

    const message =
      `<div class="empty-state">
        Unable to load requests. Please refresh and try again.
      </div>`;

    const received = document.getElementById("received-requests");
    const dashboard = document.getElementById("dashboard-requests");

    if (received) {
      received.innerHTML = message;
    }

    if (dashboard) {
      dashboard.innerHTML = message;
    }
  }
}

// Run request loading after Firebase authentication is ready.
onAuthStateChanged(auth, function checkDashboardAuthentication(firebaseUser) {
  if (pageName !== "dashboard" && pageName !== "requests") {
    return;
  }

  if (!firebaseUser) {
    location.href = "login.html";
    return;
  }

  loadRequests();
});

// Refresh dashboard sections after profile synchronization.
window.addEventListener("skillvanta:synced", function refreshDashboard() {
  if (pageName === "dashboard") {
    renderDashboard(latestIncoming, latestOutgoing);
  }

  if (pageName === "requests") {
    renderRequests(latestIncoming, latestOutgoing);
  }
});
