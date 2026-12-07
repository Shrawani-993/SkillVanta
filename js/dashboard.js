import { auth } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";

const page = document.body.dataset.page;
const API_BASE_URL = "http://localhost:5000/api";
let requestMap = new Map();
let latestIncoming = [];
let latestOutgoing = [];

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

const userName = (request, incoming) => incoming
  ? request.senderName || SkillSwap.findStudent(request.senderId)?.name || "Student"
  : request.receiverName || SkillSwap.findStudent(request.receiverId)?.name || "Student";

const renderDashboard = (incoming, outgoing) => {
  const user = SkillSwap.currentUser();
  if (!user) return;
  const heading = document.getElementById("welcome-heading");
  const summary = document.getElementById("dashboard-profile");
  if (heading) heading.textContent = `Welcome back, ${(user.name || "Student").split(" ")[0]}!`;
  if (summary) summary.innerHTML = `<div class="dashboard-user">${SkillSwap.avatar(user)}<div><h2>${SkillSwap.escape(user.name)}</h2><p>${SkillSwap.escape(user.college || "Student")}</p></div></div>`;

  const renderSkills = (field, containerId, kind) => {
    const target = document.getElementById(containerId);
    if (!target) return;
    const values = user[field] || [];
    target.innerHTML = values.length
      ? values.map((skill, index) => `<span class="skill-tag ${kind === "learning" ? "learning" : ""}">${SkillSwap.escape(skill)}<button class="remove-tag" data-field="${field}" data-index="${index}" aria-label="Remove ${SkillSwap.escape(skill)}" type="button">×</button></span>`).join("")
      : `<span class="muted" style="font-size:11px">Add a skill to get better recommendations.</span>`;
    target.querySelectorAll(".remove-tag").forEach((button) => {
      button.addEventListener("click", async () => {
        const updated = [...(user[button.dataset.field] || [])];
        updated.splice(Number(button.dataset.index), 1);
        try {
          await SkillSwap.updateProfile({ [button.dataset.field]: updated });
        } catch (error) {
          console.error("Could not remove profile skill:", error);
          alert("Unable to update your skills. Please try again.");
        }
      });
    });
  };
  renderSkills("skillsOffered", "teach-skills", "teaching");
  renderSkills("skillsWanted", "learn-skills", "learning");
  const addSkill = (field, promptText) => async () => {
    const value = prompt(promptText);
    if (!value || !value.trim()) return;
    const existing = user[field] || [];
    if (existing.some((skill) => skill.toLowerCase() === value.trim().toLowerCase())) return;
    try {
      await SkillSwap.updateProfile({ [field]: [...existing, value.trim()] });
    } catch (error) {
      console.error("Could not update profile skills:", error);
      alert("Unable to update your skills. Please try again.");
    }
  };
  const addTeach = document.getElementById("add-teach-skill");
  const addLearn = document.getElementById("add-learn-skill");
  if (addTeach) addTeach.onclick = addSkill("skillsOffered", "What skill would you like to add?");
  if (addLearn) addLearn.onclick = addSkill("skillsWanted", "What skill would you like to learn?");

  const connectionCount = document.getElementById("connection-count");
  if (connectionCount) connectionCount.textContent = outgoing.concat(incoming).filter((request) => request.status === "accepted").length;
  const pending = incoming.filter((request) => request.status === "pending").slice(0, 3);
  const pendingEl = document.getElementById("dashboard-requests");
  if (pendingEl) {
    pendingEl.innerHTML = pending.length
      ? pending.map((request) => `<div class="pending-item">${SkillSwap.avatar({ name: userName(request, true) })}<div class="pending-item-copy"><strong>${SkillSwap.escape(userName(request, true))}</strong><small>Wants to exchange skills</small></div><a class="mini-action" href="requests.html">Respond</a></div>`).join("")
      : `<div class="empty-state"><strong>You're all caught up</strong>New exchange requests will show up here.</div>`;
  }

  const recommendations = document.getElementById("recommended-students");
  if (recommendations) {
    const wanted = (user.skillsWanted || []).map((skill) => skill.toLowerCase());
    const others = SkillSwap.students().filter((student) => student.id !== user.id);
    const ranked = others.map((student) => ({
      student,
      score: (student.skillsOffered || []).filter((skill) => wanted.includes(skill.toLowerCase())).length
    })).sort((a, b) => b.score - a.score).slice(0, 3);
    recommendations.innerHTML = ranked.length
      ? ranked.map(({ student }) => `<div class="mini-student">${SkillSwap.avatar(student)}<div class="mini-student-info"><strong>${SkillSwap.escape(student.name)}</strong><small>Can teach ${SkillSwap.escape((student.skillsOffered || []).slice(0, 2).join(", "))}</small></div><a class="mini-action" href="profile.html?id=${encodeURIComponent(student.id)}">View</a></div>`).join("")
      : `<div class="empty-state">No recommendations yet.</div>`;
  }
};

