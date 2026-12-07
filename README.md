<<<<<<< HEAD
# SkillVanta

SkillVanta is a responsive, browser-based peer-learning platform for students who want to exchange skills without money. A student can create a profile, list skills they can teach and skills they want to learn, discover other students, send exchange requests, and accept or reject requests.

SkillVanta is a static frontend with an Express API. Firebase Authentication handles accounts, and the API uses Firebase Admin SDK to access Cloud Firestore. Serve the frontend over HTTP (not `file://`) so the browser can load Firebase ES modules.

## Features

- Responsive landing page with project introduction and skill categories
- Account signup and login
- Student profile creation
- Editable teaching and learning skill lists
- Student search and category filtering
- Individual student profile pages
- Complementary-skill recommendations
- Incoming and outgoing exchange requests
- Accepted, pending, and rejected request statuses
- Dashboard activity summary

## Project Structure

```text
SkillSwap/
|-- index.html          # Landing page
|-- explore.html        # Student directory and search
|-- profile.html        # Individual student profile
|-- dashboard.html      # Logged-in student dashboard
|-- requests.html       # Incoming and outgoing exchange requests
|-- login.html          # Login page
|-- signup.html         # Account registration page
|-- css/
|   `-- style.css       # Shared responsive styles
|-- js/
|   |-- main.js         # Auth guard, API client, profile loading, navigation, and footer
|   |-- auth.js         # Signup and login behavior
|   |-- dashboard.js    # Dashboard metrics and request management
|   `-- matching.js     # Search, profiles, and swap request creation
|-- backend/
|   |-- package.json    # Express API dependencies and start script
|   `-- server.js       # Authenticated Firestore API
|-- .gitignore          # Excludes local Admin credentials and dependencies
|-- .vscode/
|   `-- launch.json     # VS Code localhost Chrome launch configuration
`-- README.md
```

## Frontend Architecture

The application uses plain HTML, CSS, and JavaScript without a framework or build step.

### Pages

| Page | Responsibility |
|---|---|
| `index.html` | Public landing page and product overview |
| `signup.html` | Create a student account and initial profile |
| `login.html` | Authenticate with Firebase Authentication |
| `dashboard.html` | Show profile, skills, recommendations, and pending activity |
| `explore.html` | Search, filter, and browse student profiles (sign-in required) |
| `profile.html` | View a student's profile or edit your own (sign-in required) |
| `requests.html` | Review received and sent skill exchange requests |

### Shared JavaScript

- `js/main.js` initializes shared UI helpers, the auth guard, authenticated API requests, profile loading, and profile updates.
- `js/auth.js` handles Firebase signup and login.
- `js/dashboard.js` loads requests from the API and handles status changes and deletion.
- `js/matching.js` loads profiles from the API and creates skill-swap requests.
- `backend/server.js` verifies Firebase ID tokens and reads/writes Firestore through Firebase Admin.
- `css/style.css` contains the shared layout, component, form, and responsive styles.

## Backend

Firebase Authentication manages credentials; passwords are not stored by the application. Signup creates the initial `users` document with the Firebase client SDK. Subsequent profile reads/updates and request operations use the Express API, which accesses the Firestore `users` and `requests` collections through Firebase Admin SDK. API calls include the signed-in user's Firebase ID token.

### Setup

1. In the Firebase console, enable **Email/Password** under Authentication providers.
2. Create a Cloud Firestore database.
3. Verify that `js/firebase-config.js` is configured for the same Firebase project.
4. Create a Firebase Admin service-account key and save it locally as `backend/serviceAccountKey.json`. This file is excluded by `.gitignore`; never commit or share it.
5. Install Node.js 18 or newer, then install and start the API:

   ```powershell
   cd C:\SkillVanta\backend
   npm install
   npm start
   ```

   The API listens on `http://localhost:5000` by default.
