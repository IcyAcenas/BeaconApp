# Beacon

Beacon is a road safety map for Cagayan de Oro. People can sign in, report hazards, and check routes around reported incidents. Approved responders and administrators can manage incident reports.

The app uses Firebase Authentication for accounts and Cloud Firestore for shared reports and profiles. It also keeps a local copy of some data on each device.

## Reports, photos, and routes

- Reports need a new photo taken with the in-app camera. The form does not accept photos selected from Files or Gallery.
- Report details and locations can be shared through Firestore. Photos need Firebase Storage, which requires the Blaze plan. On Spark, reports can still be shared, but their photos stay on the device.
- Routes avoid active hazards within these distances: fires 150 m, floods 100 m, landslides 100 m, and accidents 60 m. A route may pass closer to a hazard when using these smaller buffers, so check the map and local conditions.

## Set up Firebase

The Firebase web app settings are in `script.js`. In Firebase Console:

1. Open **Authentication > Sign-in method** and enable Google and Email/Password. Beacon does not offer phone number sign-in. You can also turn off the Phone provider here if you no longer want SMS sign-in enabled in Firebase.
2. Under **Authentication > Settings > Authorized domains**, add `localhost` and `icyacenas.github.io`.
3. Create a Cloud Firestore database. Open **Firestore Database > Rules** and publish the rules below.

These rules let signed-in users read and create reports. Only approved responders and administrators can manage incidents. Admin records must be added by a Firebase project owner in the console.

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

### Optional photo storage

Firebase Storage requires the Blaze plan. The app can still share report details on Spark, but it cannot upload profile or report photos. Review Firebase's [Storage pricing FAQ](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024) before changing plans.

If you enable Storage, create a bucket and publish these rules under **Storage > Rules**:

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

### Set up the first administrator

1. Sign in to Beacon once.
2. In Firebase Console, open **Authentication > Users** and copy that account's UID.
3. In **Firestore Database > Data**, create a document in the `admins` collection. Use the UID as the document ID and add a Boolean field named `enabled` with the value `true`.

Only the project owner can add or remove admin records. An account must also have `responderApproved: true` to get responder access. A responder request can be sent from Settings and reviewed in **Admin Dashboard > Review Responder Requests**.

### Accounts and shared reports

Users can sign in with Google or email and password. Existing phone-only accounts will not be able to sign in through Beacon, so plan a migration first if anyone uses one.

All users who need to see the same reports must sign in to the same Firebase project. Once Firestore rules are published, reports should appear for other signed-in users.

Deleting an account requires a recent sign-in. Google users sign in again in a popup. Email users enter their password again. Disable or remove administrator access in Firestore before deleting an admin account.

Account deletion removes the user's profile and responder request, deletes their Firebase Authentication account, and removes their name from shared reports. Firebase Auth, Firestore, and Storage are separate services, so deletion is not one transaction. If a step fails, some cleanup may already have happened.

**Publishing these rules in Firebase Console changes the live app. Editing this README does not.**

## Run the web app locally

Use VS Code Live Server or run this command from the project folder:

```sh
python3 -m http.server 8000
```

Open the address shown by the server, usually `http://localhost:8000`. Do not open `index.html` directly as a `file://` page. Add `localhost` to Firebase's authorized domains.

## Build the Android app

The web app files are in the project root. The build script copies them into the generated `www/` folder. Cordova creates the Android project in `platforms/android/`. These generated folders are ignored by Git.

### First-time setup

You need Node.js 20.17 or newer, Android Studio with the Android SDK, JDK 17, and Gradle available on your command line.

In Firebase Console, add an Android app with this package name:

```text
com.icyacenas.beaconapp
```

Download its `google-services.json` into the project folder. The config check also expects an iOS Firebase app with the same app ID and its `GoogleService-Info.plist`, even if you only plan to build Android. Add that iOS app in Firebase Console and place the file in the project folder too. You do not need Xcode unless you plan to build the iOS app. Keep both files out of Git. The `.gitignore` file excludes them.

For Google sign-in:

1. Enable Google under **Authentication > Sign-in method**.
2. Copy the Web client ID from Google provider settings or from the OAuth client with `client_type: 3` in `google-services.json`.
3. Copy `cordova-auth-config.example.js` to `cordova-auth-config.js` and set the Web client ID there.
4. Add your Android signing SHA-1 in Firebase project settings. For a debug build, Android Studio can show it in the Gradle signing report.

Install the packages and add the Cordova platforms:

```sh
npm install
npm run cordova:platforms
```

### Build and run

To build the Android app:

```sh
npm run build:android
```

To build and run it on a connected phone or emulator:

```sh
npm run run:android
```

You can also open `platforms/android/` in Android Studio and press **Run**. On Android, Beacon opens the phone's camera app to take a new report photo. Allow camera access if the phone asks. Turn on Location and allow Beacon to use location for the current-location feature.

The debug APK is created here:

```text
platforms/android/app/build/outputs/apk/debug/app-debug.apk
```

Google sign-in uses the native Firebase plugin in the Android app. Email and password sign-in and Firestore data use the Firebase web SDK.

On a laptop, open the site over HTTPS or from `localhost` to use the camera. If you previously blocked camera access, allow it in the browser's site settings and reload the page.

### Optional iOS build

Building for iOS requires a Mac with Xcode installed. After setting up the iOS Firebase app and downloading `GoogleService-Info.plist`, run:

```sh
npm run build:ios
npm run run:ios
```
