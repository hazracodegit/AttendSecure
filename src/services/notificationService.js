const nodemailer = require('nodemailer');
const twilio = require('twilio');
const db = require('../../config/db');

function emailTransporter() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) {
    return null;
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
}

function whatsappClient() {
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN) {
    return null;
  }

  return twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
}

async function logNotification(connection, payload) {
  await connection.execute(
    `INSERT INTO notification_logs
      (student_id, attendance_session_id, channel, recipient, message, status, provider_response)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      payload.studentId,
      payload.sessionId,
      payload.channel,
      payload.recipient,
      payload.message,
      payload.status,
      payload.providerResponse || null
    ]
  );
}

async function sendAbsenceNotifications(sessionId) {
  const sessionRows = await db.query(
    `SELECT s.id, s.section_id, s.session_date, s.started_at, subj.name AS subject_name,
            d.name AS department_name, sec.year, sec.name AS section_name
       FROM attendance_sessions s
       JOIN subjects subj ON subj.id = s.subject_id
       JOIN sections sec ON sec.id = s.section_id
       JOIN departments d ON d.id = sec.department_id
      WHERE s.id = ?`,
    [sessionId]
  );

  if (!sessionRows.length) {
    throw new Error('Attendance session not found');
  }

  const session = sessionRows[0];
  const absentStudents = await db.query(
    `SELECT st.id, st.roll_no, st.full_name, st.phone, u.email
       FROM students st
       JOIN users u ON u.id = st.user_id
       JOIN attendance_records ar ON ar.student_id = st.id
        AND ar.attendance_session_id = ?
        AND ar.status = 'absent'
      WHERE st.section_id = ?`,
    [sessionId, session.section_id]
  );

  const transporter = emailTransporter();
  const waClient = whatsappClient();

  await db.transaction(async (connection) => {
    for (const student of absentStudents) {
      const message = `You were marked absent for ${session.subject_name} on ${session.session_date}.`;
      let emailStatus = 'skipped';
      let emailResponse = 'SMTP not configured';
      let whatsappStatus = 'skipped';
      let whatsappResponse = 'Twilio not configured';

      if (transporter && student.email) {
        try {
          const info = await transporter.sendMail({
            from: process.env.MAIL_FROM || 'AttendSecure <no-reply@attendsecure.local>',
            to: student.email,
            subject: `Absent notification: ${session.subject_name}`,
            text: `${message}\n\nStudent: ${student.full_name} (${student.roll_no})\nDepartment: ${session.department_name}\nSection: ${session.section_name}\nDate and time: ${session.session_date} ${session.started_at}`
          });
          emailStatus = 'sent';
          emailResponse = info.messageId;
        } catch (error) {
          emailStatus = 'failed';
          emailResponse = error.message;
        }
      }

      if (waClient && student.phone) {
        try {
          const info = await waClient.messages.create({
            from: process.env.TWILIO_WHATSAPP_FROM,
            to: `whatsapp:${student.phone}`,
            body: message
          });
          whatsappStatus = 'sent';
          whatsappResponse = info.sid;
        } catch (error) {
          whatsappStatus = 'failed';
          whatsappResponse = error.message;
        }
      }

      await logNotification(connection, {
        studentId: student.id,
        sessionId,
        channel: 'email',
        recipient: student.email,
        message,
        status: emailStatus,
        providerResponse: emailResponse
      });
      await logNotification(connection, {
        studentId: student.id,
        sessionId,
        channel: 'whatsapp',
        recipient: student.phone,
        message,
        status: whatsappStatus,
        providerResponse: whatsappResponse
      });
    }
  });

  return absentStudents.length;
}

async function sendLowAttendanceAlerts(sessionId, threshold = Number(process.env.LOW_ATTENDANCE_THRESHOLD || 75)) {
  const sessionRows = await db.query(
    `SELECT s.id, s.section_id, s.session_date, s.started_at, subj.name AS subject_name,
            d.name AS department_name, sec.year, sec.name AS section_name
       FROM attendance_sessions s
       JOIN subjects subj ON subj.id = s.subject_id
       JOIN sections sec ON sec.id = s.section_id
       JOIN departments d ON d.id = sec.department_id
      WHERE s.id = ?`,
    [sessionId]
  );

  if (!sessionRows.length) {
    throw new Error('Attendance session not found');
  }

  const session = sessionRows[0];
  const lowAttendanceStudents = await db.query(
    `SELECT st.id, st.roll_no, st.full_name, st.phone, u.email,
            COUNT(s.id) AS total_sessions,
            COUNT(ar.id) AS present_sessions,
            ROUND((COUNT(ar.id) / NULLIF(COUNT(s.id), 0)) * 100, 2) AS percentage
       FROM students st
       JOIN users u ON u.id = st.user_id
       LEFT JOIN attendance_sessions s ON s.section_id = st.section_id AND s.status = 'ended'
       LEFT JOIN attendance_records ar ON ar.attendance_session_id = s.id AND ar.student_id = st.id
      WHERE st.section_id = ?
      GROUP BY st.id
      HAVING percentage < ?
      ORDER BY percentage ASC, st.roll_no`,
    [session.section_id, threshold]
  );

  const transporter = emailTransporter();
  const waClient = whatsappClient();

  await db.transaction(async (connection) => {
    for (const student of lowAttendanceStudents) {
      const message = `Low attendance alert: your attendance for ${session.department_name} Section ${session.section_name} is ${student.percentage}% after ${session.subject_name} on ${session.session_date}. Please attend upcoming classes regularly.`;
      let emailStatus = 'skipped';
      let emailResponse = 'SMTP not configured';
      let whatsappStatus = 'skipped';
      let whatsappResponse = 'Twilio not configured';

      if (transporter && student.email) {
        try {
          const info = await transporter.sendMail({
            from: process.env.MAIL_FROM || 'AttendSecure <no-reply@attendsecure.local>',
            to: student.email,
            subject: `Low attendance alert: ${student.percentage}%`,
            text: `${message}\n\nStudent: ${student.full_name} (${student.roll_no})\nDepartment: ${session.department_name}\nSection: ${session.section_name}\nThreshold: ${threshold}%`
          });
          emailStatus = 'sent';
          emailResponse = info.messageId;
        } catch (error) {
          emailStatus = 'failed';
          emailResponse = error.message;
        }
      }

      if (waClient && student.phone) {
        try {
          const info = await waClient.messages.create({
            from: process.env.TWILIO_WHATSAPP_FROM,
            to: `whatsapp:${student.phone}`,
            body: message
          });
          whatsappStatus = 'sent';
          whatsappResponse = info.sid;
        } catch (error) {
          whatsappStatus = 'failed';
          whatsappResponse = error.message;
        }
      }

      await logNotification(connection, {
        studentId: student.id,
        sessionId,
        channel: 'email',
        recipient: student.email,
        message,
        status: emailStatus,
        providerResponse: emailResponse
      });
      await logNotification(connection, {
        studentId: student.id,
        sessionId,
        channel: 'whatsapp',
        recipient: student.phone,
        message,
        status: whatsappStatus,
        providerResponse: whatsappResponse
      });
    }
  });

  return lowAttendanceStudents.length;
}

module.exports = {
  sendAbsenceNotifications,
  sendLowAttendanceAlerts
};
