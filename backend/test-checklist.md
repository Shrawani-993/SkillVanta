# SkillVanta manual test checklist

Start the app with `npm start`, open http://localhost:5000, and use a test account.

- [ ] **Signup:** Create a new account with a name, email, college, and skills. The dashboard should open.
- [ ] **Login:** Sign out, then log in with the same email and password.
- [ ] **Logout:** Log out from the header and confirm the login page is shown.
- [ ] **Edit profile:** Open Profile, change name, college, or bio, save, and confirm it appears.
- [ ] **Add/remove skills:** Add teach or learn skills, then remove or replace them in Profile.
- [ ] **Explore search and filters:** Search for a name or skill. Test All, Programming, Web, Database, Design, and Other.
- [ ] **Send request:** Open another student and book a session with required date, time, mode, and skills.
- [ ] **Accept request:** In a second account, open Requests and accept a received request.
- [ ] **Reject request:** Reject another received request and confirm it stays visible with rejected status.
- [ ] **Cancel/delete request:** As the sender, cancel a pending request and confirm it is removed.
- [ ] **Book session:** Check that accepted sessions appear on the dashboard under Upcoming sessions.
- [ ] **JSON export/import:** Export the profile, edit or import the JSON file, and confirm fields update.
- [ ] **File upload:** Choose a file smaller than 5 MB and upload it. Confirm the download link appears.
- [ ] **Delete account:** Confirm Delete account removes the account and requests.
- [ ] **Wrong password:** Try to log in with the wrong password and confirm a plain, friendly error appears.
- [ ] **Empty fields:** Try signup, login, profile, or booking with required fields empty and confirm validation stops submission.
