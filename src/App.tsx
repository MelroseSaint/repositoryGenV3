import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import JSZip from 'jszip';
import { ArrowDown, Box, Check, ChevronRight, Code2, Download, FileCode2, Folder, Github, Link2, Loader2, LogOut, Shield, UploadCloud, Triangle, X } from 'lucide-react';
import { detectStackLocally, IngestedFile, mergeFiles, parsePastedContent, scaffoldFiles, toFileTree } from './services/ingestion';
import { connectGitHub, getToken, getGitHubUser, createRepo, pushFiles, GitHubUser, validateFineGrainedToken, createRepoWithToken, pushFilesWithProgress, checkTokenPermissions, assertPushPermissions, describePermissions, persistGitHubAuth, loadPersistedGitHubAuth, clearPersistedGitHubAuth, TokenPermissions, PushProgress } from './services/githubAuth';

/* ── Scroll reveal ── */
function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { el.classList.add('visible'); return; }
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.classList.add('visible'); obs.disconnect(); } }, { threshold: 0.15 });
    obs.observe(el); return () => obs.disconnect();
  }, []);
  return ref;
}

/* ── Mouse cursor icon ── */
function CursorIcon({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M5.65 5.65L12 19.3l2.4-5.65L20 11.25 5.65 5.65z" fill="white" stroke="#0f172a" strokeWidth="1.5" strokeLinejoin="round"/>
    <circle cx="7" cy="6" r="1.5" fill="white" stroke="#0f172a" strokeWidth="1"/>
  </svg>;
}

/* ── Animated Walkthrough with mouse cursor ── */
function Walkthrough() {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setFrame(f => (f + 1) % 5), 3600);
    return () => clearInterval(iv);
  }, []);

  // Cursor positions for each frame (relative to the walkthrough box)
  const cursorPositions = [
    { x: '72%', y: '82%', rotate: -15, label: 'Paste code' },      // Frame 1: near Organize button
    { x: '55%', y: '60%', rotate: -15, label: 'Review detection' }, // Frame 2: near badges
    { x: '30%', y: '55%', rotate: -15, label: 'Browse files' },     // Frame 3: near file tree
    { x: '60%', y: '85%', rotate: -15, label: 'Download ZIP' },     // Frame 4: near download
    { x: '72%', y: '82%', rotate: -15, label: 'Push to GitHub' },   // Frame 5: near push button
  ];
  const cursor = cursorPositions[frame];

  return <div className="walkthrough">
    <div className="walkthrough-bar">
      <span className="walkthrough-dot" /><span className="walkthrough-dot" /><span className="walkthrough-dot" />
      <span className="walkthrough-title">repo preview</span>
      <span className="walkthrough-step-label">{cursor.label}</span>
    </div>
    <div className="walkthrough-frames">
      {/* Frame 1: Intake */}
      <div className={`walkthrough-frame ${frame === 0 ? 'active' : ''}`}>
        <span className="frame-label">01 / intake</span>
        <p className="frame-heading">Paste your code.</p>
        <div className="frame-code"><span className="kw">import</span> {'{'} useState {'}'} <span className="kw">from</span> <span className="str">'react'</span>;{'\n\n'}<span className="kw">export default function</span> <span className="fn">App</span>() {'{\n'}  <span className="kw">const</span> [count, setCount] = <span className="fn">useState</span>(0);{'\n'}  <span className="kw">return</span> (&lt;<span className="fn">main</span>&gt;{'\n'}    &lt;<span className="fn">h1</span>&gt;Count: {'{count}'}&lt;/<span className="fn">h1</span>&gt;{'\n'}    &lt;<span className="fn">button</span> onClick={'{'}() =&gt; <span className="fn">setCount</span>(c =&gt; c + 1){'}'}&gt;+1&lt;/<span className="fn">button</span>&gt;{'\n'}  &lt;/<span className="fn">main</span>&gt;);{'\n'}{'}'}</div>
        <div className="frame-cta"><span className="frame-btn">Organize →</span></div>
      </div>
      {/* Frame 2: Detect */}
      <div className={`walkthrough-frame ${frame === 1 ? 'active' : ''}`}>
        <span className="frame-label">02 / detect</span>
        <p className="frame-heading">What we picked up.</p>
        <div className="frame-badges">
          <div className="frame-badge">TypeScript</div>
          <div className="frame-badge">React</div>
          <div className="frame-badge">frontend</div>
        </div>
        <div className="frame-code"><span className="hi">60% confidence</span> · 1 file · 0 issues{'\n\n'}Detection based on: import syntax, React hooks,{'\n'}JSX return, .tsx file extension.</div>
        <div className="frame-cta"><span className="frame-btn">Build file tree →</span></div>
      </div>
      {/* Frame 3: Files */}
      <div className={`walkthrough-frame ${frame === 2 ? 'active' : ''}`}>
        <span className="frame-label">03 / files</span>
        <p className="frame-heading">Check the structure.</p>
        <div className="frame-filetree">
          <div className="frame-file new"><span className="icon">✓</span> README.md</div>
          <div className="frame-file new"><span className="icon">✓</span> .gitignore</div>
          <div className="frame-file new"><span className="icon">✓</span> .env.example</div>
          <div className="frame-file new"><span className="icon">✓</span> LICENSE</div>
          <div className="frame-file"><Folder size={12} /> src/</div>
          <div className="frame-file" style={{ paddingLeft: 20 }}><FileCode2 size={12} /> index.ts</div>
        </div>
        <div className="frame-cta"><span className="frame-btn">Add boilerplate →</span></div>
      </div>
      {/* Frame 4: Configure */}
      <div className={`walkthrough-frame ${frame === 3 ? 'active' : ''}`}>
        <span className="frame-label">04 / configure</span>
        <p className="frame-heading">Name it and review warnings.</p>
        <div className="frame-code"><span className="hi">CLEAN</span> — no issues found{'\n\n'}✓  README, .gitignore, env template, LICENSE{'\n'}✓  Duplicate files and unsafe paths filtered{'\n'}✓  No hardcoded secrets detected</div>
        <div className="frame-cta"><span className="frame-btn primary">Download ZIP ↓</span></div>
      </div>
      {/* Frame 5: Ship */}
      <div className={`walkthrough-frame ${frame === 4 ? 'active' : ''}`}>
        <span className="frame-label">05 / done</span>
        <p className="frame-heading">Your repo is ready.</p>
        <div className="frame-code"><span className="hi">6 files</span>, organized and packaged.{'\n\n'}my-project.zip{'\n'}├── .env.example{'\n'}├── .gitignore{'\n'}├── LICENSE{'\n'}├── README.md{'n'}├── SECURITY.md{'\n'}└── src/index.ts</div>
        <div className="frame-cta"><span className="frame-btn gh">Push to GitHub</span></div>
      </div>
      {/* Mouse cursor */}
      <div className={`walkthrough-cursor ${frame === 0 ? 'click' : ''}`} style={{ left: cursor.x, top: cursor.y }}>
        <CursorIcon size={18} />
        <span className="cursor-label">{cursor.label}</span>
      </div>
    </div>
    {/* Frame indicator dots */}
    <div className="walkthrough-dots">
      {[0,1,2,3,4].map(i => <span key={i} className={`walkthrough-dot-indicator ${i === frame ? 'active' : ''}`} />)}
    </div>
  </div>;
}

