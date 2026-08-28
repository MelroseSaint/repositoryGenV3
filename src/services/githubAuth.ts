const API = ''; // Same-origin API; Vite proxies /api in development

export interface GitHubUser {
  login: string;
  avatar_url: string;
  name: string;
}

export interface GitHubRepo {
  html_url: string;
  full_name: string;
  owner: string;
  name: string;
}

export interface PushResult {
  pushed: number;
  url: string;
}

export interface TokenPermissions {
  contents: 'read' | 'write' | 'none';
  metadata: 'read' | 'none';
  administration: 'read' | 'write' | 'none';
  workflows: 'read' | 'write' | 'none';
  isFineGrained: boolean;
  scopes: string[]; // Classic PAT scopes
  repositorySelection: 'all' | 'selected';
  selectedRepositories: string[];
}

export interface PushProgress {
  phase: 'fetching' | 'pushing' | 'deleting' | 'done';
  current: number;
  total: number;
  currentFile: string;
  error?: string;
}

// Start OAuth — opens GitHub in a popup
export function connectGitHub(): Promise<{ state: string }> {
  return new Promise(async (resolve, reject) => {
    try {
      const res = await fetch(`${API}/api/auth/github`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || 'GitHub connection is unavailable. Start the API server first.');

      const popup = window.open(data.url, 'github-oauth', 'width=600,height=700');
      if (!popup) throw new Error('The GitHub window was blocked. Allow pop-ups for this site and try again.');
      const startedAt = Date.now();
      const poll = setInterval(() => {
        try {
          if (!popup || popup.closed) { clearInterval(poll); reject(new Error('GitHub sign-in was cancelled.')); return; }
          if (Date.now() - startedAt > 5 * 60 * 1000) { clearInterval(poll); popup.close(); reject(new Error('GitHub sign-in timed out.')); return; }
          const url = popup.location?.href;
          if (url?.includes('github_connected=1')) {
            clearInterval(poll);
            const params = new URL(url).searchParams;
            popup.close();
            resolve({ state: params.get('state') || data.state });
          }
        } catch { /* Cross-origin access is expected while GitHub is open. */ }
      }, 500);
    } catch (err) { reject(err instanceof Error ? err : new Error('GitHub connection failed.')); }
  });
}

// Exchange session state for a token
export async function getToken(state: string): Promise<string | null> {
  try {
    const res = await fetch(`${API}/api/auth/token/${state}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data.token || null;
  } catch { return null; }
}

// Get the connected GitHub user
export async function getGitHubUser(token: string): Promise<GitHubUser | null> {
  try {
    const res = await fetch(`${API}/api/auth/user`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

// Create a new repository
export async function createRepo(token: string, name: string, description: string, isPrivate: boolean): Promise<GitHubRepo> {
  const res = await fetch(`${API}/api/github/repos`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, description, isPrivate }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to create repository');
  return data;
}

// Push files to a repository
export async function pushFiles(token: string, owner: string, repo: string, files: { path: string; content: string }[], message?: string): Promise<PushResult> {
  const res = await fetch(`${API}/api/github/push`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner, repo, files, message }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Push failed');
  return data;
}

// ── Fine-Grained Token Support ──────────────────────────────────────────────
// GitHub fine-grained personal access tokens (PATs) work directly with the
// GitHub REST API. No server-side OAuth flow is required.

/** Validate a fine-grained token by calling /user and /user/repos */
export async function validateFineGrainedToken(token: string): Promise<GitHubUser> {
  const res = await fetch('https://api.github.com/user', {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const msg = typeof err?.message === 'string' ? err.message : 'Invalid token';
    if (res.status === 401) throw new Error('Token is invalid or expired. Check your fine-grained token settings.');
    if (msg.includes('Resource not accessible by personal access token')) {
      throw new Error('Token lacks required permissions. Grant Contents (read/write) and Metadata (read) access for your target repository.');
    }
    throw new Error(msg);
  }
  const data = await res.json();
  return { login: data.login, avatar_url: data.avatar_url, name: data.name || data.login };
}

/** Create a repo using a fine-grained token. If organization is provided, creates under that org. */
export async function createRepoWithToken(
  token: string,
  name: string,
  description: string,
  isPrivate: boolean,
  organization?: string,
): Promise<GitHubRepo> {
  const endpoint = organization
    ? `https://api.github.com/orgs/${organization}/repos`
    : 'https://api.github.com/user/repos';
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({ name, description, private: isPrivate, auto_init: true }),
  });
  const data = await res.json();
  if (!res.ok) {
    const msg = typeof data?.message === 'string' ? data.message : 'Failed to create repository';
    if (msg.includes('already exists')) throw new Error(`Repository "${name}" already exists. Choose a different name.`);
    if (msg.includes('Resource not accessible')) {
      throw new Error('Token lacks Repository permissions. Grant Contents (read/write) and Metadata (read) access. For org repos, the token also needs organization-level admin:org permission.');
    }
    if (msg.includes('Not Found') && organization) {
      throw new Error(`Organization "${organization}" not found or you lack permission to create repos there.`);
    }
    throw new Error(msg);
  }
  return {
    html_url: data.html_url,
    full_name: data.full_name,
    owner: data.owner.login,
    name: data.name,
  };
}

