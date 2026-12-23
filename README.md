# Jaw Tracker

A phone web app that uses the front camera to coach jaw-surgery rehab exercises: it sees when you start each movement, times a 5-second hold, counts reps, keeps a GitHub-style calendar of your daily sets, and tracks your jaw opening and side-to-side range of motion in millimetres.

Everything runs in the browser on your phone. No account, no server, and no video ever leaves the device.

## The routine

Each set is 10 holds of 5 seconds for each exercise, 3 sets a day:

1. Closed-mouth smile
2. Smile with teeth
3. Show teeth
4. Pucker
5. Jaw open (measured in mm)
6. Jaw shift left, then right, back to back (measured in mm). One rep is a left hold followed by a right hold.

Hold time, reps per set and sets per day can be changed in Settings.

## How it works

1. Tap **Start set** for a guided run through every exercise, or tap one exercise to do just that one.
2. Prop the phone up so your whole face is in view. For the jaw exercises, rest with your teeth together for a second first so the app learns your resting position. Your lips don't have to meet and your jaw doesn't have to sit in the middle; just keep still. **Re-zero jaw** learns it again.
3. Start the movement. Once it is detected the ring starts counting down 5 seconds. Keep holding until it beeps.
4. Relax. The next rep only starts after you've let go and started the movement again. If you let go early the hold doesn't count (short wobbles under half a second are forgiven).

A hold only counts while your whole face is on screen and your head stays facing the camera. The app pauses and tells you when part of your face is cut off, or when you turn or tilt your head during a jaw exercise. Holds start from small movements (roughly 5–7 mm of opening, 2–3 mm of side shift, lips parted about 3.5 mm for show teeth), so they work early in recovery.

The bar under the camera shows how strongly the movement is detected, and the tick mark is where a hold starts. If holds don't start easily (or start too easily), adjust **Detection sensitivity** in Settings. Adding `#debug` to the URL shows the raw numbers.

### The calendar

- Green: you did all your sets that day (every exercise, 3 × 10 holds).
- Yellow: you did some, but not all (for example 2 of 3 sets).
- Grey: nothing that day.

A set only counts as complete when every exercise in it is done. Tap a day to see the reps per exercise and that day's best measurements.

## How accurate are the millimetres?

The app uses [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) to find 478 points on your face. Distances are measured relative to the distance between your pupils, so moving closer to or further from the camera doesn't change the reading, and then converted to mm:

- **Scale.** By default your pupil distance is estimated from the size of your iris (the human iris is about 11.7 mm across, ±0.5 mm). For better accuracy, enter your PD from a glasses prescription in Settings.
- **Jaw opening** is how far your chin drops from its resting position. The chin moves a bit further than your front teeth, so this can read a few mm higher than a ruler between the teeth. Use the **ruler check** in Settings to scale it to match a real measurement.
  Chin movement without the lips parting is ignored, so camera angle isn't mistaken for opening.
- **Side shift** is how far your chin moves sideways from its resting position, measured along the line between your eyes, with the movement caused by your lips or a small head turn taken out. Shifts of about 2 mm are close to the smallest movement the camera can tell apart from noise, so an occasional miss or false hold is still possible there.

- **Sideways drift while opening** is how far your chin moves to each side on the way down. It is noted after every jaw-open hold and charted under Progress. In test photos a straight opening read up to about 4 mm off, so anything under 5 mm is reported as no clear drift. It follows the jaw's path; it can't see how your teeth meet.

Expect roughly ±2–3 mm on any single reading. The trend over days and weeks is much more reliable than any one number, so face the camera the same way each time, in decent light, without turning your head. This is not a medical device, so use your surgeon's measurements as the reference.

## Install on your phone

Open the app's GitHub Pages address in Safari (iPhone) or Chrome (Android), then:

- iPhone: Share → **Add to Home Screen**
- Android: menu → **Install app** / **Add to Home screen**

After the first load it also works offline.

Your progress is stored in that browser on that phone. Use **Export backup** in Settings now and then, and **Import backup** to move to a new phone.

## Hosting on GitHub Pages

Repository **Settings → Pages → Build and deployment**: Source *Deploy from a branch*, branch `main`, folder `/ (root)`. The app will be at `https://<your-user>.github.io/jaw-movement-tracker-app/`.

## Development

No build step. Serve the folder over HTTP (the camera needs `localhost` or HTTPS):

```sh
npm start        # http://localhost:8080
npm test         # rep counter, progress and tracking tests
```

- `js/exercises.js`: exercise definitions and the hold/rep state machine
- `js/tracker.js`: camera, face tracking, and the mm measurements
- `js/drift.js`: sideways drift of the jaw while it opens
- `js/store.js`: settings and daily progress (localStorage)
- `js/charts.js`: calendar and range-of-motion charts
- `js/app.js`: screens and wiring
- `vendor/mediapipe/`: MediaPipe Tasks Vision 0.10.14 and the face landmarker model (Apache 2.0), bundled so the app works offline
