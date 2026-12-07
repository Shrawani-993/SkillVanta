import { auth, db, serverTimestamp } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import { doc, setDoc } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const toSkills = (value) =>
  String(value || "")
    .split(",")
    .map((skill) => skill.trim())
    .filter(Boolean)
    .slice(0, 12);

const showError = (element, error) => {
  console.error("Authentication failed:", error);
  element.textContent = error.code === "auth/email-already-in-use"
    ? "An account already exists for this email."
    : error.code === "auth/invalid-credential"
      ? "That email and password don't match. Please try again."
      : error.message || "Something went wrong. Please try again.";
  element.classList.remove("success");
};

const loginForm = document.getElementById("login-form");
if (loginForm) {
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = document.getElementById("login-message");
    const fields = new FormData(loginForm);
    try {
      await signInWithEmailAndPassword(
        auth,
        String(fields.get("email") || "").trim(),
        String(fields.get("password") || "")
      );
      message.textContent = "Login successful.";
      message.classList.add("success");
      location.href = "dashboard.html";
    } catch (error) {
      showError(message, error);
    }
  });
}

const signupForm = document.getElementById("signup-form");
if (signupForm) {
  signupForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = document.getElementById("signup-message");
    const fields = new FormData(signupForm);
    const name = String(fields.get("name") || "").trim();
    const email = String(fields.get("email") || "").trim();

    try {
      const credential = await createUserWithEmailAndPassword(
        auth,
        email,
        String(fields.get("password") || "")
      );
      const profileData = {
        name,
        college: String(fields.get("college") || "").trim(),
        skillsOffered: toSkills(fields.get("teaching")),
        skillsWanted: toSkills(fields.get("learning")),
        bio: ""
      };
      try {
        await setDoc(doc(db, "users", credential.user.uid), {
          ...profileData,
          email,
          createdAt: serverTimestamp()
        });
      } catch (firestoreError) {
        console.warn("Firestore profile write skipped:", firestoreError);
      }
      try {
        const token = await credential.user.getIdToken();
        await fetch(`/api/users/${encodeURIComponent(credential.user.uid)}`, {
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
      message.textContent = "Account created successfully.";
      message.classList.add("success");
      location.href = "dashboard.html";
    } catch (error) {
      showError(message, error);
    }
  });
}