/** Detect whether a token is a fine-grained token (starts with github_pat_) */
export function isFineGrainedToken(token: string): boolean {
  return token.startsWith('github_pat_');
}

// ── Token Permissions Check ────────────────────────────────────────────────
const GITHUB_API = 'https://api.github.com';
const GH_HEADERS = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
});

/** Probe a fine-grained token's permissions by making lightweight API calls */
export async function checkTokenPermissions(token: string): Promise<TokenPermissions> {
  const headers = GH_HEADERS(token);
  const isFG = isFineGrainedToken(token);

  const result: TokenPermissions = {
    contents: 'none',
    metadata: 'none',
    administration: 'none',
    workflows: 'none',
    isFineGrained: isFG,
    scopes: [],
    repositorySelection: 'all',
    selectedRepositories: [],
  };

  // Check metadata (GET /user always requires metadata:read)
  try {
    const r = await fetch(`${GITHUB_API}/user`, { headers });
    if (r.ok) result.metadata = 'read';
  } catch { /* ignore */ }

  // Check contents — try listing repos for read, then probe write via a harmless API call
  try {
    const r = await fetch(`${GITHUB_API}/user/repos?per_page=1&sort=updated`, { headers });
    if (r.ok) {
      const repos = await r.json();
      if (repos.length > 0) {
        result.contents = 'read';
        // Test write by attempting to get repo collaboration invite endpoint
        // A 404 means the token can see the repo but the endpoint doesn't exist (write OK)
        // A 403/401 means the token lacks write
        const repo = repos[0];
        const wr = await fetch(`${GITHUB_API}/repos/${repo.full_name}/invitations`, { headers });
        // invitations endpoint: 200 = owner (has write), 404 = not owner but has read
        // We can't reliably tell, so fall through to the create-repo test below
        if (wr.ok) result.contents = 'write';
      }
    } else if (r.status === 403 || r.status === 401) {
      result.repositorySelection = 'selected';
    }
  } catch { /* ignore */ }

  // For fine-grained tokens, test actual write capability by creating a temporary repo
  if (isFG && result.contents !== 'write') {
    const testRepoName = `__repogen_perm_test_${Date.now()}`;
    try {
      const testRes = await fetch(`${GITHUB_API}/user/repos`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: testRepoName, private: true, auto_init: false }),
      });
      if (testRes.ok) {
        result.contents = 'write';
        // Clean up: delete the test repo
        const created = await testRes.json();
        await fetch(`${GITHUB_API}/repos/${created.full_name}`, { method: 'DELETE', headers });
      } else {
        // 403 = lacks Contents:write or Administration:write for repo creation
        // 422 = repo name already taken (means write is allowed)
        const body = await testRes.json().catch(() => ({}));
        const msg = body?.message || '';
        if (testRes.status === 422 || msg.includes('already exists')) {
          result.contents = 'write';
        } else if (testRes.status === 403) {
          result.contents = 'none';
        }
      }
    } catch { /* ignore */ }
  }

  // Classic PAT: extract scopes from response headers
  if (!isFG) {
    try {
      const r = await fetch(`${GITHUB_API}/user`, { headers });
      const scopeHeader = r.headers.get('x-oauth-scopes') || '';
      result.scopes = scopeHeader.split(',').map(s => s.trim()).filter(Boolean);
      if (result.scopes.includes('repo')) result.contents = 'write';
      if (result.scopes.includes('workflow')) result.workflows = 'write';
    } catch { /* ignore */ }
  }

  return result;
}

