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