const renderRequests = (incoming, outgoing) => {
  const user = SkillSwap.currentUser();
  const receivedRoot = document.getElementById("received-requests");
  const sentRoot = document.getElementById("sent-requests");
  if (!user || !receivedRoot || !sentRoot) return;

  const receivedCount = document.getElementById("received-count");
  const sentCount = document.getElementById("sent-count");
  if (receivedCount) receivedCount.textContent = incoming.filter((request) => request.status === "pending").length;
  if (sentCount) sentCount.textContent = outgoing.length;

  const markup = (request, isIncoming) => {
    const personId = isIncoming ? request.senderId : request.receiverId;
    const person = SkillSwap.findStudent(personId) || { name: userName(request, isIncoming) };
    const actionButtons = isIncoming && request.status === "pending"
      ? `<div class="request-actions"><button class="accept-button" data-action="accepted" data-id="${SkillSwap.escape(request.id)}">Accept</button><button class="reject-button" data-action="rejected" data-id="${SkillSwap.escape(request.id)}">Reject</button></div>`
      : !isIncoming
        ? `<div class="request-actions"><button class="reject-button" data-delete-id="${SkillSwap.escape(request.id)}">Cancel / Delete</button></div>`
        : "";
    const stamp = request.timestamp?.toDate ? request.timestamp.toDate() : new Date(request.timestamp || 0);
    const date = Number.isNaN(stamp.getTime()) ? "" : stamp.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const skillText = `${request.skillOffered || "A skill"} ↔ ${request.skillRequested || "a skill"}`;
    const status = request.status || "pending";
    return `<article class="request-card"><div class="request-card-head">${SkillSwap.avatar(person)}<div class="request-copy"><strong>${SkillSwap.escape(person.name)}</strong><small>${SkillSwap.escape(person.college || "Student")}</small></div><span class="status-pill ${SkillSwap.escape(status)}">${SkillSwap.escape(status[0].toUpperCase() + status.slice(1))}</span></div><p class="request-message">${SkillSwap.escape(skillText)}</p>${actionButtons}<p class="request-date">${SkillSwap.escape(date)}</p></article>`;
  };

  receivedRoot.innerHTML = incoming.length ? incoming.map((request) => markup(request, true)).join("") : `<div class="empty-state"><strong>No requests just yet</strong>When someone wants to learn with you, you'll find it here.</div>`;
  sentRoot.innerHTML = outgoing.length ? outgoing.map((request) => markup(request, false)).join("") : `<div class="empty-state"><strong>Your next connection starts here</strong><a class="text-link" href="explore.html">Explore students →</a></div>`;

  receivedRoot.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      const request = requestMap.get(button.dataset.id);
      if (!request || request.receiverId !== user.id || request.status !== "pending") return;
      try {
        await apiFetch(`/requests/${encodeURIComponent(request.id)}`, {
          method: "PUT",
          body: JSON.stringify({ status: button.dataset.action })
        });
        await loadRequests();
      } catch (error) {
        console.error("Could not update request:", error);
        alert("Unable to update this request. Please try again.");
      }
    });
  });
  sentRoot.querySelectorAll("[data-delete-id]").forEach((button) => {
    button.addEventListener("click", async () => {
      const request = requestMap.get(button.dataset.deleteId);
      if (!request || request.senderId !== user.id) return;
      try {
        await apiFetch(`/requests/${encodeURIComponent(request.id)}`, {
          method: "DELETE"
        });
        await loadRequests();
      } catch (error) {
        console.error("Could not delete request:", error);
        alert("Unable to delete this request. Please try again.");
      }
    });
  });
};

async function loadRequests() {
  try {
    const user = auth.currentUser;
    if (!user) return;
    const requests = await apiFetch("/requests");
    latestIncoming = requests.filter((request) => request.receiverId === user.uid);
    latestOutgoing = requests.filter((request) => request.senderId === user.uid);
    requestMap = new Map(requests.map((request) => [request.id, request]));
    if (page === "dashboard") renderDashboard(latestIncoming, latestOutgoing);
    if (page === "requests") renderRequests(latestIncoming, latestOutgoing);
  } catch (error) {
    console.error("Could not load requests:", error);
    const message = `<div class="empty-state">Unable to load requests. Please refresh and try again.</div>`;
    const received = document.getElementById("received-requests");
    const dashboard = document.getElementById("dashboard-requests");
    if (received) received.innerHTML = message;
    if (dashboard) dashboard.innerHTML = message;
  }
}

onAuthStateChanged(auth, (firebaseUser) => {
  if (!["dashboard", "requests"].includes(page)) return;
  if (!firebaseUser) {
    location.href = "login.html";
    return;
  }
  loadRequests();
});

window.addEventListener("skillvanta:synced", () => {
  if (page === "dashboard") renderDashboard(latestIncoming, latestOutgoing);
  if (page === "requests") renderRequests(latestIncoming, latestOutgoing);
});
