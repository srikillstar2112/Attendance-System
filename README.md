# Facial Attendance System 🪪

A formal, **on-device** facial attendance register. Enrol members once, then mark
attendance by looking at the camera. Everything — face data and the log — stays in
your browser (localStorage). No server, no uploads.

> Reworked from the "Advanced Python 2 / Attendance with face" script, which had a
> hardcoded Mac path, crashed on faceless images, rewrote the whole spreadsheet on
> every mark, and could mark the same person repeatedly.

## Features
- 🧑‍💼 **Enrol members** with 3–5 face samples each (name + optional ID)
- 🎥 **Mark attendance** live — recognised members are logged automatically
- 🚫 **One mark per person per day** (no duplicates)
- 📋 **Register log** with date filter + search, and an **enrolled-members** manager
- ⬇️ **CSV export** of the register
- 🕒 Live clock, status toasts, formal institutional UI
- 🛡️ Robust handling: camera permission/absence, model-load failure, no face, unknown face

## Run
Browsers only allow the camera on `https://` or `localhost`, so serve the folder:
```bash
python -m http.server 8000
# open http://localhost:8000
```
First load downloads the recognition models (~a few MB) once from a CDN; after that it
works offline except for fonts.

## How it works
Uses [`@vladmandic/face-api`](https://github.com/vladmandic/face-api) (TensorFlow.js):
a tiny face detector + 68-point landmarks + a recognition net that turns each face into
a 128-dimension descriptor. Enrolment averages several descriptors per person; marking
attendance finds the closest match under a distance threshold.

## Appropriateness & privacy
- Biometric data is sensitive. This app keeps **all** face descriptors and logs in the
  browser's localStorage on this one device and never transmits them.
- Tune `MATCH_THRESHOLD` in `js/app.js` (lower = stricter) for your lighting/hardware.
- For a shared institutional deployment you'd add real accounts and a backing database;
  this version is deliberately self-contained.

## Tech
- Vanilla JS, face-api.js via CDN
- Fonts: Libre Baskerville (headings) + Public Sans (body)

## License
MIT
