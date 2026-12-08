# SkillVanta Project Report

## Project

SkillVanta is a simple website where students can create a profile, search skills and exchange skill requests.

## Features

- Real Firebase database
- Create, read, search, update and delete
- Header menu and breadcrumb navigation
- JSON file download and upload
- Firebase cloud file upload and download
- Advice, country and weather APIs
- Basic error messages

## Database

The `users` collection stores student profiles.

The `requests` collection stores sent requests, received requests and request status.

## Setup

1. Enable Firebase Email/Password login.
2. Create Firestore.
3. Enable Firebase Storage.
4. Add `backend/serviceAccountKey.json`.
5. Run `npm install`.
6. Run `npm start`.

## Storage Rule

```text
allow read, write:
  if request.auth != null &&
     request.auth.uid == uid;
```

## Errors Fixed

| Problem | Simple solution |
| --- | --- |
| Missing login key | Show a clear missing-key error |
| Wrong login token | Return HTTP 401 |
| User edits another profile | Check the Firebase user ID |
| Invalid JSON file | Show "Could not read profile file" |
| API fails | Show a clear error message |
| Cloud upload fails | Show "Cloud upload failed" |
| Page not found | Return HTTP 404 |
| Dashboard showed "Unexpected end of JSON input" | The browser was served from Live Server port 5500 and its `/api` request went to the wrong server | API URL now sends requests to Express at port 5000 when the page uses Live Server |
| API setup message appeared in JSON format | Firebase Admin private key was not present | Express returns HTTP 503 and a clear setup message instead of a page response |

## Testing

Tested on 8 December 2026:

- JavaScript syntax check
- All HTML pages and assets returned HTTP 200
- Unknown pages returned HTTP 404
- Public `/api/status` returned HTTP 200 with setup state
- Protected API returned HTTP 503 with a clear setup message when the private key was missing
- Advice Slip, country and weather APIs returned HTTP 200
- Firebase CRUD, Storage and account deletion require the private key and Firebase rules
If the key is missing, static pages still open, and API calls show a clear setup error.
