import { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import { ArrowDown, Box, Check, ChevronRight, Code2, Download, FileCode2, Folder, Github, Link2, Loader2, LogOut, UploadCloud, Triangle } from 'lucide-react';
import { detectStackLocally, IngestedFile, mergeFiles, parsePastedContent, scaffoldFiles, toFileTree } from './services/ingestion';
import { connectGitHub, getToken, getGitHubUser, createRepo, pushFiles, GitHubUser } from './services/githubAuth';

/* ── Scroll reveal (ui-ux-pro-max-skill: subtle tier, 300-400ms, power1.out) ── */
function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) { el.classList.add('visible'); return; }
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.classList.add('visible'); obs.disconnect(); } }, { threshold: 0.15 });
    obs.observe(el); return () => obs.disconnect();
  }, []);
  return ref;
}

/* ── Animated Walkthrough (5 frames cycling in the hero) ── */
function Walkthrough() {
  return <div className="walkthrough">
    <div className="walkthrough-bar">
      <span className="walkthrough-dot" /><span className="walkthrough-dot" /><span className="walkthrough-dot" />
      <span className="walkthrough-title">repo preview</span>
    </div>
    <div className="walkthrough-frames">
      <div className="walkthrough-frame">
        <span className="frame-label">01 / intake</span>
        <p className="frame-heading">Paste your code.</p>
        <div className="frame-code"><span className="kw">import</span> {'{'} useState {'}'} <span className="kw">from</span> <span className="str">'react'</span>;{'\n\n'}<span className="kw">export default function</span> <span className="fn">App</span>() {'{\n'}  <span className="kw">const</span> [count, setCount] = <span className="fn">useState</span>(0);{'\n'}  <span className="kw">return</span> (&lt;<span className="fn">main</span>&gt;{'\n'}    &lt;<span className="fn">h1</span>&gt;Count: {'{count}'}&lt;/<span className="fn">h1</span>&gt;{'\n'}    &lt;<span className="fn">button</span> onClick={'{'}() =&gt; <span className="fn">setCount</span>(c =&gt; c + 1){'}'}&gt;+1&lt;/<span className="fn">button</span>&gt;{'\n'}  &lt;/<span className="fn">main</span>&gt;);{'\n'}{'}'}</div>
      </div>
      <div className="walkthrough-frame">
        <span className="frame-label">02 / detect</span>
        <p className="frame-heading">What we picked up.</p>
        <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
          <div className="frame-badge">TypeScript</div>
          <div className="frame-badge">React</div>
          <div className="frame-badge">frontend</div>
        </div>
        <div className="frame-code"><span className="hi">60% confidence</span> · 1 file · 0 issues{'\n\n'}Detection based on: import syntax, React hooks,{'\n'}JSX return, .tsx file extension.</div>
      </div>
      <div className="walkthrough-frame">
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
      </div>
      <div className="walkthrough-frame">
        <span className="frame-label">04 / configure</span>
        <p className="frame-heading">Name it and review warnings.</p>
        <div className="frame-code"><span className="hi">CLEAN</span> — no issues found{'\n\n'}✓  README, .gitignore, env template, LICENSE{'\n'}✓  Duplicate files and unsafe paths filtered{'\n'}✓  No hardcoded secrets detected</div>
      </div>
      <div className="walkthrough-frame">
        <span className="frame-label">05 / done</span>
        <p className="frame-heading">Your repo is ready.</p>
        <div className="frame-code"><span className="hi">6 files</span>, organized and packaged.{'\n\n'}my-project.zip{'\n'}├── .env.example{'\n'}├── .gitignore{'\n'}├── LICENSE{'\n'}├── README.md{'\n'}├── SECURITY.md{'\n'}└── src/index.ts</div>
      </div>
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

  // GitHub state
  const [ghUser, setGhUser] = useState<GitHubUser | null>(null);
  const [ghToken, setGhToken] = useState<string | null>(null);
  const [ghConnecting, setGhConnecting] = useState(false);
  const [ghPushing, setGhPushing] = useState(false);
  const [ghPushResult, setGhPushResult] = useState<{ success: boolean; url?: string; error?: string } | null>(null);

  const detected = useMemo(() => detectStackLocally(files), [files]);
  const tree = useMemo(() => toFileTree(files), [files]);
  const selectedContent = fileContents[selectedPath] ?? files.find(file => file.path === selectedPath)?.content ?? '';
  const securityFindings = files.filter(file => /(?:api[_-]?key|secret|password|token)\s*[:=]\s*["'][^"']+/i.test(file.content) || /(^|\/)\.env$/.test(file.path));

  // Check for GitHub OAuth callback on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const state = params.get('state');
    if (params.get('github_connected') === '1' && state) {
      getToken(state).then(token => {
        if (token) {
          setGhToken(token);
          getGitHubUser(token).then(u => setGhUser(u));
        }
        window.history.replaceState({}, '', window.location.pathname);
      });
    }
  }, []);

  const handleGhConnect = async () => {
    setGhConnecting(true);
    try {
      const { state } = await connectGitHub();
      const token = await getToken(state);
      if (token) {
        setGhToken(token);
        const user = await getGitHubUser(token);
        setGhUser(user);
      }
    } catch (err) {
      console.error('GitHub connect failed:', err);
    } finally { setGhConnecting(false); }
  };

  const handleGhDisconnect = () => { setGhToken(null); setGhUser(null); };

  const handlePushToGitHub = async () => {
    if (!ghToken) { handleGhConnect(); return; }
    setGhPushing(true); setGhPushResult(null);
    try {
      const filePayload = files.map(f => ({ path: f.path, content: fileContents[f.path] ?? f.content }));
      const repo = await createRepo(ghToken, name, description, true);
      const result = await pushFiles(ghToken, repo.owner, repo.name, filePayload, `Initial commit via RepoGen V3`);
      setGhPushResult({ success: true, url: result.url });
    } catch (err: any) {
      setGhPushResult({ success: false, error: err.message || 'Push failed' });
    } finally { setGhPushing(false); }
  };

  const ingest = (newFiles: IngestedFile[], newIssues = issues) => {
    const merged = mergeFiles([...files, ...newFiles]);
    setFiles(merged.files); setIssues([...newIssues, ...merged.issues]);
    if (!selectedPath && merged.files[0]) setSelectedPath(merged.files[0].path);
    setStage('signal');
  };
  const analyzePaste = () => { if (!input.trim()) return; ingest(parsePastedContent(input).files, parsePastedContent(input).issues); };
  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const uploaded: IngestedFile[] = [];
    for (const file of [...(event.target.files || [])]) {
      if (file.name.toLowerCase().endsWith('.zip')) {
        try { const zip = await JSZip.loadAsync(await file.arrayBuffer()); for (const entry of Object.values(zip.files)) { if (!entry.dir) uploaded.push({ path: entry.name.replace(/^[^/]+\//, ''), content: await entry.async('text'), source: 'archive' }); } }
        catch { setIssues(prev => [...prev, { severity: 'error', message: `Could not read ${file.name} as a ZIP archive.` }]); }
      } else { uploaded.push({ path: file.webkitRelativePath || file.name, content: await file.text(), source: 'upload' }); }
    }
    ingest(uploaded);
  };
  const prepare = () => { const prepared = scaffoldFiles(name, description, detected, [...files]); const merged = mergeFiles(prepared); setFiles(merged.files); setIssues([...issues, ...merged.issues]); setStage('review'); if (!selectedPath && merged.files[0]) setSelectedPath(merged.files[0].path); };
  const download = async () => {
    const zip = new JSZip(); files.forEach(file => zip.file(file.path, fileContents[file.path] ?? file.content));
    zip.file('REPOGEN_REPORT.md', `# RepoGen V3 report\n\n- Stack: ${detected.language} / ${detected.framework}\n- Files: ${files.length}\n- Security findings: ${securityFindings.length}\n`);
    const blob = await zip.generateAsync({ type: 'blob' }); const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = `${name || 'project'}.zip`; a.click(); URL.revokeObjectURL(url); setStage('export');
  };
  const go = (next: Stage) => setStage(next);
  const stageIndex = stages.findIndex(item => item.id === stage);

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#top"><span className="brand-mark"><Box size={14} /></span><span>REPOGEN <b>V3</b></span></a>
      <div className="topbar-note"><span className="live-dot" /> BROWSER-LOCAL</div>
      <div className="topbar-actions">
        {ghUser ? (
          <div className="gh-user-badge">
            <img src={ghUser.avatar_url} alt={ghUser.login} className="gh-avatar" />
            <span className="gh-login">{ghUser.login}</span>
            <button className="gh-disconnect" onClick={handleGhDisconnect} title="Disconnect"><LogOut size={13} /></button>
          </div>
        ) : (
          <button className="gh-connect-btn" onClick={handleGhConnect} disabled={ghConnecting}>
            {ghConnecting ? <Loader2 size={14} className="spin" /> : <Github size={14} />}
            {ghConnecting ? 'Connecting...' : 'Connect GitHub'}
          </button>
        )}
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
        <aside className="rail">
          <div className="rail-label">Steps</div>
          {stages.map((item, index) => <button key={item.id} className={`rail-step ${stage === item.id ? 'active' : ''} ${stageIndex > index ? 'done' : ''}`} onClick={() => go(item.id)}><span>{item.eyebrow}</span><b>{item.label}</b>{index < stages.length - 1 && <i />}</button>)}
        </aside>
        <div className="work-area">
          {stage === 'intake' && <Intake input={input} setInput={setInput} onAnalyze={analyzePaste} onUpload={handleUpload} />}
          {stage === 'signal' && <Signal detected={detected} files={files} issues={issues} onPrepare={prepare} onBack={() => go('intake')} />}
          {stage === 'review' && <Review tree={tree} selectedPath={selectedPath} setSelectedPath={setSelectedPath} content={selectedContent} onChange={(content) => setFileContents(prev => ({ ...prev, [selectedPath]: content }))} onNext={() => go('harden')} onBack={() => go('signal')} />}
          {stage === 'harden' && <Harden name={name} setName={setName} description={description} setDescription={setDescription} findings={securityFindings} issues={issues} onShip={download} onBack={() => go('review')} />}
          {stage === 'export' && <Export name={name} files={files} onDownload={download} onReset={() => { setFiles([]); setInput(''); setStage('intake'); }} ghUser={ghUser} ghPushing={ghPushing} ghPushResult={ghPushResult} onPushGitHub={handlePushToGitHub} onConnectGitHub={handleGhConnect} />}
        </div>
      </section>
    </main>
    <footer><span>REPOGEN V3</span><span>PASTE CODE. GET A REPO.</span><span>© 2026</span></footer>
  </div>;
}

function Intake({ input, setInput, onAnalyze, onUpload }: { input: string; setInput: (v: string) => void; onAnalyze: () => void; onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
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

function renderTree(nodes: ReturnType<typeof toFileTree>, selected: string, setSelected: (p: string) => void, depth = 0): JSX.Element { return <>{nodes.map(node => <div key={node.id}><button className={`tree-row ${node.id === selected ? 'selected' : ''}`} style={{ paddingLeft: 14 + depth * 16 }} onClick={() => node.type === 'file' && setSelected(node.id)}>{node.type === 'folder' ? <Folder size={13} /> : <FileCode2 size={13} />}<span>{node.name}</span></button>{node.children && renderTree(node.children, selected, setSelected, depth + 1)}</div>)}</>; }

function Review({ tree, selectedPath, setSelectedPath, content, onChange, onNext, onBack }: { tree: ReturnType<typeof toFileTree>; selectedPath: string; setSelectedPath: (p: string) => void; content: string; onChange: (v: string) => void; onNext: () => void; onBack: () => void }) {
  const r1 = useReveal();
  return <div className="panel">
    <div ref={r1} className="reveal panel-heading"><div><span className="overline">03 / files</span><h2>Check the structure.</h2></div><span className="panel-index">{tree.length} ROOT NODES</span></div>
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

function Export({ name, files, onDownload, onReset, ghUser, ghPushing, ghPushResult, onPushGitHub, onConnectGitHub }: {
  name: string; files: IngestedFile[]; onDownload: () => void; onReset: () => void;
  ghUser: GitHubUser | null; ghPushing: boolean;
  ghPushResult: { success: boolean; url?: string; error?: string } | null;
  onPushGitHub: () => void; onConnectGitHub: () => void;
}) {
  const r1 = useReveal();
  return <div ref={r1} className="reveal panel export-panel"><span className="overline">05 / done</span><div className="export-mark"><Check size={24} /></div><h2>Your repo is ready.</h2><p>{files.length} files, organized and packaged. Download the ZIP, or connect GitHub to push directly.</p>
    <div className="export-actions">
      <button className="primary-action big" onClick={onDownload}><Download size={16} /> Download {name || 'project'}.zip</button>
      {ghUser ? (
        <button className="gh-push-btn" onClick={onPushGitHub} disabled={ghPushing}>
          {ghPushing ? <Loader2 size={15} className="spin" /> : <Github size={15} />}
          {ghPushing ? 'Pushing...' : `Push to ${ghUser.login}/${name}`}
        </button>
      ) : (
        <button className="gh-push-btn" onClick={onConnectGitHub}><Link2 size={15} /> Connect GitHub to push</button>
      )}
    </div>
    {ghPushResult?.success && <div className="gh-success"><Check size={15} /><span>Pushed to <a href={ghPushResult.url} target="_blank" rel="noreferrer">{ghPushResult.url}</a></span></div>}
    {ghPushResult?.error && <div className="gh-error"><Triangle size={15} /><span>{ghPushResult.error}</span></div>}
    <button className="quiet-action" onClick={onReset}>Start over</button>
  </div>;
}

export default App;
