# Facial Attendance System — Production Specification

**Repository:** `srikillstar2112/Attendance-System`
**Type:** Client-side web app (no backend) · **Origin:** reworked from the *Advanced Python 2 / Attendance-with-face* project
**Status:** Functional prototype; runs over `localhost`, needs a webcam + first-load model download. This document defines production-readiness and the exact work to get there.

---

## 1. Objective

A formal, **on-device facial attendance register**: enrol members from webcam samples, then recognise and mark them present — one mark per person per day — with a searchable log, all without any face data leaving the browser. "Done" means an institution can run it reliably on one machine at a door/desk, trust the records, and export them, with a privacy posture that stands up to scrutiny.

### Success criteria
- Enrol → recognise → mark works end-to-end with ≥ 95% correct marks in good lighting.
- No duplicate marks for the same person on the same day.
- Models load reliably (offline-capable); clear failure messaging otherwise.
- Register exports to CSV and round-trips (enrolments can be backed up/restored).

---

## 2. Users & use cases

| User | Use case |
|------|----------|
| Teacher / front-desk | Enrol a class/team once; mark attendance daily from the camera. |
| Admin | Search/filter the register by name and date; export CSV for records. |
| Learner (this project's angle) | Study face embeddings + matching thresholds. |

Primary flow: **Enrol member** (3–5 samples) → **Mark attendance** (start camera, auto-recognise, auto-mark once/day) → **Register log** (search, date filter, export).

---

## 3. User preferences (captured from this engagement)

- **Formal / institutional tone** (this is the "clinic-style" app) — navy + paper, **Libre Baskerville + Public Sans** (distinct to this project).
- Handle every error; no silent failures.
- On-device, privacy-first — "no data leaves this computer" is a headline promise.
- Own repo; push to GitHub + local. *(Note: this repo is currently **public** — confirm that's intended given it handles biometric concepts.)*

---

## 4. Current state

**Built:** face-api.js recognition; enrol with 3–5 samples per member; mark attendance with **per-day de-dup**; register log with search + date filter + CSV export; enrolled-member management. All data in `localStorage`. Formal masthead UI with live clock; recognises and logs locally.

**Known limitations:**
- **Models load from a CDN** → first load needs internet; a blocked/again-down CDN shows the (correctly handled) "could not load library" error and the app can't recognise.
- `localStorage` caps storage (~5–10 MB) → limited enrolments and sample history.
- No liveness/anti-spoofing — a photo of a face can be recognised.
- No enrolment backup/restore/export; clearing the browser wipes everyone.
- No multi-device sync (single machine only).
- Accessibility and formal audit trail (who marked, immutable log) not yet addressed.

---

## 5. Requirements

### Functional
- FR1 Enrol a member from webcam samples; store a face descriptor + name.
- FR2 Recognise enrolled members from the live camera and mark present.
- FR3 Exactly one mark per member per calendar day.
- FR4 Register log: search by name, filter by date, export CSV.
- FR5 Manage (view/remove) enrolled members.
- FR6 (Roadmap) Export/import the full enrolment set (backup/restore).

### Non-functional
- NFR1 All face processing on-device; no uploads.
- NFR2 Offline-capable after first load (local models).
- NFR3 HTTPS-only (camera); clear insecure-context messaging.
- NFR4 Data-retention + consent notice appropriate to biometric data.
- NFR5 WCAG 2.1 AA; keyboard operable.

---

## 6. Improvements to reach production (prioritised)

### P0 — Reliability & data safety
1. **Vendor face-api.js + the model weights locally** (serve from the repo). Removes the CDN dependency, enables offline, and eliminates the "models failed to load" failure in restricted networks.
2. **Move storage to IndexedDB** — far larger quota; store descriptors + metadata; keeps many members and more samples per member (better accuracy).
3. **Enrolment backup/restore** — export all enrolments + register to a JSON/CSV bundle and re-import; protects against browser-data loss.
4. **HTTPS/served-context guard** and the full camera error matrix (denied / none / in-use / model-fail with Retry / no face).

### P1 — Integrity & privacy
5. **Anti-spoofing note + optional liveness** — at minimum document the photo-attack limitation; optionally add a simple blink/motion liveness check before marking.
6. **Consent + retention** — a first-run consent screen, a configurable retention window, and a "delete all biometric data" button.
7. **Audit trail** — append-only register with timestamp + method; prevent silent edits.

### P2 — Scale & polish
8. **Confidence threshold control** + a "match confidence" read-out per recognition.
9. **Accessibility pass** (ARIA, keyboard, contrast).
10. **Optional backend** (out of scope for the static build) for multi-device/shared register — documented as a future architecture.

---

## 7. Implementation details

- **Local models:** add `models/` (face-api.js `ssd_mobilenetv1` or `tiny_face_detector` + `face_recognition` + `face_landmark_68` weights) and point `faceapi.nets.*.loadFromUri('models')`; bundle `face-api.min.js` under `vendor/`.
- **IndexedDB:** stores `members {id, name, descriptors[], createdAt}` and `attendance {date, memberId, ts}` with a unique index on `(date, memberId)` to enforce FR3.
- **Backup:** serialise descriptors (Float32 → array) to JSON; import validates shape before load.
- **Camera errors:** map `getUserMedia` `DOMException.name` to specific messages; `isSecureContext` guard at boot.
- **Liveness (optional):** reuse an EAR/landmark blink check (shared with BlinkWell's approach) as a pre-mark gate.

## 8. Deployment

- **Host:** static host with HTTPS — **GitHub Pages / Netlify / Vercel** (HTTPS mandatory for camera).
- **Build:** none (static); optional minify.
- **CI:** GitHub Action to deploy `main` + lint; verify models are present.
- **Visibility:** decide public vs private repo given the biometric subject; recommend **private** unless it's a portfolio showcase with only synthetic data.

## 9. Testing

- Unit-test the per-day de-dup rule and the descriptor-match threshold with fixed descriptors.
- Manual: enrol 3 people, verify correct marks, verify no double-mark same day, verify CSV export matches the log.
- Error paths: deny camera, offline first-load (should fail clearly, or succeed with local models after P0).

## 10. Risks / open questions

- Biometric data = privacy-sensitive even on-device; the consent/retention work is not optional for real use.
- Photo-spoofing until liveness is added — must be documented.
- face-api.js is community-maintained; pin a known-good version when vendoring.

---
*Spec authored for the Attendance-System repo. Reflects the user's preferences (formal tone, privacy-first) and the improvements flagged during review.*
