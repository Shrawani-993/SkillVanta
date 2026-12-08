import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  getFirestore,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyABhXcQWsgLNtDw-MvoRI9A9ON80vWL02Q",
  authDomain: "skillvanta-253c8.firebaseapp.com",
  projectId: "skillvanta-253c8",
  storageBucket: "skillvanta-253c8.firebasestorage.app",
  messagingSenderId: "593454986050",
  appId: "1:593454986050:web:29e1c8a573a2afdc3b8edb",
  measurementId: "G-BFP6HDB5HF",
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
export { serverTimestamp };
