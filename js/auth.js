import { auth, db, serverTimestamp } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { doc, setDoc } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

// Convert comma-separated skill text into a short list of skills.
function getSkillsFromText(value) {
  const text = String(value || "");
  const skillParts = text.split(",");
  const skills = [];

  for (const skillPart of skillParts) {
    const skill = skillPart.trim();

    if (skill) {
      skills.push(skill);
    }

    if (skills.length === 12) {
      break;
    }
  }

  return skills;
}

// Display a beginner-friendly authentication error in the form.
function showAuthenticationError(messageElement, error) {
  console.error("Authentication failed:", error);

  if (!messageElement) {
    return;
  }

  if (error.code === "auth/email-already-in-use") {
    messageElement.textContent = "An account already exists for this email.";
  } else if (error.code === "auth/invalid-credential") {
    messageElement.textContent =
      "That email and password don't match. Please try again.";
  } else if (error.message) {
    messageElement.textContent = error.message;
  } else {
    messageElement.textContent =
      "Something went wrong. Please try again.";
  }

  messageElement.classList.remove("success");
}

// Read form values and sign the student into Firebase.
async function handleLogin(loginForm) {
  const message = document.getElementById("login-message");
  const fields = new FormData(loginForm);
  const email = String(fields.get("email") || "").trim();
  const password = String(fields.get("password") || "");

  try {
    await signInWithEmailAndPassword(auth, email, password);

    if (message) {
      message.textContent = "Login successful.";
      message.classList.add("success");
    }

    location.href = "dashboard.html";
  } catch (error) {
    showAuthenticationError(message, error);
  }
}

// Save the new student's profile in Cloud Firestore.
async function saveUserProfile(userId, email, profileData) {
  try {
    await setDoc(doc(db, "users", userId), {
      name: profileData.name,
      email: email,
      college: profileData.college,
      skillsOffered: profileData.skillsOffered,
      skillsWanted: profileData.skillsWanted,
      bio: "",
      createdAt: serverTimestamp()
    });
  } catch (firestoreError) {
    console.warn("Firestore profile write skipped:", firestoreError);
  }
}

// Send the initial profile through the Express API, if the API is available.
async function syncProfileThroughApi(user, profileData) {
  try {
    const token = await user.getIdToken();

    await fetch(`/api/users/${encodeURIComponent(user.uid)}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(profileData)
    });
  } catch (apiError) {
    console.warn("API profile sync skipped:", apiError);
  }
}

// Read signup values, create the Firebase account and create the profile.
async function handleSignup(signupForm) {
  const message = document.getElementById("signup-message");
  const fields = new FormData(signupForm);
  const name = String(fields.get("name") || "").trim();
  const email = String(fields.get("email") || "").trim();
  const password = String(fields.get("password") || "");
  const college = String(fields.get("college") || "").trim();
  const skillsOffered = getSkillsFromText(fields.get("teaching"));
  const skillsWanted = getSkillsFromText(fields.get("learning"));

  const profileData = {
    name: name,
    college: college,
    skillsOffered: skillsOffered,
    skillsWanted: skillsWanted,
    bio: ""
  };

  try {
    const credential = await createUserWithEmailAndPassword(
      auth,
      email,
      password
    );

    await saveUserProfile(credential.user.uid, email, profileData);
    await syncProfileThroughApi(credential.user, profileData);

    if (message) {
      message.textContent = "Account created successfully.";
      message.classList.add("success");
    }

    location.href = "dashboard.html";
  } catch (error) {
    showAuthenticationError(message, error);
  }
}

// Listen for the login form submission.
const loginForm = document.getElementById("login-form");

if (loginForm) {
  loginForm.addEventListener("submit", async function submitLogin(event) {
    event.preventDefault();
    await handleLogin(loginForm);
  });
}

// Listen for the signup form submission.
const signupForm = document.getElementById("signup-form");

if (signupForm) {
  signupForm.addEventListener("submit", async function submitSignup(event) {
    event.preventDefault();
    await handleSignup(signupForm);
  });
}
