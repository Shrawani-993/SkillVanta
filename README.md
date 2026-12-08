# SkillVanta

SkillVanta is a student peer-learning web application built with HTML, CSS, Vanilla JavaScript, Firebase Authentication, Express.js and Cloud Firestore.

Students can create profiles, add skills, search other students and send skill-exchange requests.

## Run locally

1. Enable Email/Password Authentication in Firebase.
2. Create a Cloud Firestore database.
3. Save a Firebase Admin private key locally as:

```text
backend/serviceAccountKey.json
```

Never commit this file.

4. Install dependencies and start the server:

```powershell
cd C:\SkillVanta
npm install
npm start
```

Open:

```text
http://localhost:5000
```

## Project structure

- `index.html`, `login.html`, `signup.html`, `dashboard.html`, `explore.html`, `profile.html`, `requests.html` - pages
- `style.css` - all website styles
- `app.js` - frontend JavaScript
- `firebase-config.js` - browser Firebase configuration
- `backend/server.js` - Express API and Firestore operations
- `package.json` - dependencies and start command
- `VIVA_NOTES.txt` - viva revision notes

## API routes

- `GET /api/users`
- `PUT /api/users/:id`
- `POST /api/requests`
- `GET /api/requests`
- `PUT /api/requests/:id`
- `DELETE /api/requests/:id`

## Firestore collections

`users` documents contain name, email, college, skillsOffered, skillsWanted, bio and createdAt.

`requests` documents contain senderId, senderName, receiverId, receiverName, skillOffered, skillRequested, status and timestamp.
