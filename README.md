# BeaconApp

Beacon is a road safety map with Google sign-in, profile settings, hazard reports, camera photos, and incident triage. Firebase Authentication keeps the signed-in session. Firestore stores account profiles and shared hazard reports; Firebase Storage stores profile and report photos. Reports, profile settings, sample hazard status, and response history are also cached in browser local storage for the signed-in account.

## Firebase setup

The Firebase web app configuration is in `script.js`. In Firebase Console:

1. Enable Google, Phone, and Email/Password in **Authentication → Sign-in method**. For phone sign-in, allow the Philippines in the SMS region policy and set an SMS region policy that permits sending to your users.
2. Add `localhost` and `icyacenas.github.io` (the GitHub Pages hostname) under **Authentication → Settings → Authorized domains**.
3. Create a Cloud Firestore database and publish these rules. Admin records in `/admins/{uid}` are trusted only when added by a project owner in Firebase Console; client apps cannot create or edit them.

```text
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() {
      return request.auth != null;
    }
    function isAdmin() {
      return signedIn() &&
        exists(/databases/$(database)/documents/admins/$(request.auth.uid)) &&
        get(/databases/$(database)/documents/admins/$(request.auth.uid)).data.enabled == true;
    }
    function isResponder() {
      return signedIn() &&
        exists(/databases/$(database)/documents/users/$(request.auth.uid)) &&
        get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role == 'responder' &&
        get(/databases/$(database)/documents/users/$(request.auth.uid)).data.responderApproved == true;
    }
    function canManageIncidents() {
      return isAdmin() || isResponder();
    }
    match /admins/{uid} {
      allow read: if signedIn() && request.auth.uid == uid;
      allow write: if false;
    }
    match /users/{uid} {
      allow read: if signedIn() && (request.auth.uid == uid || isAdmin());
      allow create: if signedIn() && request.auth.uid == uid &&
        request.resource.data.role == 'regular' &&
        request.resource.data.responderApproved == false;
      allow update: if isAdmin() ||
        (signedIn() && request.auth.uid == uid &&
         !request.resource.data.diff(resource.data).affectedKeys()
           .hasAny(['role', 'responderApproved']));
      allow delete: if signedIn() && request.auth.uid == uid;
    }
    match /responderRequests/{uid} {
      allow read: if signedIn() && (request.auth.uid == uid || isAdmin());
      allow create: if signedIn() && request.auth.uid == uid &&
        request.resource.data.keys().hasOnly(['status', 'createdAt']) &&
        request.resource.data.status == 'pending';
      allow update: if
        (isAdmin() &&
         request.resource.data.diff(resource.data).affectedKeys()
           .hasOnly(['status', 'reviewedAt', 'reviewedBy']) &&
         request.resource.data.status in ['approved', 'rejected'] &&
         request.resource.data.reviewedBy == request.auth.uid) ||
        (signedIn() && request.auth.uid == uid &&
         resource.data.status == 'rejected' &&
         request.resource.data.diff(resource.data).affectedKeys()
           .hasOnly(['status', 'createdAt']) &&
         request.resource.data.status == 'pending');
      allow delete: if signedIn() && request.auth.uid == uid;
    }
    match /hazardReports/{reportId} {
      allow read: if signedIn();
      allow create: if signedIn() && (
        (!('isDefaultHazard' in request.resource.data) &&
         request.resource.data.reporterUid == request.auth.uid) ||
        (request.resource.data.isDefaultHazard == true && canManageIncidents())
      );
      allow update: if (canManageIncidents() &&
        request.resource.data.diff(resource.data).affectedKeys()
          .hasOnly(['status', 'resolvedAt', 'updatedAt', 'isHidden'])) ||
        (signedIn() && resource.data.reporterUid == request.auth.uid &&
         request.resource.data.diff(resource.data).affectedKeys()
           .hasOnly(['reporterUid', 'reporterName', 'reporterAvatar']) &&
         request.resource.data.reporterUid == '');
      allow delete: if false;
    }
  }
}
```

4. **Optional, and requires the Blaze plan:** create the Firebase Storage bucket and publish these rules:

