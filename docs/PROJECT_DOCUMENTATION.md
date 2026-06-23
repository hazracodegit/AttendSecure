# AttendSecure Project Documentation

## Project Abstract

AttendSecure is a college attendance management system that uses dynamic QR codes and live location verification to reduce proxy attendance. Admin users manage departments, sections, faculty, students, subjects, assignments, analytics, reports, and audit logs. Faculty users create attendance sessions, generate short-lived QR codes, set classroom geofences, monitor live attendance, and edit attendance when required. Student users scan QR codes, share GPS location through the browser, mark attendance once per session, and view subject-wise attendance history.

## Folder Structure

```text
config/                 SQLite connection helper
database/               Schema bootstrap and seed data
docs/                   Project documentation and diagrams
public/                 HTML, CSS, and vanilla JavaScript frontend
src/middleware/         Role-based auth middleware
src/routes/             REST API route modules
src/services/           QR, JWT, geolocation, and notification services
server.js               Express, Socket.IO, security middleware, startup
```

## Installation Guide

```bash
npm install
copy .env.example .env
npm run db:init
npm run db:seed
npm start
```

Open `http://localhost:3000`.

Demo password for all seeded users: `AttendSecure@123`.

## Testing Instructions

1. Login as admin and confirm departments, sections, students, faculty, and subjects load from SQLite.
2. Login as faculty, create a session plan, use section coordinates or capture room location, then start the session.
3. Generate or view the QR code.
4. Login as student, open Scan QR, scan or paste the token, allow location permission, and mark attendance.
5. Try marking attendance again for the same session; it must be blocked.
6. Try a location outside the radius; it must be blocked and logged.
7. End the session as faculty and verify reports update.
8. In admin, check Reports and Logs, then export CSV.

## API Documentation

Authentication:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/api/auth/login` | Login with email, password, role. Returns session cookie and JWT. |
| POST | `/api/auth/logout` | Destroy session. |
| GET | `/api/auth/me` | Return current user. |
| POST | `/api/auth/forgot-password` | Save reset request response. |

Master Data:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/meta/master-data` | Central source for departments, sections, subjects, faculty, and student lists used by dropdowns and filters. |

Admin:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/admin/summary` | Dashboard analytics. |
| GET | `/api/admin/master-data` | Departments, sections, subjects, faculty, students. |
| POST | `/api/admin/departments` | Create department. |
| POST | `/api/admin/sections` | Create section and geofence. |
| POST | `/api/admin/users/student` | Create student. |
| POST | `/api/admin/users/faculty` | Create faculty. |
| POST | `/api/admin/subjects` | Create subject. |
| PUT | `/api/admin/subjects/:id` | Edit subject. |
| DELETE | `/api/admin/subjects/:id` | Delete subject when unused. |
| POST | `/api/admin/assignments` | Assign subject to faculty. |
| GET | `/api/admin/assignments` | List assignments. |
| DELETE | `/api/admin/assignments/:id` | Remove assignment. |
| GET | `/api/admin/reports` | Daily, monthly, department, subject, faculty, student reports. |
| GET | `/api/admin/attendance/logs` | Attendance audit logs. |
| GET | `/api/admin/qr/logs` | QR token audit logs. |

Faculty:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/faculty/session-context` | Data for session creation dropdowns. |
| GET | `/api/faculty/session-plans` | Saved session templates. |
| POST | `/api/faculty/session-plans` | Create session plan. |
| POST | `/api/faculty/session-plans/:id/start` | Start session and create QR token. |
| GET | `/api/faculty/sessions/:id/qr` | Generate current QR image. |
| POST | `/api/faculty/sessions/:id/refresh-qr` | Rotate QR token. |
| GET | `/api/faculty/sessions/:id/status` | Live attendance list. |
| POST | `/api/faculty/sessions/:id/manual` | Edit attendance manually. |
| POST | `/api/faculty/sessions/:id/end` | Close session. |
| GET | `/api/faculty/reports` | Faculty reports. |

