# Jaw Tracker for iPhone

The native iPhone version of Jaw Tracker, written in Swift with SwiftUI and Apple's ARKit face tracking.

## What it does

- Guides you through the routine: closed-mouth smile, smile with teeth, show teeth, pucker, jaw open, and jaw shift left then right. Each one is 10 holds of 5 seconds, 3 sets a day.
- Sees when you start a movement, runs the 5-second hold timer, and only starts the next rep after you've relaxed and started again.
- Shows a GitHub-style calendar: green when all sets are done that day, yellow when only some are.
- Measures jaw opening and side-to-side shift in millimetres on every hold and charts your best each day.

## How the measuring works

ARKit fits a 3D face mesh to your face many times a second. On iPhones with Face ID it uses the depth camera, so the mesh is at real-world scale. The app tracks the tip of your chin in a coordinate system that moves with your head:

- **Jaw opening** is how far the chin drops from your resting position (teeth together).
- **Side shift** is how far the chin moves left or right from rest.

Moving the phone or turning your head doesn't change the readings. The mesh comes from a face model rather than direct contact, and the chin moves a little more than your front teeth, so use the **ruler check** in Settings to match the opening to a ruler measurement. Trends over weeks are more reliable than any single reading. Jaw Tracker isn't a medical device.

Needs an iPhone with Face ID (iPhone X or newer), or another iPhone with an A12 chip or newer (without Face ID the scale is less accurate). iOS 17 or later.

## Building

There's no Xcode project file in the repo. [XcodeGen](https://github.com/yonaskolb/XcodeGen) generates it from `project.yml`:

```sh
cd ios
brew install xcodegen
xcodegen generate
open JawTracker.xcodeproj
```

You don't need a Mac for any of this. GitHub Actions builds and tests every push (`.github/workflows/ios.yml`) and uploads releases to TestFlight (`.github/workflows/testflight.yml`).

## Getting it on the App Store

Only the Apple account holder can do these steps:

1. **Join the Apple Developer Program** at <https://developer.apple.com/programs/enroll/> ($99/year). Approval can take a day or two.
2. **Create the app in App Store Connect** (<https://appstoreconnect.apple.com> → Apps → +). Use bundle ID `com.anthonytt.jawtracker`, or register a different one and set it as the `BUNDLE_ID` repository variable. If the bundle ID isn't in the list, add it first at developer.apple.com → Certificates, IDs & Profiles → Identifiers.
3. **Create an API key**: App Store Connect → Users and Access → Integrations → App Store Connect API → generate a key with the **Admin** role, then download the `.p8` file (you can only download it once).
4. **Add four repository secrets** under GitHub → Settings → Secrets and variables → Actions:
   - `APPLE_TEAM_ID`: from developer.apple.com → Membership details
   - `ASC_KEY_ID` and `ASC_ISSUER_ID`: shown on the API keys page
   - `ASC_KEY_P8`: the full text of the `.p8` file
5. **Run the upload**: GitHub → Actions → *Upload to TestFlight* → Run workflow. After Apple processes it, the build appears under TestFlight in App Store Connect.
6. **Test it on your phone**: install the TestFlight app, add yourself as an internal tester, and install Jaw Tracker.
7. **Submit for review**: fill in the App Store listing (screenshots, description, privacy answers: "Data not collected"), pick the build, and submit.

App Review looks closely at apps that take health measurements. The app describes its numbers as estimates and isn't a medical device, which keeps it in fitness/rehab territory, but the reviewer may still ask questions.

## Code

- `JawTracker/Model/Exercise.swift`: the exercises and what counts as "doing" each one
- `JawTracker/Model/RepCounter.swift`: the hold timer and rep state machine
- `JawTracker/Model/ProgressStore.swift`: settings and daily progress (JSON on the phone; same format as the web app's backups)
- `JawTracker/Model/SessionModel.swift`: runs an exercise session
- `JawTracker/Tracking/`: ARKit face tracking, mm measurement, sounds and haptics
- `JawTracker/Views/`: screens
- `JawTrackerTests/`: unit tests