/** Check if token has sufficient permissions to push. Throws with actionable message if not. */
export async function assertPushPermissions(token: string, isOrg: boolean): Promise<void> {
  const perms = await checkTokenPermissions(token);
  const missing: string[] = [];
  if (perms.metadata !== 'read') missing.push('Metadata (read)');
  if (perms.contents !== 'write') missing.push('Contents (read/write)');
  if (isOrg) missing.push('Organization → Admin:org (read/write) for creating repos');

  if (missing.length > 0) {
    const link = isFineGrainedToken(token)
      ? 'https://github.com/settings/personal-access-tokens'
      : 'https://github.com/settings/tokens';
    throw new Error(
      `Token is missing required permissions:\n\n` +
      `• ${missing.join('\n• ')}\n\n` +
      `To fix this:\n` +
      `1. Go to ${link}\n` +
      `2. Edit your token\n` +
      `3. Under "Repository permissions", grant:\n` +
      `   • Contents → Read and Write\n` +
      `   • Metadata → Read-only\n` +
      (isOrg ? `4. Under "Organization permissions", grant:\n   • Administration → Read and Write\n` : '') +
      `5. Save and try again`
    );
  }
}

/** Return a human-readable summary of the token permissions */
export function describePermissions(p: TokenPermissions): { label: string; ok: boolean; detail: string }[] {
  const items: { label: string; ok: boolean; detail: string }[] = [];

  items.push({
    label: 'Metadata',
    ok: p.metadata === 'read',
    detail: p.metadata === 'read' ? 'Read access verified ✓'
      : 'Missing — token cannot authenticate',
  });

  items.push({
    label: 'Contents',
    ok: p.contents === 'write',
    detail: p.contents === 'write' ? 'Read + write access verified ✓'
      : p.contents === 'read' ? 'Read-only — cannot push files'
        : 'Missing — cannot access repository contents',
  });

  items.push({
    label: 'Repository Creation',
    ok: p.contents === 'write',
    detail: p.contents === 'write' ? 'Can create and push to new repositories ✓'
      : 'Requires Contents write permission',
  });

  if (p.isFineGrained) {
    items.push({
      label: 'Token Type',
      ok: true,
      detail: `Fine-grained · ${p.repositorySelection === 'all' ? 'All repositories' : 'Selected repositories only'}`,
    });
  } else {
    items.push({
      label: 'Token Type',
      ok: p.scopes.length > 0,
      detail: p.scopes.length > 0 ? `Classic PAT · Scopes: ${p.scopes.join(', ')}` : 'No scopes detected',
    });
  }

  return items;
}

// ── Local Storage Persistence ───────────────────────────────────────────────
const STORAGE_KEY = 'repogen_gh_token';
const STORAGE_USER_KEY = 'repogen_gh_user';
const STORAGE_AUTH_KEY = 'repogen_gh_auth'; // 'token' | 'oauth'

/** Save token and user to localStorage */
export function persistGitHubAuth(token: string, user: GitHubUser, authType: 'token' | 'oauth'): void {
  try {
    localStorage.setItem(STORAGE_KEY, token);
    localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(user));
    localStorage.setItem(STORAGE_AUTH_KEY, authType);
  } catch { /* Private browsing or storage full — silently ignore */ }
}

