const express = require('express');
const session = require('express-session');
const { google } = require('googleapis');
const path = require('path');
const { classify } = require('./classifier');
const { getStoredToken, setStoredToken } = require('./tokenStore');

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production'
  }
}));

const oauth2Client = new google.auth.OAuth2(
  process.env.CLIENT_ID,
  process.env.CLIENT_SECRET,
  process.env.OAUTH_REDIRECT_URI || `http://localhost:${PORT}/auth/callback`
);

const SCOPES = ['https://www.googleapis.com/auth/gmail.readonly'];

// In-memory seen-message dedupe (resets on restart)
const seenMessages = new Set();

// Auth routes
app.get('/login', (req, res) => {
  const state = require('crypto').randomBytes(16).toString('hex');
  req.session.oauthState = state;
  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    prompt: 'consent',
    state
  });
  res.redirect(url);
});

app.get('/auth/callback', async (req, res) => {
  const { code, state, error } = req.query;

  if (error) {
    return res.send(`Auth error: ${error}`);
  }

  if (!code || !state || state !== req.session.oauthState) {
    return res.status(400).send('Invalid auth response');
  }

  try {
    const { tokens } = await oauth2Client.getToken(code);
    if (tokens.refresh_token) {
      setStoredToken(tokens.refresh_token);
    }
    req.session.authenticated = true;
    res.redirect('/');
  } catch (err) {
    console.error('Token exchange failed:', err.message);
    res.status(500).send('Authentication failed');
  }
});

app.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/');
  });
});

function requireAuth(req, res, next) {
  if (req.session.authenticated) return next();
  res.status(401).json({ error: 'not authenticated' });
}

async function getGmailClient() {
  const refreshToken = getStoredToken();
  if (!refreshToken) throw new Error('No refresh token stored');

  oauth2Client.setCredentials({ refresh_token: refreshToken });
  await oauth2Client.getAccessToken();
  return google.gmail({ version: 'v1', auth: oauth2Client });
}

// API routes
app.get('/api/messages', requireAuth, async (req, res) => {
  try {
    const gmail = await getGmailClient();
    const maxResults = parseInt(req.query.maxResults) || 30;

    const listResp = await gmail.users.messages.list({
      userId: 'me',
      maxResults,
      q: req.query.q || ''
    });

    const messages = listResp.data.messages || [];
    const results = [];

    for (const msg of messages) {
      if (seenMessages.has(msg.id)) continue;
      seenMessages.add(msg.id);

      const getResp = await gmail.users.messages.get({
        userId: 'me',
        id: msg.id,
        format: 'METADATA',
        metadataHeaders: ['From', 'To', 'Subject', 'Date']
      });

      const headers = getResp.data.payload?.headers || [];
      const getHeader = (name) => headers.find(h => h.name === name)?.value || '';

      const messageData = {
        id: msg.id,
        threadId: getResp.data.threadId,
        from: getHeader('From'),
        to: getHeader('To'),
        subject: getHeader('Subject'),
        date: getHeader('Date'),
        snippet: getResp.data.snippet || '',
        unread: !!(getResp.data.labelIds?.includes('UNREAD'))
      };

      const classification = await classify(messageData);
      results.push({ ...messageData, ...classification });
    }

    res.json({ messages: results, nextPageToken: listResp.data.nextPageToken });
  } catch (err) {
    console.error('Fetch messages error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/messages/:id', requireAuth, async (req, res) => {
  try {
    const gmail = await getGmailClient();
    const resp = await gmail.users.messages.get({
      userId: 'me',
      id: req.params.id,
      format: 'FULL'
    });

    const headers = resp.data.payload?.headers || [];
    const getHeader = (name) => headers.find(h => h.name === name)?.value || '';

    let body = '';
    const parts = resp.data.payload?.parts || [];
    if (parts.length > 0) {
      const textPart = parts.find(p => p.mimeType === 'text/plain');
      if (textPart?.body?.data) {
        body = Buffer.from(textPart.body.data, 'base64').toString('utf8');
      }
    } else if (resp.data.payload?.body?.data) {
      body = Buffer.from(resp.data.payload.body.data, 'base64').toString('utf8');
    }

    res.json({
      id: resp.data.id,
      threadId: resp.data.threadId,
      from: getHeader('From'),
      subject: getHeader('Subject'),
      date: getHeader('Date'),
      body: body || '(no body content)'
    });
  } catch (err) {
    console.error('Fetch message error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sync', requireAuth, async (req, res) => {
  seenMessages.clear();
  res.json({ status: 'synced' });
});

app.listen(PORT, () => {
  console.log(`Scout server running on http://localhost:${PORT}`);
});

module.exports = app;