6. Serve the frontend from the project root using one of the options in [Running the Project](#running-the-project).

The API verifies Firebase ID tokens and restricts profile updates to the profile owner, request responses to the recipient, and request deletion to a participant. Its `GET /api/requests` returns requests involving the authenticated user rather than exposing every user's requests. Admin SDK access bypasses Firestore Security Rules, so keep the service-account key private and preserve these API authorization checks.

Because signup writes the initial profile from the browser, Firestore Security Rules must also allow an authenticated user to create only their own `users/{uid}` document.

### API Routes

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/users` | List profiles for the signed-in directory |
| `PUT` | `/api/users/:id` | Update the signed-in user's profile |
| `POST` | `/api/requests` | Create a pending swap request |
| `GET` | `/api/requests` | List requests involving the signed-in user |
| `PUT` | `/api/requests/:id` | Accept or reject an incoming request |
| `DELETE` | `/api/requests/:id` | Delete a request involving the signed-in user |

## Database and Data Storage

The Firebase web project configuration is in `js/firebase-config.js`. User documents are stored under their Firebase Auth UID.

### User Document

The Firebase Authentication UID is the Firestore document ID (it is not duplicated as a field).

```json
{
  "name": "Jamie Morgan",
  "email": "jamie@college.edu",
  "college": "Eastlake University",
  "skillsOffered": ["Python", "HTML"],
  "skillsWanted": ["Java", "UI/UX"],
  "bio": "A short student biography",
  "createdAt": "Firestore timestamp"
}
```

### Exchange Request Object

Requests use an auto-generated Firestore document ID. The ID is not a field in the document.

```json
{
  "senderId": "firebase-sender-uid",
  "senderName": "Jamie Morgan",
  "receiverId": "firebase-recipient-uid",
  "receiverName": "Alex Student",
  "skillOffered": "Python",
  "skillRequested": "Figma",
  "status": "pending",
  "timestamp": "Firestore timestamp"
}
```

Request statuses are `pending`, `accepted`, or `rejected`.

## System Architecture

### Current Architecture

```text
+-------------------------------+
| Browser                       |
|                               |
| index.html / auth / dashboard |
| explore.html / profile pages  |
| requests.html                 |
|                               |
| CSS + vanilla JavaScript      |
|                               |
| Firebase Authentication       |
| Cloud Firestore               |
| users / profiles / requests   |
+-------------------------------+
```

The browser renders the UI, Firebase Authentication identifies users, and the Express API mediates Firestore access.

### Main Data Flow

1. Firebase Authentication signs the user in and protects private pages.
2. `main.js` loads profiles from the Express API and renders navigation.
3. Profile and dashboard controls update the user's Firestore profile.
4. `matching.js` searches profiles and creates exchange requests.
5. `dashboard.js` loads requests from the API and handles status updates and deletion.

### Matching Logic

The dashboard calculates recommendations by:

1. Taking the current user's `skillsWanted` array.
2. Comparing each other student's `skillsOffered` array.
3. Counting matching skill names.
4. Sorting by match count and showing the top three.

Student search checks names, colleges, biographies, teaching skills, and learning skills. Category filtering is applied before text search.

## Running the Project

The frontend has no build step. Install the backend dependencies as described in [Setup](#setup).

### Option 1: VS Code

1. Open the project folder in VS Code.
2. Start a local static server on port `8080`.
3. Open `http://localhost:8080`.

The included [.vscode/launch.json](.vscode/launch.json) configuration launches Chrome against that URL.

### Option 2: Python

```powershell
cd C:\SkillVanta
python -m http.server 8080
```

Open `http://localhost:8080`.

### Option 3: Node.js

```powershell
cd C:\SkillVanta
npx serve .
```

Then open the URL printed by `serve`.

## Managing Firebase Data

Manage Firebase Authentication users and Firestore documents from the Firebase console. The application does not seed demo profiles. Keep `backend/serviceAccountKey.json` private and out of version control.

## Browser Compatibility

The frontend uses standard HTML, CSS, JavaScript, Firebase Auth ES modules, `fetch`, `URLSearchParams`, and `FormData`. The backend uses Express and Firebase Admin SDK. The application is intended for modern desktop and mobile browsers.
=======
# SkillVanta
>>>>>>> ab69a59de3e2fb0a7a3a12e579549bd8a02c2ec5
