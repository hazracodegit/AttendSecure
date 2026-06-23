const token = new URLSearchParams(window.location.search).get('token');
const scanLoginForm = document.getElementById('scanLoginForm');
const markButton = document.getElementById('markButton');
const tokenBox = document.getElementById('tokenBox');
const scanTokenInput = document.getElementById('scanTokenInput');
const useTokenButton = document.getElementById('useTokenButton');
const startScannerButton = document.getElementById('startScannerButton');
const stopScannerButton = document.getElementById('stopScannerButton');
const scannerPanel = document.getElementById('scannerPanel');
const scannerVideo = document.getElementById('scannerVideo');

let activeToken = token || '';
let scannerStream = null;
let scannerTimer = null;
let loggedInStudent = false;

function syncTokenUi() {
  if (scanTokenInput) scanTokenInput.value = activeToken || '';
  if (tokenBox) tokenBox.classList.toggle('hidden', Boolean(activeToken));
}

syncTokenUi();

function extractToken(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  try {
    const scannedUrl = new URL(text, window.location.origin);
    return scannedUrl.searchParams.get('token') || scannedUrl.searchParams.get('scanToken') || text;
  } catch {
    return text;
  }
}

function setActiveToken(value) {
  activeToken = extractToken(value);
  syncTokenUi();
  return activeToken;
}

function isSecureMobileContext() {
  return window.isSecureContext || ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
}

function explainSecureContext(feature) {
  return `${feature} needs HTTPS on mobile. Open the app with an HTTPS URL, or scan the QR with your phone camera and paste the token here.`;
}

async function detectExistingLogin() {
  try {
    const { user } = await api('/api/auth/me');
    loggedInStudent = user?.role === 'student';
    if (loggedInStudent) {
      scanLoginForm.classList.add('hidden');
      markButton.classList.toggle('hidden', !activeToken);
      if (activeToken) {
        setAlert('Student login found. Fetching your location now...', 'success');
        await markAttendance();
      }
    }
  } catch {
    loggedInStudent = false;
  }
}

scanLoginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const result = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ ...formJson(scanLoginForm), role: 'student' })
    });
    if (result.token) {
      localStorage.setItem('attendsecure.jwt', result.token);
    }
    loggedInStudent = true;
    scanLoginForm.classList.add('hidden');
    markButton.classList.remove('hidden');
    setAlert('Login successful. Fetching your location now...', 'success');
    if (activeToken) {
      await markAttendance();
    } else {
      window.location.assign('/student.html');
    }
  } catch (error) {
    setAlert(error.message, 'error');
  }
});

useTokenButton?.addEventListener('click', () => {
  if (!setActiveToken(scanTokenInput.value)) {
    setAlert('Enter a QR token or scan a QR code first', 'error');
    return;
  }
  setAlert('QR token loaded successfully', 'success');
  if (loggedInStudent) markAttendance();
});

async function markAttendance() {
  const tokenToUse = activeToken || token;
  if (!tokenToUse) return setAlert('Missing QR session token', 'error');
  if (!navigator.geolocation) return setAlert('Geolocation is not supported on this device', 'error');
  if (!isSecureMobileContext()) return setAlert(explainSecureContext('Location access'), 'error');
  setAlert('Requesting live location...');
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(async (position) => {
      try {
        const result = await api('/api/student/mark-attendance', {
          method: 'POST',
          body: JSON.stringify({
            token: tokenToUse,
            latitude: position.coords.latitude,
            longitude: position.coords.longitude
          })
        });
        setAlert(`${result.message}. Distance ${Math.round(result.distanceMeters)}m.`, 'success');
        markButton.classList.add('hidden');
        window.location.assign('/student.html');
        resolve(true);
      } catch (error) {
        setAlert(error.message, 'error');
        resolve(false);
      }
    }, (error) => {
      const message = error?.code === 2
        ? 'Location is unavailable. Turn on GPS and retry from inside the classroom.'
        : 'Location permission denied. Attendance cannot be marked.';
      setAlert(message, 'error');
      resolve(false);
    }, {
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 0
    });
  });
}

markButton.addEventListener('click', (event) => {
  event.preventDefault();
  markAttendance();
});

function stopScanner() {
  clearInterval(scannerTimer);
  scannerTimer = null;
  scannerStream?.getTracks().forEach((track) => track.stop());
  scannerStream = null;
  scannerVideo.srcObject = null;
  scannerPanel.classList.add('hidden');
}

async function startScanner() {
  if (!isSecureMobileContext()) {
    setAlert(explainSecureContext('Camera scanning'), 'error');
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    setAlert('Camera access is not supported in this browser. Use your mobile scanner app or paste the token.', 'error');
    return;
  }
  if (!('BarcodeDetector' in window)) {
    setAlert('Camera QR scanning is not supported in this browser. Use your mobile scanner app or paste the token.', 'error');
    return;
  }
  try {
    scannerStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false
    });
    scannerPanel.classList.remove('hidden');
    scannerVideo.srcObject = scannerStream;
    await scannerVideo.play();
    const detector = new BarcodeDetector({ formats: ['qr_code'] });
    scannerTimer = setInterval(async () => {
      const codes = await detector.detect(scannerVideo).catch(() => []);
      const value = codes[0]?.rawValue;
      if (!value) return;
      stopScanner();
      setActiveToken(value);
      setAlert('QR scanned successfully. Verifying location...', 'success');
      if (loggedInStudent) {
        markAttendance();
      } else {
        setAlert('QR scanned successfully. Login as student to auto-mark attendance.', 'success');
      }
    }, 700);
  } catch {
    setAlert('Camera permission denied. Use your mobile scanner app or paste the token.', 'error');
    stopScanner();
  }
}

startScannerButton?.addEventListener('click', startScanner);
stopScannerButton?.addEventListener('click', stopScanner);
detectExistingLogin();
