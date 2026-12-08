// Simple SkillVanta frontend code
import { auth, db, storage, serverTimestamp } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  doc,
  setDoc
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import {
  ref,
  uploadBytes,
  getDownloadURL
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-storage.js";

let user = null;
let students = [];
let received = [];
let sent = [];
let page = document.body.dataset.page;
let apiUrl =
  location.port && location.port !== "5000"
    ? "http://127.0.0.1:5000"
    : "";

// Easy shortcuts
function find(id) {
  return document.getElementById(id);
}

function escapeText(text) {
  return String(text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function showMessage(text) {
  let message = find("page-message");
  if (!message) {
    message = document.createElement("p");
    message.id = "page-message";
    document.querySelector("main")?.prepend(message);
  }
  message.textContent = text;
}

function skills(text) {
  if (!text) return [];
  return String(text).split(",").map(function (item) {
    return item.trim();
  }).filter(function (item) {
    return item;
  }).slice(0, 12);
}

// Send a request to the Express server
async function api(path, method = "GET", data = null) {
  if (!auth.currentUser) throw new Error("Please log in.");

  let token = await auth.currentUser.getIdToken();
  let options = {
    method: method,
    headers: { "Authorization": "Bearer " + token }
  };

  if (data) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(data);
  }

  let response = await fetch(apiUrl + "/api" + path, options);
  let text = await response.text();
  let result = {};

  if (text) {
    try {
      result = JSON.parse(text);
    } catch (error) {
      throw new Error("Server did not return JSON. Start the Express server.");
    }
  }

  if (!response.ok) {
    throw new Error(result.error || "Something went wrong.");
  }
  return result;
}

async function showSetupStatus() {
  try {
    let response = await fetch(apiUrl + "/api/status");
    let data = await response.json();
    if (data.ready) return;

    let message = find("firebase-status");
    if (message) {
      message.textContent = data.message;
    }
  } catch (error) {
    console.error("Could not check Firebase setup:", error);
  }
}

// Header menu
function showHeader() {
  let header = find("site-header");
  if (!header) return;

  let links = `
    <a href="index.html">Home</a>
    <a href="explore.html">Explore</a>
    <a href="dashboard.html">Dashboard</a>
    <a href="requests.html">Requests</a>`;

  let buttons = `
    <a href="login.html">Log in</a>
    <a class="button" href="signup.html">Sign up</a>`;

  if (user) {
    buttons = `
      <a href="dashboard.html">${escapeText(user.name || "Student")}</a>
      <button id="logout" type="button">Log out</button>`;
  }

  header.innerHTML = `
    <header class="header">
      <a class="logo" href="index.html">SkillVanta</a>
      <nav>${links}</nav>
      <div class="header-actions">${buttons}</div>
    </header>`;

  if (find("logout")) {
    find("logout").onclick = async function () {
      await signOut(auth);
      location.href = "index.html";
    };
  }
}

// Footer
function showFooter() {
  let footer = find("site-footer");
  if (footer) {
    footer.innerHTML = `<footer>SkillVanta - Student peer learning</footer>`;
  }
}

// Login and signup
async function login(form) {
  let data = new FormData(form);
  try {
    await signInWithEmailAndPassword(
      auth,
      data.get("email"),
      data.get("password")
    );
    location.href = "dashboard.html";
  } catch (error) {
    find("login-message").textContent = "Email or password is wrong.";
  }
}

async function signup(form) {
  let data = new FormData(form);
  let profile = {
    name: data.get("name").trim(),
    college: data.get("college").trim(),
    bio: "",
    skillsOffered: skills(data.get("teaching")),
    skillsWanted: skills(data.get("learning"))
  };

  try {
    let account = await createUserWithEmailAndPassword(
      auth,
      data.get("email"),
      data.get("password")
    );

    try {
      await setDoc(doc(db, "users", account.user.uid), {
        ...profile,
        email: data.get("email").trim(),
        createdAt: serverTimestamp()
      });
    } catch (error) {
      console.error("Direct profile save failed:", error);
    }

    try {
      await api("/users/" + account.user.uid, "POST", {
        ...profile,
        email: data.get("email").trim()
      });
    } catch (error) {
      console.error("Server profile save unavailable:", error);
    }

    location.href = "dashboard.html";
  } catch (error) {
    find("signup-message").textContent =
      error.message || "Could not create account.";
  }
}

// Load users from Firestore through Express
async function loadUsers() {
  try {
    let list = await api("/users");
    students = list.map(function (person) {
      person.id = person.uid;
      person.skillsOffered = person.skillsOffered || [];
      person.skillsWanted = person.skillsWanted || [];
      return person;
    });

    user = students.find(function (person) {
      return person.id === auth.currentUser.uid;
    }) || user;
  } catch (error) {
    students = [];
  }
}

// Explore page
function showExplore() {
  let grid = find("student-grid");
  if (!grid) return;

  let search = find("student-search").value.toLowerCase();
  let category = document.querySelector(".filter.active");
  category = category ? category.textContent : "All";
  let html = "";
  let count = 0;

  for (let person of students) {
    if (person.id === auth.currentUser.uid) continue;

    let text = [
      person.name,
      person.college,
      person.bio,
      ...person.skillsOffered,
      ...person.skillsWanted
    ].join(" ").toLowerCase();

    if (search && !text.includes(search)) continue;
    if (category !== "All" && !person.skillsOffered.concat(person.skillsWanted).join(" ").toLowerCase().includes(category.toLowerCase())) continue;

    count++;
    let teach = person.skillsOffered.map(function (item) {
      return `<span>${escapeText(item)}</span>`;
    }).join("");
    let learn = person.skillsWanted.map(function (item) {
      return `<span>${escapeText(item)}</span>`;
    }).join("");

    html += `
      <article class="card">
        <h3>${escapeText(person.name)}</h3>
        <p>${escapeText(person.college || "Student")}</p>
        <p>Can teach: ${teach || "None"}</p>
        <p>Wants: ${learn || "None"}</p>
        <a class="button" href="profile.html?id=${person.id}">View profile</a>
        <button class="send" data-id="${person.id}">Send request</button>
      </article>`;
  }

  grid.innerHTML = html || "<p>No students found.</p>";
  find("results-count").textContent = count + " students";

  document.querySelectorAll(".send").forEach(function (button) {
    button.onclick = function () {
      sendRequest(button.dataset.id);
    };
  });
}

function makeFilters() {
  let box = find("category-filters");
  if (!box) return;

  let names = ["All", "Programming", "Web", "Database", "Design", "Other"];
  box.innerHTML = names.map(function (name, index) {
    return `<button class="filter ${index === 0 ? "active" : ""}" type="button">${name}</button>`;
  }).join("");

  box.onclick = function (event) {
    if (!event.target.classList.contains("filter")) return;
    document.querySelectorAll(".filter").forEach(function (button) {
      button.classList.remove("active");
    });
    event.target.classList.add("active");
    showExplore();
  };
  find("student-search").oninput = showExplore;
}

// Skill request CRUD
async function sendRequest(id) {
  let person = students.find(function (item) {
    return item.id === id;
  });
  if (!person) return;

  try {
    await api("/requests", "POST", {
      senderId: auth.currentUser.uid,
      senderName: user.name,
      receiverId: id,
      receiverName: person.name,
      skillOffered: user.skillsOffered[0] || "My skill",
      skillRequested: person.skillsOffered[0] || "Your skill"
    });
    showMessage("Request sent.");
  } catch (error) {
    showMessage(error.message);
  }
}

async function loadRequests() {
  try {
    let list = await api("/requests");
    received = list.filter(function (item) {
      return item.receiverId === auth.currentUser.uid;
    });
    sent = list.filter(function (item) {
      return item.senderId === auth.currentUser.uid;
    });
  } catch (error) {
    console.error(error);
    received = [];
    sent = [];
  }
  showRequests();
  showDashboard();
}

function showRequests() {
  let left = find("received-requests");
  let right = find("sent-requests");
  if (!left || !right) return;

  left.innerHTML = received.map(function (item) {
    return requestCard(item, true);
  }).join("") || "<p>No received requests.</p>";

  right.innerHTML = sent.map(function (item) {
    return requestCard(item, false);
  }).join("") || "<p>No sent requests.</p>";

  find("received-count").textContent =
    received.filter(function (item) { return item.status === "pending"; }).length;
  find("sent-count").textContent = sent.length;

  document.querySelectorAll("[data-status]").forEach(function (button) {
    button.onclick = async function () {
      try {
        await api("/requests/" + button.dataset.id, "PUT", {
          status: button.dataset.status
        });
        await loadRequests();
      } catch (error) {
        showMessage(error.message);
      }
    };
  });

  document.querySelectorAll("[data-delete]").forEach(function (button) {
    button.onclick = async function () {
      try {
        await api("/requests/" + button.dataset.delete, "DELETE");
        await loadRequests();
      } catch (error) {
        showMessage(error.message);
      }
    };
  });
}

function requestCard(item, isReceived) {
  let name = isReceived ? item.senderName : item.receiverName;
  let actions = "";

  if (isReceived && item.status === "pending") {
    actions = `
      <button data-status="accepted" data-id="${item.id}">Accept</button>
      <button data-status="rejected" data-id="${item.id}">Reject</button>`;
  } else if (!isReceived) {
    actions = `<button data-delete="${item.id}">Delete</button>`;
  }

  return `
    <article class="request-card">
      <strong>${escapeText(name)}</strong>
      <p>${escapeText(item.skillOffered)} ↔ ${escapeText(item.skillRequested)}</p>
      <p>Status: ${escapeText(item.status)}</p>
      ${actions}
    </article>`;
}

// Profile page
function showProfile() {
  let box = find("student-profile");
  if (!box) return;

  let id = new URLSearchParams(location.search).get("id");
  if (!id) id = user ? user.id : null;
  let person = students.find(function (item) { return item.id === id; });

  if (!person) {
    box.innerHTML = "<p>Profile not found.</p>";
    return;
  }

  let own = person.id === auth.currentUser.uid;
  let content = "";

  if (own) {
    content = `
      <form id="profile-form">
        <label>Name<input name="name" value="${escapeText(person.name)}" required></label>
        <label>College<input name="college" value="${escapeText(person.college || "")}"></label>
        <label>About<textarea name="bio">${escapeText(person.bio || "")}</textarea></label>
        <label>Teach (comma separated)<input name="teach" value="${(person.skillsOffered || []).join(", ")}"></label>
        <label>Learn (comma separated)<input name="learn" value="${(person.skillsWanted || []).join(", ")}"></label>
        <button type="submit">Save profile</button>
      </form>
      <p id="profile-message"></p>`;
  } else {
    content = `
      <p><b>College:</b> ${escapeText(person.college || "Student")}</p>
      <p><b>About:</b> ${escapeText(person.bio || "No details")}</p>
      <p><b>Can teach:</b> ${(person.skillsOffered || []).join(", ") || "None"}</p>
      <p><b>Wants:</b> ${(person.skillsWanted || []).join(", ") || "None"}</p>
      <button id="profile-request">Send request</button>`;
  }

  box.innerHTML = `
    <h1>${escapeText(person.name)}</h1>
    ${content}`;

  if (own) {
    find("profile-form").onsubmit = saveProfile;
  } else {
    find("profile-request").onclick = function () {
      sendRequest(person.id);
    };
  }
}

async function saveProfile(event) {
  event.preventDefault();
  let data = new FormData(event.target);
  let updates = {
    name: data.get("name").trim(),
    college: data.get("college").trim(),
    bio: data.get("bio").trim(),
    skillsOffered: skills(data.get("teach")),
    skillsWanted: skills(data.get("learn"))
  };

  try {
    user = await api("/users/" + user.id, "PUT", updates);
    user.id = user.uid;
    find("profile-message").textContent = "Profile saved.";
  } catch (error) {
    find("profile-message").textContent = error.message;
  }
}

// Dashboard
function showDashboard() {
  if (page !== "dashboard") return;

  if (find("welcome-heading")) {
    find("welcome-heading").textContent = "Welcome, " + (user.name || "Student");
  }
  if (find("dashboard-profile")) {
    find("dashboard-profile").innerHTML = `
      <h2>${escapeText(user.name)}</h2>
      <p>${escapeText(user.college || "Student")}</p>`;
  }

  find("teach-skills").innerHTML = (user.skillsOffered || []).join(", ") || "None";
  find("learn-skills").innerHTML = (user.skillsWanted || []).join(", ") || "None";

  let accepted = received.concat(sent).filter(function (item) {
    return item.status === "accepted";
  }).length;
  find("connection-count").textContent = accepted;

  let pending = received.filter(function (item) {
    return item.status === "pending";
  });
  find("dashboard-requests").innerHTML = pending.map(function (item) {
    return `<p>${escapeText(item.senderName)} wants to exchange skills.</p>`;
  }).join("") || "<p>No pending requests.</p>";
}

async function updateSkills(field, text) {
  let newList = skills(text);
  try {
    user = await api("/users/" + user.id, "PUT", { [field]: newList });
    user.id = user.uid;
    showDashboard();
  } catch (error) {
    showMessage(error.message);
  }
}

// Local JSON file handling
function setupFiles() {
  if (find("export-profile")) {
    find("export-profile").onclick = function () {
      let data = JSON.stringify({
        name: user.name,
        college: user.college,
        bio: user.bio,
        skillsOffered: user.skillsOffered,
        skillsWanted: user.skillsWanted
      }, null, 2);
      let link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([data]));
      link.download = "profile.json";
      link.click();
    };
  }

  if (find("import-profile")) {
    find("import-profile").onchange = function () {
      let file = this.files[0];
      if (!file) return;
      let reader = new FileReader();
      reader.onload = async function () {
        try {
          let data = JSON.parse(reader.result);
          await api("/users/" + user.id, "PUT", {
            name: data.name || "",
            college: data.college || "",
            bio: data.bio || "",
            skillsOffered: data.skillsOffered || [],
            skillsWanted: data.skillsWanted || []
          });
          showMessage("Profile imported.");
          location.reload();
        } catch (error) {
          showMessage("Could not read profile file.");
        }
      };
      reader.readAsText(file);
    };
  }

  if (find("cloud-upload")) {
    find("cloud-upload").onclick = async function () {
      let file = find("cloud-file").files[0];
      if (!file) return showMessage("Choose a file.");

      try {
        let fileRef = ref(storage, "files/" + auth.currentUser.uid + "/" + file.name);
        await uploadBytes(fileRef, file);
        let url = await getDownloadURL(fileRef);
        find("cloud-download").href = url;
        find("cloud-download").hidden = false;
        find("file-message").textContent = "File uploaded.";
      } catch (error) {
        find("file-message").textContent = "Cloud upload failed.";
      }
    };
  }

  if (find("delete-account")) {
    find("delete-account").onclick = async function () {
      if (!confirm("Delete account and requests?")) return;
      try {
        await api("/users/" + user.id, "DELETE");
        await signOut(auth);
        location.href = "index.html";
      } catch (error) {
        showMessage(error.message);
      }
    };
  }
}

// Three simple external APIs
async function setupApis() {
  try {
    let answer = await fetch("https://api.adviceslip.com/advice");
    let data = await answer.json();
    if (find("advice-result")) {
      find("advice-result").textContent = data.slip.advice;
    }
  } catch (error) {
    if (find("advice-result")) {
      find("advice-result").textContent = "Advice unavailable.";
    }
  }

  if (find("country-button")) {
    find("country-button").onclick = async function () {
      let name = find("country-name").value;
      try {
        let answer = await fetch(
          "https://restcountries.com/v3.1/name/" + encodeURIComponent(name)
        );
        let data = await answer.json();
        find("country-result").textContent =
          data[0].name.common + ", capital " +
          (data[0].capital ? data[0].capital[0] : "Unknown");
      } catch (error) {
        find("country-result").textContent = "Country not found.";
      }
    };
  }

  if (find("weather-button")) {
    find("weather-button").onclick = async function () {
      let city = find("city-name").value;
      try {
        let placeAnswer = await fetch(
          "https://geocoding-api.open-meteo.com/v1/search?name=" +
          encodeURIComponent(city) + "&count=1"
        );
        let placeData = await placeAnswer.json();
        let place = placeData.results[0];
        let weatherAnswer = await fetch(
          "https://api.open-meteo.com/v1/forecast?latitude=" +
          place.latitude + "&longitude=" + place.longitude +
          "&current=temperature_2m"
        );
        let weatherData = await weatherAnswer.json();
        find("weather-result").textContent =
          place.name + ": " + weatherData.current.temperature_2m + " C";
      } catch (error) {
        find("weather-result").textContent = "Weather not found.";
      }
    };
  }
}

// Forms
if (find("login-form")) {
  find("login-form").onsubmit = function (event) {
    event.preventDefault();
    login(event.target);
  };
}

if (find("signup-form")) {
  find("signup-form").onsubmit = function (event) {
    event.preventDefault();
    signup(event.target);
  };
}

if (find("add-teach-skill")) {
  find("add-teach-skill").onclick = async function () {
    let name = prompt("Skill to teach?");
    if (name) updateSkills("skillsOffered", (user.skillsOffered || []).concat(name).join(","));
  };
}

if (find("add-learn-skill")) {
  find("add-learn-skill").onclick = async function () {
    let name = prompt("Skill to learn?");
    if (name) updateSkills("skillsWanted", (user.skillsWanted || []).concat(name).join(","));
  };
}

// Start the app
showHeader();
showFooter();
makeFilters();
setupFiles();
setupApis();
showSetupStatus();

onAuthStateChanged(auth, async function (firebaseUser) {
  if (!firebaseUser) {
    user = null;
    if (["dashboard", "explore", "profile", "requests"].includes(page)) {
      location.href = "login.html";
    }
    showHeader();
    return;
  }

  user = {
    id: firebaseUser.uid,
    uid: firebaseUser.uid,
    name: firebaseUser.email,
    skillsOffered: [],
    skillsWanted: []
  };

  try {
    await loadUsers();
  } catch (error) {
    console.error(error);
  }

  showHeader();
  if (page === "explore") showExplore();
  if (page === "profile") showProfile();
  if (page === "dashboard" || page === "requests") {
    await loadRequests();
  }
});