/** Load persisted GitHub auth. Returns null if nothing stored or token is expired. */
export async function loadPersistedGitHubAuth(): Promise<{ token: string; user: GitHubUser; authType: 'token' | 'oauth' } | null> {
  try {
    const token = localStorage.getItem(STORAGE_KEY);
    const userJson = localStorage.getItem(STORAGE_USER_KEY);
    const authType = localStorage.getItem(STORAGE_AUTH_KEY) as 'token' | 'oauth' | null;
    if (!token || !userJson || !authType) return null;

    // Validate the token is still alive
    const res = await fetch(`${GITHUB_API}/user`, { headers: GH_HEADERS(token) });
    if (!res.ok) {
      clearPersistedGitHubAuth();
      return null;
    }

    // Refresh user data in case avatar/name changed
    const fresh = await res.json();
    const user: GitHubUser = {
      login: fresh.login,
      avatar_url: fresh.avatar_url,
      name: fresh.name || fresh.login,
    };

    return { token, user, authType };
  } catch {
    return null;
  }
}

/** Clear persisted GitHub auth */
export function clearPersistedGitHubAuth(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(STORAGE_USER_KEY);
    localStorage.removeItem(STORAGE_AUTH_KEY);
  } catch { /* ignore */ }
}

// ── Enhanced Push with Progress ─────────────────────────────────────────────
/** Push files with real-time progress callbacks */
export async function pushFilesWithProgress(
  token: string,
  owner: string,
  repo: string,
  files: { path: string; content: string }[],
  message: string = 'Initial commit via RepoGen V3',
  onProgress?: (progress: PushProgress) => void,
): Promise<PushResult> {
  const headers = GH_HEADERS(token);

  // Phase 1: Fetch existing files
  onProgress?.({ phase: 'fetching', current: 0, total: 0, currentFile: 'Scanning repository...' });
  const existingMap: Record<string, string> = {};
  const fetchAll = async (path = '') => {
    const url = `${GITHUB_API}/repos/${owner}/${repo}/contents/${path}`;
    const res = await fetch(url, { headers });
    if (!res.ok) return;
    const items = await res.json();
    for (const item of items) {
      const full = path ? `${path}/${item.name}` : item.name;
      if (item.type === 'file') existingMap[full] = item.sha;
      else if (item.type === 'dir') await fetchAll(full);
    }
  };
  await fetchAll();

  // Phase 2: Push files one by one
  let pushed = 0;
  const total = files.length + Object.keys(existingMap).length;
  for (const file of files) {
    onProgress?.({ phase: 'pushing', current: pushed, total, currentFile: file.path });
    const encoded = btoa(unescape(encodeURIComponent(file.content)));
    const body: Record<string, unknown> = { message, content: encoded, branch: 'main' };
    if (existingMap[file.path]) body.sha = existingMap[file.path];

    const res = await fetch(`${GITHUB_API}/repos/${owner}/${repo}/contents/${file.path}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      onProgress?.({ phase: 'pushing', current: pushed, total, currentFile: file.path, error: err.message || 'Write failed' });
      throw new Error(`Failed to write ${file.path}: ${err.message || res.statusText}`);
    }
    pushed++;
    delete existingMap[file.path];
  }

  // Phase 3: Delete removed files
  const toDelete = Object.entries(existingMap);
  if (toDelete.length > 0) {
    for (const [path, sha] of toDelete) {
      onProgress?.({ phase: 'deleting', current: pushed, total, currentFile: `Removing ${path}` });
      await fetch(`${GITHUB_API}/repos/${owner}/${repo}/contents/${path}`, {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ message, sha, branch: 'main' }),
      });
      pushed++;
    }
  }

  onProgress?.({ phase: 'done', current: pushed, total: pushed, currentFile: 'Complete' });
  return { pushed, url: `https://github.com/${owner}/${repo}` };
}
