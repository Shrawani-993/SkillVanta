# SkillVanta Project Report

## Project Overview

SkillVanta is a peer-to-peer student skill-sharing web application built with HTML, CSS, modular JavaScript, Node.js (Express), and Firebase (Authentication, Cloud Firestore, and Cloud Storage). Students create profiles listing skills they can teach and skills they want to learn, search peers by category, and send or manage session booking requests.

## Professor Requirements Coverage

1. **Real Database Integration:** Uses Firebase Authentication and Cloud Firestore (`users` and `requests` collections) via the Firebase Web SDK (`firebase-config.js`) and Firebase Admin SDK (`backend/server.js`).
2. **Complete CRUD Operations:**
   - **Create / Insert:** Register user profile (`signup` -> Firestore `users/{uid}` / `POST /api/users/:id`) and book session request (`POST /api/requests`).
   - **Read / Search:** Explore and filter students (`GET /api/users`), view received/sent requests (`GET /api/requests`), and view upcoming accepted sessions on the dashboard.
   - **Update:** Edit profile and skills (`PUT /api/users/:id`) and accept or reject pending requests (`PUT /api/requests/:id`).
   - **Delete:** Cancel pending sent requests (`DELETE /api/requests/:id`) and delete user account + requests (`DELETE /api/users/:id`).
3. **Menu-Based Navigation:** Shared top header menu (`Home`, `Explore`, `Dashboard`, `Profile`, `Requests`, login/signup/logout) rendered across all pages.
4. **Minimum Three Levels of Navigation:**
   - Level 1: `index.html` (Home)
   - Level 2: `explore.html` / `dashboard.html` (breadcrumbs: `Home / Explore`, `Home / Dashboard`)
   - Level 3: `profile.html` / `requests.html` (breadcrumbs: `Home / Dashboard / Profile`, `Home / Dashboard / Requests`)
5. **More Than 20 Meaningful UI Controls:** Includes inputs, buttons, search bars, category filter buttons, dropdowns, modals, file pickers, and action links across login, signup, dashboard, explore, profile, and requests pages (35+ interactive controls total).
6. **File Handling (Local + Cloud):**
   - **Local JavaScript:** Export profile as `profile.json` (`Blob`) and import/validate JSON (`FileReader`).
   - **Cloud Storage:** Upload files (<= 5 MB) to `files/<uid>/<filename>` and generate download links via Firebase Storage.
7. **External API Integration (3 APIs):**
   - Advice Slip API (`https://api.adviceslip.com/advice`)
   - CountriesNow API (`https://countriesnow.space/api/v0.1/countries/capital`)
   - Open-Meteo Geocoding & Weather API (`geocoding-api.open-meteo.com` and `api.open-meteo.com`)
8. **Error Handling & Exception Management:** `try/catch` blocks across frontend and backend (`simple()` async error wrapper), Firebase Auth error mapping (`firebaseError()`), input validation, malformed JSON handling (`400`), auth guards (`401`/`403`), missing resource checks (`404`), duplicate request checks (`409`), and setup status checks (`503`).

## Database Collections & Security Rules

- `users/{userId}`: `name`, `college`, `bio`, `skillsOffered`, `skillsWanted`, `email`, `createdAt`.
- `requests/{requestId}`: `senderId`, `receiverId`, `senderName`, `receiverName`, `skillOffered`, `skillRequested`, `preferredDate`, `preferredTime`, `mode`, `message`, `status`, `timestamp`.
- `firestore.rules` & `storage.rules`: Restrict profile edits and Storage uploads (`files/{userId}/`, max 5 MB) to the owning user, and restrict request access to sender/receiver.

## Setup & Commands

1. Enable Firebase Email/Password Authentication, Cloud Firestore, and Cloud Storage.
2. Place your Firebase service account JSON at `backend/serviceAccountKey.json`.
3. Run `npm install`, `npm run check`, and `npm start`, then open `http://localhost:5000`.

## Errors Encountered, Solutions & Code Changes

| Error / Issue | Cause | Solution & Code Change |
| --- | --- | --- |
| Signup created Auth account without Firestore profile | `onAuthStateChanged` redirected to `dashboard.html` before `setDoc` finished | Added `signingUp` lock in `app.js` so redirect waits until profile save succeeds (or cleans up Auth user on failure) |
| Category filters (`Programming`, `Web`, `Database`, `Design`) returned 0 results | Filter checked literal word match (e.g., `"Python"` did not contain `"Programming"`) | Added `CATEGORY_KEYWORDS` and `matchesCategory()` in `app.js` plus `?category=` URL pre-selection from `index.html` |
| No link to open/edit own profile | Header and dashboard lacked links to `profile.html` | Added `Profile` nav link in `app.js` and **Edit profile** button in `dashboard.html` |
| Received request labels were backwards | `requestCard()` labeled `skillOffered` as "Skill I teach" for both sender and receiver | Updated `requestCard()` and dashboard upcoming sessions to show **They teach / You teach** based on user role |
| Dashboard showed `"Server did not return JSON"` on Live Server | Browser on port `5500` sent `/api` requests to Live Server instead of Express (`5000`) | Updated `apiUrl` in `app.js` to route non-`5000` ports to Express on port `5000` |
| Imported profile message disappeared immediately | `location.reload()` cleared `"Profile imported."` before the user could see it | Updated UI in place (`showHeader()`, `showDashboard()`) and validated JSON structure and `name` |
| Unstyled skill tags & hidden download button override | `app.js` missed `.skill-tag`/`.tag-list` classes and `.button` overrode `[hidden]` | Used shared `renderTags()` helper in `app.js` and added `[hidden] { display: none !important; }` in `style.css` |
| Weak server validation & missing `.env` / JSON parse error handling | `POST /api/users/:id` skipped field limits, `.env` vars were ignored, bad JSON returned HTML | Added `parseProfile()`, `.env` loading, JSON parse error handler, and chunked batch deletes in `backend/server.js` |
| Missing `serviceAccountKey.json` returned HTML/500 error | Express lacked a setup check | `/api/status` reports setup state (`200`), protected `/api/*` routes return JSON `503`, and `app.js` falls back to direct Firestore (`firestoreApi()`) |
| Country search returned `"Country not found."` for `india` | `restcountries.com/v3.1` endpoint was deprecated and returned `countries.version_deprecated` | Switched Country search in `app.js` to `countriesnow.space/api/v0.1/countries/capital` |
| Cloud file upload showed `"Cloud upload failed."` | Firebase Storage bucket was not enabled (`404 Not Found`) | Added Express `/api/files` upload/download fallback (<= 5 MB) in `backend/server.js` and `app.js` when Firebase Storage fails |

## Verification

- `npm run check`: Syntax validation for `app.js`, `firebase-config.js`, and `backend/server.js`.
- Express HTTP & route verification: Verified all 7 HTML pages + 3 static assets (`200`), unknown routes (`404`), `/api/status` (`200`), protected `/api/users` without key (`503`), and malformed JSON body (`400`).
- UI controls count & unit checks: Verified >20 meaningful UI controls across HTML pages and verified `matchesCategory()`, `parseSkills()`, `escapeText()`, and `todayIso()` helpers.