const demo = `// Paste code from Gemini, ChatGPT, or any source.\n\nexport default function App() {\n  return <main><h1>Hello</h1></main>;\n}`;

type Stage = 'intake' | 'signal' | 'review' | 'harden' | 'export';
const stages: { id: Stage; label: string; eyebrow: string }[] = [
  { id: 'intake', label: 'Intake', eyebrow: '01' }, { id: 'signal', label: 'Detect', eyebrow: '02' },
  { id: 'review', label: 'Review', eyebrow: '03' }, { id: 'harden', label: 'Harden', eyebrow: '04' }, { id: 'export', label: 'Ship', eyebrow: '05' },
];

function App() {
  const [stage, setStage] = useState<Stage>('intake');
  const [input, setInput] = useState('');
  const [name, setName] = useState('my-project');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<IngestedFile[]>([]);
  const [issues, setIssues] = useState<{ severity: 'error' | 'warning'; message: string; path?: string }[]>([]);
  const [selectedPath, setSelectedPath] = useState('');
  const [fileContents, setFileContents] = useState<Record<string, string>>({});
  const [ghUser, setGhUser] = useState<GitHubUser | null>(null);
  const [ghToken, setGhToken] = useState<string | null>(null);
  const [ghConnecting, setGhConnecting] = useState(false);
  const [ghPushing, setGhPushing] = useState(false);
  const [ghPushResult, setGhPushResult] = useState<{ success: boolean; url?: string; error?: string } | null>(null);
  const [ghError, setGhError] = useState<string | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [showTokenInput, setShowTokenInput] = useState(false);
  const [tokenConnecting, setTokenConnecting] = useState(false);
  const [useTokenAuth, setUseTokenAuth] = useState(false);
  const [tokenPermissions, setTokenPermissions] = useState<TokenPermissions | null>(null);
  const [showPermissions, setShowPermissions] = useState(false);
  const [orgName, setOrgName] = useState('');
  const [showOrgInput, setShowOrgInput] = useState(false);
  const [pushProgress, setPushProgress] = useState<PushProgress | null>(null);
  const [commitMessage, setCommitMessage] = useState('Initial commit via RepoGen V3');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const detected = useMemo(() => detectStackLocally(files), [files]);
  const tree = useMemo(() => toFileTree(files), [files]);
  const selectedContent = fileContents[selectedPath] ?? files.find(file => file.path === selectedPath)?.content ?? '';
  const securityFindings = files.filter(file => /(?:api[_-]?key|secret|password|token)\s*[:=]\s*["'][^"']+/i.test(file.content) || /(^|\/)\.env$/.test(file.path));

  useEffect(() => {
    // 1. Handle OAuth callback
    const params = new URLSearchParams(window.location.search);
    const state = params.get('state');
    if (params.get('github_connected') === '1' && state) {
      getToken(state).then(token => {
        if (token) {
          setGhToken(token);
          getGitHubUser(token).then(u => {
            if (u) {
              setGhUser(u);
              setUseTokenAuth(false);
              persistGitHubAuth(token, u, 'oauth');
            }
          });
        }
      });
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    // 2. Load persisted auth from localStorage
    loadPersistedGitHubAuth().then(persisted => {
      if (persisted) {
        setGhToken(persisted.token);
        setGhUser(persisted.user);
        setUseTokenAuth(persisted.authType === 'token');
        // Check permissions in background for fine-grained tokens
        if (persisted.authType === 'token') {
          checkTokenPermissions(persisted.token).then(setTokenPermissions).catch(() => {});
        }
      }
    });
  }, []);

  const handleGhConnect = async () => { setGhConnecting(true); setGhError(null); try { const { state } = await connectGitHub(); const token = await getToken(state); if (!token) throw new Error('GitHub authorization did not return a token.'); const user = await getGitHubUser(token); if (!user) throw new Error('GitHub authorization succeeded, but the account could not be loaded.'); setGhToken(token); setGhUser(user); setUseTokenAuth(false); persistGitHubAuth(token, user, 'oauth'); } catch (e) { setGhError(e instanceof Error ? e.message : 'GitHub connection failed.'); } finally { setGhConnecting(false); } };
  const handleGhDisconnect = () => { setGhToken(null); setGhUser(null); setUseTokenAuth(false); setTokenInput(''); setShowTokenInput(false); setTokenPermissions(null); setPushProgress(null); clearPersistedGitHubAuth(); };

  const handleTokenConnect = async () => {
    if (!tokenInput.trim()) { setGhError('Please paste a fine-grained token.'); return; }
    setTokenConnecting(true); setGhError(null);
    try {
      const user = await validateFineGrainedToken(tokenInput.trim());
      setGhToken(tokenInput.trim());
      setGhUser(user);
      setUseTokenAuth(true);
      setShowTokenInput(false);
      persistGitHubAuth(tokenInput.trim(), user, 'token');
      // Check permissions in background
      checkTokenPermissions(tokenInput.trim()).then(setTokenPermissions).catch(() => {});
    } catch (e) {
      setGhError(e instanceof Error ? e.message : 'Token validation failed.');
    } finally {
      setTokenConnecting(false);
    }
  };
  const handlePushToGitHub = async () => { if (!ghToken) { handleGhConnect(); return; } setGhPushing(true); setGhPushResult(null); setPushProgress(null); try { const fp = files.map(f => ({ path: f.path, content: fileContents[f.path] ?? f.content })); const msg = commitMessage.trim() || 'Initial commit via RepoGen V3'; let r; if (useTokenAuth) { await assertPushPermissions(ghToken, !!orgName.trim()); const repo = await createRepoWithToken(ghToken, name, description, true, orgName.trim() || undefined); r = await pushFilesWithProgress(ghToken, repo.owner, repo.name, fp, msg, setPushProgress); } else { const repo = await createRepo(ghToken, name, description, true); r = await pushFiles(ghToken, repo.owner, repo.name, fp, msg); setPushProgress({ phase: 'done', current: r.pushed, total: r.pushed, currentFile: 'Complete' }); } setGhPushResult({ success: true, url: r.url }); } catch (e: any) { setGhPushResult({ success: false, error: e.message || 'Push failed' }); } finally { setGhPushing(false); } };

  const ingest = (newFiles: IngestedFile[], newIssues: { severity: 'error' | 'warning'; message: string; path?: string }[] = []) => { const m = mergeFiles([...files, ...newFiles]); setFiles(m.files); setIssues([...issues, ...newIssues, ...m.issues]); if (!selectedPath && m.files[0]) setSelectedPath(m.files[0].path); setStage('signal'); };
  const analyzePaste = () => { if (!input.trim()) return; const parsed = parsePastedContent(input); ingest(parsed.files, parsed.issues); };
  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => { const up: IngestedFile[] = []; const uploadIssues: { severity: 'error' | 'warning'; message: string; path?: string }[] = []; for (const f of [...(event.target.files || [])]) { if (f.name.toLowerCase().endsWith('.zip')) { try { const z = await JSZip.loadAsync(await f.arrayBuffer()); for (const e of Object.values(z.files)) { if (!e.dir) up.push({ path: e.name, content: await e.async('text'), source: 'archive' }); } } catch { uploadIssues.push({ severity: 'error', message: `Could not read ${f.name} as a ZIP archive.` }); } } else { try { up.push({ path: f.webkitRelativePath || f.name, content: await f.text(), source: 'upload' }); } catch { uploadIssues.push({ severity: 'error', message: `Could not read ${f.name}.` }); } } } ingest(up, uploadIssues); event.target.value = ''; };
  const prepare = () => { const p = scaffoldFiles(name, description, detected, [...files]); const m = mergeFiles(p); setFiles(m.files); setIssues([...issues, ...m.issues]); setStage('review'); if (!selectedPath && m.files[0]) setSelectedPath(m.files[0].path); };
  const download = async () => { const z = new JSZip(); files.forEach(f => z.file(f.path, fileContents[f.path] ?? f.content)); z.file('REPOGEN_REPORT.md', `# RepoGen V3 report\n\n- Stack: ${detected.language} / ${detected.framework}\n- Files: ${files.length}\n- Security findings: ${securityFindings.length}\n`); const b = await z.generateAsync({ type: 'blob' }); const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u; a.download = `${name || 'project'}.zip`; a.click(); URL.revokeObjectURL(u); setStage('export'); };
  const go = (next: Stage) => setStage(next);
  const stageIndex = stages.findIndex(item => item.id === stage);

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#top"><span className="brand-mark"><Box size={14} /></span><span>REPOGEN <b>V3</b></span></a>
      <div className="topbar-note"><span className="live-dot" /> BROWSER-LOCAL</div>
      <div className="topbar-actions">
        {ghError && <span className="gh-inline-error" role="alert">{ghError}</span>}
        {ghUser ? (<div className="gh-user-badge"><img src={ghUser.avatar_url} alt={ghUser.login} className="gh-avatar" /><span className="gh-login">{ghUser.login}</span><button className="gh-disconnect" onClick={handleGhDisconnect} title="Disconnect"><LogOut size={13} /></button></div>)
        : (<>
          {!showTokenInput ? (<>
            <button className="gh-connect-btn" onClick={handleGhConnect} disabled={ghConnecting}>{ghConnecting ? <Loader2 size={14} className="spin" /> : <Link2 size={14} />}{ghConnecting ? 'Connecting...' : 'OAuth'}</button>
            <button className="gh-connect-btn" onClick={() => setShowTokenInput(true)}><Github size={14} /> Token</button>
          </>) : (
            <div className="token-input-row topbar-token-row">
              <input type="password" className="token-input" placeholder="github_pat_..." value={tokenInput} onChange={e => setTokenInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') handleTokenConnect(); }} autoFocus />
              <button className="gh-connect-btn" onClick={handleTokenConnect} disabled={tokenConnecting || !tokenInput.trim()}>{tokenConnecting ? <Loader2 size={13} className="spin" /> : <Check size={13} />} Connect</button>
              <button className="gh-connect-btn" onClick={() => { setShowTokenInput(false); setTokenInput(''); }}><X size={13} /></button>
            </div>
          )}
        </>)}
        <a className="github-link" href="https://github.com/MelroseSaint/repositoryGenV3" target="_blank" rel="noreferrer"><Github size={15} /> Source</a>
      </div>
    </header>
    <main id="top">
      <section className="hero">
        <div>
          <div className="hero-kicker"><span>CODE IN · REPO OUT</span><span className="rule" /><span>V3</span></div>
          <h1>Unstructured code.<br />Organized <em>repo</em>.</h1>
          <p className="hero-copy">Drop what you have — pasted blocks, loose files, a ZIP you never cleaned up. RepoGen sorts it into a repo with a README, .gitignore, env template, and the structure your stack needs.</p>
          <div className="hero-cta">
            <button className="scroll-cue" onClick={() => document.getElementById('workspace')?.scrollIntoView({ behavior: 'smooth' })}>GET STARTED <ArrowDown size={14} /></button>
            <a href="https://github.com/MelroseSaint/repositoryGenV3" target="_blank" rel="noreferrer" style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, letterSpacing: '.06em', color: 'var(--fg-muted)' }}>VIEW SOURCE →</a>
          </div>
        </div>
        <Walkthrough />
      </section>
      <section id="workspace" className="workspace">
        <aside className="rail"><div className="rail-label">Steps</div>{stages.map((item, index) => <button key={item.id} className={`rail-step ${stage === item.id ? 'active' : ''} ${stageIndex > index ? 'done' : ''}`} onClick={() => go(item.id)}><span>{item.eyebrow}</span><b>{item.label}</b>{index < stages.length - 1 && <i />}</button>)}</aside>
        <div className="work-area">
          {stage === 'intake' && <Intake input={input} setInput={setInput} onAnalyze={analyzePaste} onUpload={handleUpload} />}
          {stage === 'signal' && <Signal detected={detected} files={files} issues={issues} onPrepare={prepare} onBack={() => go('intake')} />}
          {stage === 'review' && <Review tree={tree} selectedPath={selectedPath} setSelectedPath={setSelectedPath} content={selectedContent} onChange={(c) => setFileContents(p => ({ ...p, [selectedPath]: c }))} onNext={() => go('harden')} onBack={() => go('signal')} />}
          {stage === 'harden' && <Harden name={name} setName={setName} description={description} setDescription={setDescription} findings={securityFindings} issues={issues} onShip={download} onBack={() => go('review')} />}
          {stage === 'export' && <Export name={name} files={files} onDownload={download} onReset={() => { setFiles([]); setInput(''); setStage('intake'); }} ghUser={ghUser} ghPushing={ghPushing} ghPushResult={ghPushResult} onPushGitHub={handlePushToGitHub} onConnectGitHub={handleGhConnect} tokenInput={tokenInput} setTokenInput={setTokenInput} showTokenInput={showTokenInput} setShowTokenInput={setShowTokenInput} tokenConnecting={tokenConnecting} onTokenConnect={handleTokenConnect} tokenPermissions={tokenPermissions} showPermissions={showPermissions} setShowPermissions={setShowPermissions} orgName={orgName} setOrgName={setOrgName} showOrgInput={showOrgInput} setShowOrgInput={setShowOrgInput} pushProgress={pushProgress} commitMessage={commitMessage} setCommitMessage={setCommitMessage} showAdvanced={showAdvanced} setShowAdvanced={setShowAdvanced} />}
        </div>
      </section>
    </main>
    <footer><span>REPOGEN V3</span><span>PASTE CODE. GET A REPO.</span><span>© 2026</span></footer>
  </div>;
}

function Intake({ input, setInput, onAnalyze, onUpload }: { input: string; setInput: (v: string) => void; onAnalyze: () => void; onUpload: (e: ChangeEvent<HTMLInputElement>) => void }) {
  const r1 = useReveal(); const r2 = useReveal(); const r3 = useReveal();
  return <div className="panel intake-panel">
    <div ref={r1} className="reveal panel-heading"><div><span className="overline">01 / input</span><h2>Paste or upload your code.</h2></div><span className="panel-index">PASTE · UPLOAD · ZIP</span></div>
    <div ref={r2} className="reveal intake-grid">
      <div className="dropzone"><input id="project-upload" type="file" multiple accept=".zip,.js,.jsx,.ts,.tsx,.py,.go,.rs,.html,.css,.json,.md" onChange={onUpload} /><label htmlFor="project-upload"><UploadCloud size={24} /><strong>Drop files or a ZIP here</strong><span>Individual files or full project archives</span></label></div>
      <div className="pastebox"><div className="editor-bar"><span><Code2 size={13} /> PASTE</span><button onClick={() => setInput('')}>CLEAR</button></div><textarea value={input} onChange={e => setInput(e.target.value)} placeholder={demo} spellCheck={false} /><button className="primary-action" disabled={!input.trim()} onClick={onAnalyze}>Organize <ChevronRight size={14} /></button></div>
    </div>
    <div ref={r3} className="reveal trust-row"><span>🔒 Runs entirely in your browser</span><span>✓ No account needed</span></div>
  </div>;
}

function Signal({ detected, files, issues, onPrepare, onBack }: { detected: ReturnType<typeof detectStackLocally>; files: IngestedFile[]; issues: { severity: string; message: string }[]; onPrepare: () => void; onBack: () => void }) {
  const r1 = useReveal(); const r2 = useReveal(); const r3 = useReveal();
  return <div className="panel">
    <div ref={r1} className="reveal panel-heading"><div><span className="overline">02 / detect</span><h2>What we picked up.</h2></div><span className="confidence">{detected.confidence}% CONFIDENCE</span></div>
    <div ref={r2} className="reveal signal-card"><div><span className="metric-label">LANGUAGE</span><strong>{detected.language}</strong></div><div><span className="metric-label">FRAMEWORK</span><strong>{detected.framework}</strong></div><div><span className="metric-label">TYPE</span><strong>{detected.projectType}</strong></div></div>
    <div ref={r3} className="reveal evidence"><div className="evidence-title">DETAILS <span>{files.length} files · {issues.length} notes</span></div><p>Detection is based on file extensions, imports, and syntax patterns. Edit anything that looks wrong before moving on.</p>{issues.map((issue, i) => <div className={`issue ${issue.severity}`} key={i}><Triangle size={13} />{issue.message}</div>)}</div>
    <div className="actions"><button className="quiet-action" onClick={onBack}>Use different input</button><button className="primary-action" onClick={onPrepare}>Build file tree <ChevronRight size={14} /></button></div>
  </div>;
}

function renderTree(nodes: ReturnType<typeof toFileTree>, selected: string, setSelected: (p: string) => void, depth = 0): ReactNode { return <>{nodes.map(node => <div key={node.id}><button className={`tree-row ${node.id === selected ? 'selected' : ''}`} style={{ paddingLeft: 14 + depth * 16 }} onClick={() => node.type === 'file' && setSelected(node.id)}>{node.type === 'folder' ? <Folder size={13} /> : <FileCode2 size={13} />}<span>{node.name}</span></button>{node.children && renderTree(node.children, selected, setSelected, depth + 1)}</div>)}</>; }

function Review({ tree, selectedPath, setSelectedPath, content, onChange, onNext, onBack }: { tree: ReturnType<typeof toFileTree>; selectedPath: string; setSelectedPath: (p: string) => void; content: string; onChange: (v: string) => void; onNext: () => void; onBack: () => void }) {
  return <div className="panel">
    <div className="panel-heading"><div><span className="overline">03 / files</span><h2>Check the structure.</h2></div><span className="panel-index">{tree.length} ROOT NODES</span></div>
    <div className="review-shell"><div className="file-tree"><div className="tree-title">REPOSITORY TREE</div>{renderTree(tree, selectedPath, setSelectedPath)}</div><div className="code-view"><div className="editor-bar"><span><FileCode2 size={13} /> {selectedPath || 'Select a file'}</span><span>EDITABLE</span></div><textarea value={content} onChange={e => onChange(e.target.value)} spellCheck={false} /></div></div>
    <div className="actions"><button className="quiet-action" onClick={onBack}>Back to detection</button><button className="primary-action" onClick={onNext}>Add boilerplate <ChevronRight size={14} /></button></div>
  </div>;
}

function Harden({ name, setName, description, setDescription, findings, issues, onShip, onBack }: { name: string; setName: (v: string) => void; description: string; setDescription: (v: string) => void; findings: IngestedFile[]; issues: { severity: string; message: string }[]; onShip: () => void; onBack: () => void }) {
  const r1 = useReveal(); const r2 = useReveal(); const r3 = useReveal();
  return <div className="panel">
    <div ref={r1} className="reveal panel-heading"><div><span className="overline">04 / configure</span><h2>Name it and review warnings.</h2></div><span className={findings.length ? 'danger-pill' : 'safe-pill'}>{findings.length ? `${findings.length} ISSUE(S)` : 'CLEAN'}</span></div>
    <div ref={r2} className="reveal config-grid"><label>REPOSITORY NAME<input value={name} onChange={e => setName(e.target.value.replace(/[^a-zA-Z0-9._-]/g, '-'))} /></label><label>DESCRIPTION<input value={description} onChange={e => setDescription(e.target.value)} placeholder="One-line summary" /></label></div>
    <div ref={r3} className="reveal hardening-list">
      <div><Check size={14} /><span>README.md, .gitignore, .env.example, and LICENSE will be generated</span></div>
      <div><Check size={14} /><span>Duplicate files and unsafe paths are filtered</span></div>
      <div className={findings.length ? 'finding' : ''}>{findings.length ? <Triangle size={14} /> : <Check size={14} />}<span>{findings.length ? 'Hardcoded secrets found — clean these before publishing.' : 'No hardcoded secrets detected'}</span></div>
      {issues.map((issue, i) => <div key={i} className="finding"><Triangle size={14} /><span>{issue.message}</span></div>)}
    </div>
    <div className="actions"><button className="quiet-action" onClick={onBack}>Back to files</button><button className="primary-action" onClick={onShip}>Download ZIP <Download size={14} /></button></div>
  </div>;
}

function Export({ name, files, onDownload, onReset, ghUser, ghPushing, ghPushResult, onPushGitHub, onConnectGitHub, tokenInput, setTokenInput, showTokenInput, setShowTokenInput, tokenConnecting, onTokenConnect, tokenPermissions, showPermissions, setShowPermissions, orgName, setOrgName, showOrgInput, setShowOrgInput, pushProgress, commitMessage, setCommitMessage, showAdvanced, setShowAdvanced }: {
  name: string; files: IngestedFile[]; onDownload: () => void; onReset: () => void;
  ghUser: GitHubUser | null; ghPushing: boolean;
  ghPushResult: { success: boolean; url?: string; error?: string } | null;
  onPushGitHub: () => void; onConnectGitHub: () => void;
  tokenInput: string; setTokenInput: (v: string) => void;
  showTokenInput: boolean; setShowTokenInput: (v: boolean) => void;
  tokenConnecting: boolean; onTokenConnect: () => void;
  tokenPermissions: TokenPermissions | null; showPermissions: boolean; setShowPermissions: (v: boolean) => void;
  orgName: string; setOrgName: (v: string) => void;
  showOrgInput: boolean; setShowOrgInput: (v: boolean) => void;
  pushProgress: PushProgress | null;
  commitMessage: string; setCommitMessage: (v: string) => void;
  showAdvanced: boolean; setShowAdvanced: (v: boolean) => void;
}) {
  const permChecks = tokenPermissions ? describePermissions(tokenPermissions) : [];
  const progressPct = pushProgress && pushProgress.total > 0 ? Math.round((pushProgress.current / pushProgress.total) * 100) : 0;

  return <div className="panel export-panel"><span className="overline">05 / done</span><div className="export-mark"><Check size={24} /></div><h2>Your repo is ready.</h2><p>{files.length} files, organized and packaged. Download the ZIP, or connect GitHub to push directly.</p>
    <div className="export-actions">
      <button className="primary-action big" onClick={onDownload}><Download size={16} /> Download {name || 'project'}.zip</button>
      {ghUser ? (<button className="gh-push-btn" onClick={onPushGitHub} disabled={ghPushing}>{ghPushing ? <Loader2 size={15} className="spin" /> : <Github size={15} />}{ghPushing ? 'Pushing...' : `Push to ${ghUser.login}/${name}`}</button>)
      : (<>
        {!showTokenInput ? (<>
          <button className="gh-push-btn" onClick={onConnectGitHub}><Link2 size={15} /> Connect via OAuth</button>
          <button className="gh-push-btn" onClick={() => setShowTokenInput(true)}><Github size={15} /> Use fine-grained token</button>
        </>) : (
          <div className="token-input-row">
            <input type="password" className="token-input" placeholder="ghp_... or github_pat_..." value={tokenInput} onChange={e => setTokenInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') onTokenConnect(); }} autoFocus />
            <button className="gh-push-btn" onClick={onTokenConnect} disabled={tokenConnecting || !tokenInput.trim()}>{tokenConnecting ? <Loader2 size={14} className="spin" /> : <Check size={14} />} Connect</button>
            <button className="quiet-action" onClick={() => { setShowTokenInput(false); setTokenInput(''); }}>Cancel</button>
          </div>
        )}
      </>)}
    </div>

    {/* Permission badge */}
    {ghUser && (<>
      <button className="perm-toggle" onClick={() => setShowPermissions(!showPermissions)}><Shield size={13} />{showPermissions ? 'Hide permissions' : 'Token permissions'}</button>
      {showPermissions && (<div className="perm-card">
        {permChecks.length > 0 ? permChecks.map((c, i) => <div key={i} className={`perm-row ${c.ok ? 'ok' : 'warn'}`}><span className="perm-dot" /><span className="perm-label">{c.label}</span><span className="perm-detail">{c.detail}</span></div>)
        : <div className="perm-row warn"><span className="perm-dot" /><span className="perm-label">Checking...</span><span className="perm-detail">Probing token permissions...</span></div>}
        {tokenPermissions && !tokenPermissions.scopes.length && tokenPermissions.contents !== 'write' && (<div className="perm-requirements">
          <div className="perm-req-title">Required permissions to push:</div>
          <div className="perm-req-list">
            <span className="perm-req-item ok">✓ Metadata → Read-only</span>
            <span className="perm-req-item missing">✗ Contents → Read and Write</span>
            {orgName.trim() && <span className="perm-req-item missing">✗ Organization → Admin:org (for creating under {orgName.trim()})</span>}
          </div>
          <div className="perm-req-link">Edit token at <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noreferrer">github.com/settings/personal-access-tokens</a></div>
        </div>)}
      </div>)}
    </>)}

    {/* Advanced settings (org, commit message) */}
    {ghUser && (<>
      <button className="perm-toggle" onClick={() => setShowAdvanced(!showAdvanced)}><Code2 size={13} />{showAdvanced ? 'Hide advanced' : 'Advanced settings'}</button>
      {showAdvanced && (<div className="advanced-card">
        <label className="adv-label">COMMIT MESSAGE
          <input className="adv-input" value={commitMessage} onChange={e => setCommitMessage(e.target.value)} placeholder="Initial commit via RepoGen V3" />
        </label>
        {!showOrgInput ? (<button className="quiet-action" onClick={() => setShowOrgInput(true)}>Create under organization</button>)
        : (<div className="org-row">
          <input className="adv-input org-input" value={orgName} onChange={e => setOrgName(e.target.value)} placeholder="organization-name" autoFocus />
          <button className="quiet-action" onClick={() => { setShowOrgInput(false); setOrgName(''); }}><X size={13} /></button>
        </div>)}
        {orgName.trim() && <span className="adv-hint">Repo will be created under <b>{orgName.trim()}</b>/{name || 'project'}</span>}
      </div>)}
    </>)}

    {/* Push progress */}
    {ghPushing && pushProgress && (<div className="push-progress">
      <div className="progress-header">
        <span className="progress-phase">{pushProgress.phase === 'fetching' ? 'Scanning repo...' : pushProgress.phase === 'pushing' ? `Pushing files...` : pushProgress.phase === 'deleting' ? 'Cleaning up...' : 'Done!'}</span>
        <span className="progress-count">{pushProgress.total > 0 ? `${pushProgress.current}/${pushProgress.total}` : ''}</span>
      </div>
      <div className="progress-bar"><div className="progress-fill" style={{ width: `${progressPct}%` }} /></div>
      <span className="progress-file">{pushProgress.currentFile}</span>
      {pushProgress.error && <span className="progress-error"><Triangle size={12} /> {pushProgress.error}</span>}
    </div>)}

    {ghPushResult?.success && <div className="gh-success"><Check size={15} /><span>Pushed to <a href={ghPushResult.url} target="_blank" rel="noreferrer">{ghPushResult.url}</a></span></div>}
    {ghPushResult?.error && <div className="gh-error" role="alert"><Triangle size={15} /><span style={{whiteSpace:'pre-line'}}>{ghPushResult.error}</span></div>}
    <button className="quiet-action" onClick={onReset}>Start over</button>
  </div>;
}

export default App;