```text
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /profilePhotos/{uid}/{fileName} {
      allow read: if request.auth != null;
      allow write: if request.auth != null && request.auth.uid == uid;
    }
    match /hazardPhotos/{uid}/{fileName} {
      allow read: if request.auth != null;
      allow write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

Only Firebase Console-designated admins can review responder requests or grant `responderApproved`. A responder role alone is not sufficient: the profile must also have `responderApproved: true`. Ordinary users can create profiles as regular users and submit a request, but cannot change either authorization field. The account deletion flow removes the profile and request, deletes the Firebase Authentication user, and anonymizes attribution on their shared reports.

To establish the first administrator, sign in once, copy the Firebase Authentication user UID from **Authentication → Users**, then create a document at `admins/{UID}` in **Firestore Data → Start collection** with `enabled: true`. The app reads that record to show admin tools; only the Firebase project owner can add, disable, or remove admins in the console. Legacy self-selected responder roles are not trusted unless `responderApproved` is also `true`, so those users can submit a fresh approval request.

Account deletion requires a recent sign-in. Google users reauthenticate in a popup, and email/password users re-enter their password. Phone users may need to sign out and sign back in immediately before retrying deletion. Admin accounts must first be disabled/removed from `/admins` by the Firebase project owner.

This workflow uses the Firebase client SDK and Security Rules; it does not add a Cloud Functions requirement. However, Firebase Storage now requires the Blaze pricing plan, including for default buckets. Since the app stores report and profile photos in Storage, photo uploads and related cleanup will fail while the project remains on Spark. See [Firebase's Storage pricing FAQ](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024). Because account deletion spans Firebase Auth, Firestore, and Storage, it is not one atomic transaction: if Auth rejects deletion after cloud cleanup, the app restores the profile where possible, but reports may already be anonymized.

**Publish these rules in Firebase Console → Firestore Database → Rules and Storage → Rules**; updating this README alone does not change the live Firebase project.

The app listens to the shared `hazardReports` collection in real time. Reports created by any signed-in account should appear in other signed-in accounts once the Firestore read rule above is published.

The sign-in screen offers Google, phone number, and email/password. Email users can log in or create a Firebase account. Phone numbers must include the country code (E.164 format, such as `+639123456789`); Firebase verifies the number by SMS and reCAPTCHA. Firebase Phone Auth does not support localhost as the app domain, so test it on the deployed authorized domain or configure Firebase test phone numbers for development. Enable Google, Phone, and Email/Password in Firebase Authentication before using these options.

## Run locally

Serve this folder with VS Code Live Server or `python3 -m http.server 8000`. Do not open `index.html` as a `file://` page. Local hosting is fine: the app still uses the shared Firebase Authentication, Firestore, and Storage project. Add `localhost` to Firebase Authentication's authorized domains.

To test approvals, sign in to a designated admin account in one browser profile and a different regular account in a private window or another browser. The regular account can submit **Request Responder Access** in Settings. The admin opens **Admin Dashboard → Review Responder Requests** and approves it; the requester receives responder access without changing their role locally. Verify that a regular account cannot update its own `role` or `responderApproved` fields in Firestore.

To test account deletion, use a throwaway non-admin account. Delete it from **Settings** and complete any reauthentication prompt. Then create/sign in with the same provider again (for email/password, choose **Create an account**). Firebase creates a fresh Authentication identity and Beacon starts it as a regular account; the old shared reports remain with anonymous attribution.

## Build as a Cordova app (Android and iOS)

The web app remains in the repository root. `npm run prepare:cordova` copies the app files into the generated `www/` folder and adds Cordova's native bridge scripts; generated native/build files are ignored by Git.

### One-time setup

1. Install Node.js 20.17 or newer. Android builds also need Android Studio's SDK and **JDK 17**. iOS builds require macOS with the full Xcode application installed and selected in `xcode-select`; Command Line Tools alone are not enough.
2. In Firebase Console, add two native apps to project `beacon-a6424`, both using the app ID `com.icyacenas.beaconapp`:
   - Android: download `google-services.json` into the repository root.
   - iOS: download `GoogleService-Info.plist` into the repository root.
   Keep both files out of source control; `.gitignore` already excludes them.
3. In **Authentication → Sign-in method**, enable Google and Phone. In Google provider setup, copy the **Web client ID** (or find the OAuth client with `client_type: 3` in `google-services.json`). Copy `cordova-auth-config.example.js` to `cordova-auth-config.js` and replace the placeholder with that Web client ID. This client ID is public app configuration, not a private key.
4. For Android Google sign-in, add the app's signing SHA-1 fingerprint in Firebase project settings. For local debug builds, Android Studio's Gradle signing report can show the debug SHA-1.
5. Install the project packages and add both native platforms. The setup command checks that both Firebase app config files and the Google Web client ID match before adding platforms:

   ```sh
   npm install
   npm run cordova:platforms
   ```

### Build and run

```sh
npm run build:android
npm run run:android
```

```sh
npm run build:ios
npm run run:ios
```

Android can run on an emulator or connected device. iOS requires Xcode and can run in its simulator; installing on a physical iPhone or publishing to the App Store additionally requires Apple signing/provisioning.

On Android, allow Beacon's location permission when prompted and make sure Location is enabled on the phone to use Current Location.

Google sign-in uses the native Firebase auth plugin in Cordova and passes its Google ID token to the Firebase web SDK used by Beacon. Phone sign-in uses native SMS verification and then completes sign-in with that same web SDK. Email/password and shared Firestore data continue to use the existing Firebase web SDK. In a normal browser, the existing popup/reCAPTCHA flows remain in use.

Firebase Storage is a separate billing limitation: Firebase currently requires the Blaze plan to access Storage buckets. The project may remain on Spark for Authentication and Firestore, but report/profile photo uploads will not work there. Moving to Cordova does not remove that requirement.
