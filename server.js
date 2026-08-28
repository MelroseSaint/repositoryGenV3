import express from 'express';
import cors from 'cors';
import { randomBytes } from 'crypto';
import 'dotenv/config';

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

// In-memory session store (single-user desktop app)
const sessions = new Map();

const CLIENT_ID = process.env.GITHUB_CLIENT_ID;
const CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET;
const REDIRECT_URI = process.env.GITHUB_REDIRECT_URI || 'http://127.0.0.1:3001/api/auth/callback';
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://127.0.0.1:5173';

// ── Start OAuth flow ──
app.get('/api/auth/github', (_req, res) => {
  if (!CLIENT_ID) return res.status(500).json({ error: 'GITHUB_CLIENT_ID not configured' });
  const state = randomBytes(16).toString('hex');
  sessions.set(state, { createdAt: Date.now() });
  const url = `https://github.com/login/oauth/authorize?client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=repo,user&state=${state}`;
  res.json({ url, state });
});

// ── OAuth callback — exchange code for token ──
app.get('/api/auth/callback', async (req, res) => {
  const { code, state } = req.query;
  if (!CLIENT_ID || !CLIENT_SECRET) return res.status(503).send('GitHub OAuth is not configured on this server.');
  if (!code || !state) return res.status(400).send('Missing code or state');
  if (!sessions.has(state)) return res.status(400).send('Invalid state');

  try {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, code, redirect_uri: REDIRECT_URI }),
    });
    const data = await tokenRes.json();
    if (data.error) return res.status(400).send(data.error_description || data.error);

    if (!data.access_token) return res.status(400).send('GitHub did not return an access token.');
    sessions.set(state, { ...sessions.get(state), token: data.access_token });
    res.redirect(`${FRONTEND_URL}?github_connected=1&state=${encodeURIComponent(state)}`);
  } catch (err) {
    res.status(500).send('Token exchange failed');
  }
});

// ── Get token from session ──
app.get('/api/auth/token/:state', (req, res) => {
  const session = sessions.get(req.params.state);
  if (!session?.token) return res.status(404).json({ error: 'Not connected' });
  // Clean up expired sessions
  for (const [k, v] of sessions) { if (Date.now() - v.createdAt > 3600000) sessions.delete(k); }
  res.json({ token: session.token });
});

// ── Get user info ──
app.get('/api/auth/user', async (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    const userRes = await fetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    });
    if (!userRes.ok) return res.status(401).json({ error: 'Invalid token' });
    const user = await userRes.json();
    res.json({ login: user.login, avatar_url: user.avatar_url, name: user.name });
  } catch { res.status(500).json({ error: 'Failed to fetch user' }); }
});

// ── Create repository ──
app.post('/api/github/repos', async (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'No token' });
  const { name, description, isPrivate } = req.body;
  try {
    const repoRes = await fetch('https://api.github.com/user/repos', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      body: JSON.stringify({ name, description: description || '', private: isPrivate ?? true, auto_init: true }),
    });
    if (!repoRes.ok) {
      const err = await repoRes.json();
      return res.status(repoRes.status).json({ error: err.message || 'Failed to create repo' });
    }
    const repo = await repoRes.json();
    res.json({ html_url: repo.html_url, full_name: repo.full_name, owner: repo.owner.login, name: repo.name });
  } catch (err) { res.status(500).json({ error: 'Failed to create repository' }); }
});

// ── Push files to repository ──
app.post('/api/github/push', async (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'No token' });
  const { owner, repo, files, message } = req.body;
  if (!owner || !repo || !Array.isArray(files) || files.length === 0) return res.status(400).json({ error: 'Owner, repository, and at least one file are required.' });
  if (files.some(file => !file || typeof file.path !== 'string' || typeof file.content !== 'string' || file.path.startsWith('/') || file.path.split('/').includes('..'))) return res.status(400).json({ error: 'Invalid file path or content.' });
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };

  try {
    // Fetch existing file tree to get SHAs
    const existing = {};
    const fetchTree = async (path = '') => {
      const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, { headers });
      if (!r.ok) return;
      const items = await r.json();
      for (const item of items) {
        const fp = path ? `${path}/${item.name}` : item.name;
        if (item.type === 'file') existing[fp] = item.sha;
        else if (item.type === 'dir') await fetchTree(fp);
      }
    };
    await fetchTree();

    // Create/update each file
    let pushed = 0;
    for (const file of files) {
      const content = Buffer.from(file.content, 'utf8').toString('base64');
      const body = { message: message || 'Add files via RepoGen V3', content, branch: 'main' };
      if (existing[file.path]) body.sha = existing[file.path];
      const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${file.path}`, {
        method: 'PUT', headers, body: JSON.stringify(body),
      });
      if (!r.ok) { const e = await r.json(); return res.status(r.status).json({ error: `Failed to push ${file.path}: ${e.message}` }); }
      pushed++;
      delete existing[file.path];
    }

    // Delete files not in the new set
    for (const [path, sha] of Object.entries(existing)) {
      if (path === '.gitignore') continue;
      await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, {
        method: 'DELETE', headers, body: JSON.stringify({ message: message || 'Remove files via RepoGen V3', sha, branch: 'main' }),
      });
    }

    res.json({ pushed, url: `https://github.com/${owner}/${repo}` });
  } catch (err) { res.status(500).json({ error: 'Push failed' }); }
});

// ── Health check ──
app.get('/api/health', (_req, res) => res.json({ status: 'ok', github_configured: !!CLIENT_ID }));

const PORT = process.env.API_PORT || 3001;
app.listen(PORT, () => console.log(`[repogen-api] listening on http://127.0.0.1:${PORT}`));
