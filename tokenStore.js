const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const TOKEN_FILE = path.join(__dirname, 'tokens.json');
const ALGORITHM = 'aes-256-gcm';

function getEncryptionKey() {
  const keyHex = process.env.TOKEN_ENCRYPTION_KEY;
  if (!keyHex) throw new Error('TOKEN_ENCRYPTION_KEY env var is required');
  return Buffer.from(keyHex, 'hex');
}

function encrypt(text) {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(text), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return { iv: iv.toString('hex'), encrypted: encrypted.toString('hex'), authTag: authTag.toString('hex') };
}

function decrypt(data) {
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(data.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(data.authTag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(data.encrypted, 'hex')), decipher.final()]).toString();
}

function getStoredToken() {
  try {
    const data = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
    return decrypt(data);
  } catch {
    return null;
  }
}

function setStoredToken(refreshToken) {
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(encrypt(refreshToken), null, 2), { mode: 0o600 });
}

module.exports = { getStoredToken, setStoredToken };
