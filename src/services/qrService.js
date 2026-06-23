const QRCode = require('qrcode');
const crypto = require('crypto');

function createSecureToken() {
  return crypto.randomBytes(32).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

async function createQrDataUrl(url) {
  return QRCode.toDataURL(url, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 360,
    color: {
      dark: '#111827',
      light: '#ffffff'
    }
  });
}

module.exports = {
  createSecureToken,
  hashToken,
  createQrDataUrl
};
