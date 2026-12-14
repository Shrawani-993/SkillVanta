# SkillVanta

A simple student skill-sharing project using HTML, CSS, JavaScript, Firebase, and Express.

## Beginner setup

1. Install Node.js from https://nodejs.org. Keep the normal recommended version.
2. Create a new Firebase project at https://console.firebase.google.com.
3. In **Project settings**, register a web app and copy its Firebase configuration values into `firebase-config.js`.
4. Open **Authentication > Sign-in method**, and enable **Email/Password**.
5. Open **Firestore Database**, choose **Create database**, and select a location.
6. Open **Storage**, choose **Get started**, and create a storage bucket.
7. Open **Project settings > Service accounts**, choose **Generate new private key**, and download the JSON file.
8. Rename the downloaded file to `serviceAccountKey.json` and put it in the `backend` folder. Do not share or upload this private file.
9. Open a terminal in the SkillVanta folder and run:

```powershell
npm install
npm start
```

10. Open http://localhost:5000 in a browser.
11. Before using the app, paste the rules below into the Firebase console.

## Firebase security rules

### Firestore

Open **Firestore Database > Rules**, replace the rules with the contents of `firestore.rules`, then click **Publish**.

### Storage

Open **Storage > Rules**, replace the rules with the contents of `storage.rules`, then click **Publish**.

The rules let users edit only their own profile, let only a request sender or receiver read a request, and let users upload only inside `files/<their uid>/`. Uploads are limited to 5 MB by the rules and the app.

## Other commands

```powershell
npm run check
npm start
```

## Main Files

- `index.html` - home page
- `login.html` - login
- `signup.html` - create account
- `dashboard.html` - profile and tools
- `explore.html` - search users
- `profile.html` - view or edit profile
- `requests.html` - accept or delete requests
- `app.js` - simple browser code
- `backend/server.js` - simple Express and Firebase API
- `style.css` - simple website design
- `PROJECT_REPORT.md` - report
