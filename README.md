# AttendSecure

AttendSecure is a web-based Smart Attendance Management System for large educational institutions. It uses role-based dashboards, dynamic QR attendance sessions, browser geo-location verification, duplicate prevention, and absence notification logging through Email and WhatsApp integrations.

## Project Title

AttendSecure: Scalable Smart Attendance Management System Using Dynamic QR Code, Geo-Location Verification, and Automated Absence Notification

### Live Deployment
I have deployed this AttendSecure - Attendance Management System On the Render Platfrom. You can view my website by clicking the following url.

Live Demo: [https://attendsecure.onrender.com]

## Tech Stack

- Frontend: HTML, CSS, JavaScript
- Backend: Node.js, Express.js, Socket.IO
- Database: SQLite
- Authentication: Session cookies plus Bearer JWT, bcrypt password hashing
- Integrations: QRCode, Browser Geolocation API, Nodemailer, Twilio WhatsApp API

## Setup

1. Install dependencies:

```bash
npm install
```

2. Create environment file:

```bash
copy .env.example .env
```

3. Update `.env` if you want to change the app URL, SMTP settings, Twilio WhatsApp credentials, or the SQLite mode/path.

4. Start the app:

```bash
npm start
```

Open `http://localhost:3000`.

For production deployment, set:

- `NODE_ENV=production`
- A strong `SESSION_SECRET`
- `APP_URL` and optionally `PUBLIC_QR_HOST` (for phone scanning via HTTPS/tunnel)

The server now bootstraps the schema and seeds demo data automatically on startup when the database is empty.

### Mobile QR testing

When the server starts, it prints one or more `Mobile/LAN access` URLs. Open one of those URLs on your phone, or leave `PUBLIC_QR_HOST` empty so QR codes use the detected LAN address automatically. If your network changes, restart the server so the QR uses the current PC IP address.

Phone browsers require HTTPS for camera and location access on LAN URLs. For full QR attendance testing from a phone, use an HTTPS tunnel or deployed HTTPS URL and set `PUBLIC_QR_HOST` to that public host.

## Demo Accounts

All seeded users use this password:

```text
AttendSecure@123
```

- Admin: `admin@attendsecure.local`
- Faculty: `faculty@attendsecure.local`
- Student: `student@attendsecure.local`

## Major Features

- Admin dashboard for departments, sections, users, geo-fence radius, analytics, notification logs, and password reset API.
- Faculty dashboard for class selection, dynamic QR generation, real-time attendance, manual edits, session ending, and CSV export.
- Student dashboard for attendance history, subject percentages, and shortage alerts.
- QR scan page that validates session token, QR expiry, student login, geolocation radius, and duplicate submissions.
- Indexed SQLite schema designed for departments, sections, large demo datasets, concurrent sessions, attendance records, location logs, and notification logs.

## Notes

- WhatsApp and Email sending are skipped safely when SMTP or Twilio credentials are not configured, but notification log rows are still recorded after a session ends.
- Browser geolocation requires HTTPS in production. Localhost is allowed by modern browsers for development.
- Admin reports include daily, monthly, department-wise, subject-wise, faculty-wise, and student-wise views with CSV export.
- Departments and faculty are served through one master-data API and shared browser store, so new records appear automatically in dropdowns and filters after creation or socket refresh.
- Full project documentation, API reference, database schema, diagrams, abstract, and viva Q&A are available in `docs/PROJECT_DOCUMENTATION.md`.

## Deployment Readiness Checklist

- Health endpoint: `GET /health` returns app status, uptime, and DB readiness.
- Authentication throttling is enabled on `/api/auth/*` to reduce brute-force risk.
- Session cookie is secure in production (`secure=true`, `httpOnly=true`, `sameSite=lax`).
- Request logs include method, route, status code, latency, and IP for diagnostics.
- Faculty anomaly analytics endpoint: `GET /api/faculty/analytics/anomalies` (supports `lookbackDays`, `distanceThresholdMeters` query params).
- Admin audit endpoints: `GET /api/admin/attendance/logs` and `GET /api/admin/qr/logs`.