Student:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/student/dashboard` | Profile, history, percentages. |
| POST | `/api/student/mark-attendance` | Verify QR, geofence, duplicate rules, then mark attendance. |
| PUT | `/api/student/profile` | Update profile. |

## Database Schema

Main tables:

| Table | Purpose |
| --- | --- |
| `users` | Login, role, hashed password, active status. |
| `admins` | Admin profile data. |
| `departments` | Department code/name and active status. |
| `sections` | Year, section, classroom, latitude, longitude, radius. |
| `students` | Student profile, roll number, section. |
| `faculty` | Faculty profile and department. |
| `subjects` | Department subjects by semester. |
| `faculty_subject_assignments` | Faculty-subject-section mapping. |
| `session_plans` | Saved faculty session templates. |
| `attendance_sessions` | Live or ended attendance sessions. |
| `attendance_records` | One attendance mark per student per session. |
| `attendance_logs` | QR/location success and failure audit entries. |
| `qr_tokens` | Hashed QR token audit records and revocation state. |
| `geolocation_logs` | Location attempt details. |
| `notification_logs` | Email/WhatsApp notification audit records. |
| `system_settings` | QR validity, threshold, notification settings. |

## ER Diagram

```mermaid
erDiagram
  users ||--o| admins : has
  users ||--o| faculty : has
  users ||--o| students : has
  departments ||--o{ sections : contains
  departments ||--o{ subjects : offers
  departments ||--o{ faculty : employs
  sections ||--o{ students : enrolls
  faculty ||--o{ faculty_subject_assignments : owns
  subjects ||--o{ faculty_subject_assignments : assigned
  sections ||--o{ faculty_subject_assignments : assigned
  faculty ||--o{ attendance_sessions : creates
  sections ||--o{ attendance_sessions : hosts
  subjects ||--o{ attendance_sessions : covers
  attendance_sessions ||--o{ attendance_records : records
  students ||--o{ attendance_records : marks
  attendance_sessions ||--o{ qr_tokens : rotates
  attendance_sessions ||--o{ attendance_logs : audits
  students ||--o{ attendance_logs : attempts
```

## Use Case Diagram

```mermaid
flowchart LR
  Admin["Admin"] --> AD1["Manage departments, sections, users, subjects"]
  Admin --> AD2["Assign faculty subjects"]
  Admin --> AD3["View analytics, reports, QR logs"]
  Faculty["Faculty"] --> FA1["Create session"]
  Faculty --> FA2["Generate dynamic QR"]
  Faculty --> FA3["Monitor and edit attendance"]
  Faculty --> FA4["Close session and export reports"]
  Student["Student"] --> ST1["Scan QR"]
  Student --> ST2["Share GPS location"]
  Student --> ST3["Mark attendance"]
  Student --> ST4["View history and percentage"]
```

## System Architecture Diagram

```mermaid
flowchart TB
  Browser["Vanilla JS UI"] --> API["Express REST API"]
  Browser --> Socket["Socket.IO live updates"]
  API --> Auth["Session + JWT auth middleware"]
  API --> Services["QR, geofence, notification services"]
  Services --> SQLite["SQLite database"]
  API --> SQLite
  Faculty["Faculty browser"] --> Browser
  Student["Student mobile browser"] --> Browser
  Admin["Admin browser"] --> Browser
```

## Security Notes

- Passwords are hashed with bcrypt.
- Browser sessions use httpOnly cookies.
- REST clients can use Bearer JWT tokens returned by login.
- Role middleware protects admin, faculty, and student routes.
- SQL queries use parameter binding.
- Department names and faculty names are protected with unique validation to keep master-data dropdowns clean.
- Helmet and rate limiting are enabled.
- QR tokens expire and are rotated.
- Duplicate attendance is prevented by a unique database constraint.
- Location attempts, device user agent, and IP are logged.

## Viva Questions And Answers

1. What problem does AttendSecure solve?
   It prevents manual and proxy attendance by requiring QR scan, valid session token, geolocation verification, and duplicate prevention.

2. Why use dynamic QR codes?
   Dynamic QR codes expire quickly and can be rotated, reducing replay and screenshot misuse.

3. How is distance calculated?
   The backend uses the Haversine formula to calculate distance between classroom coordinates and student GPS coordinates.

4. How is duplicate attendance prevented?
   The `attendance_records` table has a unique constraint on `attendance_session_id` and `student_id`.

5. Why use role-based authorization?
   Admin, faculty, and student users have different responsibilities, so routes are restricted by role.

6. How is the system database-driven?
   All departments, sections, users, subjects, assignments, reports, and dropdowns are loaded from SQLite through APIs.

7. What happens when a student is outside the geofence?
   The attempt is rejected, distance is returned, and an audit log is saved.

8. How are reports exported?
   The UI builds CSV files from report API responses.

9. What security features are implemented?
   bcrypt hashing, JWT/session auth, role checks, SQL parameter binding, Helmet, rate limiting, QR expiry, duplicate prevention, and audit logging.

10. Why SQLite?
    SQLite is lightweight, file-based, easy to deploy for college projects, and supports relational constraints and indexes.
