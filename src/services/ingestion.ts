import { FileNode, FileType } from '../types';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface IngestedFile {
  path: string;
  content: string;
  source: 'paste' | 'upload' | 'archive';
  language?: string;
}

export interface IngestionIssue {
  severity: 'error' | 'warning';
  message: string;
  path?: string;
}

export interface IngestionResult {
  files: IngestedFile[];
  issues: IngestionIssue[];
}

// ── Language mapping ──────────────────────────────────────────────────────────

const LANGUAGE_EXTENSIONS: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java',
  html: 'html', css: 'css', scss: 'scss', less: 'less', json: 'json',
  md: 'markdown', yml: 'yaml', yaml: 'yaml', sql: 'sql', sh: 'shell',
  bash: 'shell', zsh: 'shell', c: 'c', cpp: 'cpp', h: 'c', hpp: 'cpp',
  cs: 'csharp', swift: 'swift', kt: 'kotlin', dart: 'dart',
  php: 'php', lua: 'lua', r: 'r', ex: 'elixir', exs: 'elixir',
  toml: 'toml', ini: 'ini', env: 'dotenv', dockerfile: 'dockerfile',
};

export const languageFromPath = (path: string): string | undefined => {
  const base = path.split('/').pop()?.toLowerCase() || '';
  if (base === 'dockerfile') return 'dockerfile';
  const extension = base.split('.').pop();
  return extension ? LANGUAGE_EXTENSIONS[extension] : undefined;
};

export const safePath = (value: string): string | null => {
  const normalized = value.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '');
  if (!normalized || normalized.split('/').some(part => part === '..' || part.toLowerCase() === '.git')) return null;
  if (normalized.includes('\0') || normalized.length > 240) return null;
  return normalized;
};

// ── Code pattern detection ────────────────────────────────────────────────────

const looksLikeCode = (content: string) =>
  /(?:import\s|export\s|function\s|const\s+\w+\s*=|class\s+\w+|<\w+[^>]*>|from\s+\w+\s+import|def\s+\w+|package\s+\w+|require\s*\(|module\.exports|interface\s+\w+|type\s+\w+\s*=)/m.test(content);

const CODE_FILE_EXTENSIONS = /\.(ts|tsx|js|jsx|py|go|rs|java|html|css|scss|json|md|yml|yaml|sql|sh|c|cpp|h|hpp|cs|swift|kt|dart|php|lua|r|ex|exs|toml|ini|env|dockerfile)$/i;

/** Detect if a line looks like a file path in a directory listing */
const looksLikeFilePath = (line: string): boolean => {
  const trimmed = line.trim();
  // Tree output: ├── path, ├── src/, etc.
  if (/^[│├└─\s]+[\w./-]+$/.test(trimmed)) return true;
  // ls -R output: path:
  if (/^[\w./-]+\/?$/.test(trimmed) && !/^[A-Z]:/.test(trimmed)) return true;
  // Plain path
  if (CODE_FILE_EXTENSIONS.test(trimmed) && trimmed.includes('/')) return true;
  // Just a filename with extension
  if (CODE_FILE_EXTENSIONS.test(trimmed) && !trimmed.includes(' ')) return true;
  return false;
};

/** Extract a clean file path from a tree/ls line */
const cleanTreePath = (line: string): string | null => {
  // Remove tree characters: │ ├ └ ─ and leading whitespace
  let cleaned = line.replace(/[│├└─\s]+/, '').trim();
  // Remove trailing / for directories
  cleaned = cleaned.replace(/\/$/, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') return null;
  return safePath(cleaned);
};

// ── Paste parser ──────────────────────────────────────────────────────────────

export const parsePastedContent = (input: string): IngestionResult => {
  const files: IngestedFile[] = [];
  const issues: IngestionIssue[] = [];
  const usedPaths = new Set<string>();
  let snippetIndex = 0;

  const addFile = (path: string, content: string, lang?: string) => {
    const safe = safePath(path);
    if (!safe) {
      issues.push({ severity: 'error', message: `Skipped unsafe path: ${path}` });
      return;
    }
    if (usedPaths.has(safe)) {
      issues.push({ severity: 'warning', message: `Duplicate path ignored: ${safe}`, path: safe });
      return;
    }
    usedPaths.add(safe);
    files.push({ path: safe, content: content.trimEnd(), source: 'paste', language: lang || languageFromPath(safe) });
  };

  // ── Strategy 1: Markdown fenced code blocks ──
  const fence = /```([\w+#.-]*)\s*\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(input))) {
    const language = match[1].toLowerCase();

    // Extract only the lines immediately before this fence (last 10 lines max)
    // to avoid picking up filenames from earlier code blocks.
    const before = input.slice(0, match.index);
    const beforeLines = before.split('\n');
    const recentLines = beforeLines.slice(-10).join('\n');

    // Try each path-detection pattern, returning the LAST match (most recent reference)
    let detectedPath: string | null = null;

    // Pattern 1: Markdown heading — ## `path`, ## path, **path**, - `path`
    // Extract heading lines, then strip formatting to get the path
    const headingLineRe = /(?:^|\n)\s*(?:#{1,6}\s+|\*\*|[-*]\s+)(.+?)\s*(?:\n|$)/gim;
    const headingMatches = [...recentLines.matchAll(headingLineRe)];
    // Process in reverse (most recent first), take first valid path
    for (let i = headingMatches.length - 1; i >= 0 && !detectedPath; i--) {
      const raw = headingMatches[i][1].trim();
      // Strip wrapping backticks, asterisks, quotes
      const cleaned = raw.replace(/^[`"']+|[`"']+$/g, '').replace(/^\*+|\*+$/g, '').trim();
      // Must look like a file path and not be already extracted
      if (usedPaths.has(cleaned)) continue;
      // Has an extension OR is a known extensionless file
      if (/^[\w][\w./-]*\.[\w]+$/.test(cleaned) ||
          /^[A-Z][a-z]+(?:File|file|\.lock|config)$/.test(cleaned) ||
          /^(?:Dockerfile|Makefile|Gemfile|Procfile|Vagrantfile|CMakeLists\.txt|\.env|\.gitignore|\.dockerignore|\.editorconfig|LICENSE|CONTRIBUTING|SECURITY)$/i.test(cleaned)) {
        detectedPath = cleaned;
      }
    }

    // Pattern 2: Explicit label — File: path, Filename: path, etc.
    if (!detectedPath) {
      const labelMatches = [...recentLines.matchAll(
        /(?:file|filename|path|src|source|module)\s*[:=]\s*[`"']?([\w./-]+\.[\w]+)/gi
      )];
      for (let i = labelMatches.length - 1; i >= 0 && !detectedPath; i--) {
        const p = labelMatches[i][1];
        if (!usedPaths.has(p)) detectedPath = p;
      }
    }

    // Pattern 3: Standalone path on its own line (just a filename with extension)
    if (!detectedPath) {
      const standaloneMatches = [...recentLines.matchAll(
        /(?:^|\n)\s*([\w./-]+\.(?:ts|tsx|js|jsx|py|go|rs|java|html|css|json|md|yml|yaml|toml|sh|c|cpp|h|dart|php|rb|swift|kt))\s*(?:\n|$)/gim
      )];
      for (let i = standaloneMatches.length - 1; i >= 0 && !detectedPath; i--) {
        const p = standaloneMatches[i][1];
        if (!usedPaths.has(p)) detectedPath = p;
      }
    }

    let path: string;
    if (detectedPath) {
      path = detectedPath;
    } else {
      // Infer extension from language tag
      const extMap: Record<string, string> = {
        python: 'py', py: 'py', typescript: 'ts', ts: 'ts', tsx: 'tsx',
        javascript: 'js', js: 'js', jsx: 'jsx', go: 'go', golang: 'go',
        rust: 'rs', rs: 'rs', java: 'java', html: 'html', css: 'css',
        json: 'json', yaml: 'yml', yml: 'yml', sh: 'sh', bash: 'sh',
        dockerfile: 'Dockerfile', docker: 'Dockerfile',
      };
      const ext = extMap[language] || 'txt';
      path = `src/snippet-${++snippetIndex}.${ext}`;
    }

    addFile(path, match[2], languageFromPath(path) || language);
  }

  // ── Strategy 2: Directory tree / file listing ──
  if (files.length === 0 && input.trim()) {
    const lines = input.split('\n');
    const treeLines: string[] = [];
    let consecutivePaths = 0;

    for (const line of lines) {
      if (looksLikeFilePath(line)) {
        consecutivePaths++;
        treeLines.push(line);
      } else if (consecutivePaths >= 2) {
        break; // Stop if we hit non-path content after a run of paths
      } else {
        consecutivePaths = 0;
        treeLines.length = 0;
      }
    }

    if (treeLines.length >= 2) {
      // Collect all file paths from the tree
      const treeFilePaths: string[] = [];
      for (const line of treeLines) {
        const p = cleanTreePath(line);
        if (p && CODE_FILE_EXTENSIONS.test(p)) {
          treeFilePaths.push(p);
        }
      }

      if (treeFilePaths.length > 0) {
        // Try to find code content for each file in the rest of the input
        const afterTreeStart = input.indexOf(treeLines[treeLines.length - 1]) + treeLines[treeLines.length - 1].length;
        const afterTree = input.slice(afterTreeStart);

        let foundCode = false;
        for (const filePath of treeFilePaths) {
          // Try to find content for this file in the remaining input
          const escapedPath = filePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const contentMatch = afterTree.match(
            new RegExp(`(?:${escapedPath}[^\\n]*\\n)([\\s\\S]*?)(?=\\n(?:[│├└]|$)|\\n\\n[\\s\\S]*?(?:\\n(?:[│├└]|$)|$))`)
          );
          if (contentMatch?.[1]?.trim()) {
            addFile(filePath, contentMatch[1]);
            foundCode = true;
          }
        }

        // If no code was found alongside the tree, create empty placeholder files
        if (!foundCode) {
          for (const filePath of treeFilePaths) {
            addFile(filePath, '');
          }
        }
      }
    }
  }

  // ── Strategy 3: "// File: path" or "--- path ---" separated blocks ──
  if (files.length === 0 && input.trim()) {
    const fileBlockPattern = /(?:(?:^|\n)\/\/\s*(?:File|Path|Source)\s*:\s*([\w./-]+)\s*\n([\s\S]*?))|(?:(?:^|\n)---\s*([\w./-]+)\s*---\s*\n([\s\S]*?))/gi;
    let blockMatch: RegExpExecArray | null;
    while ((blockMatch = fileBlockPattern.exec(input))) {
      const path = blockMatch[1] || blockMatch[3];
      const content = blockMatch[2] || blockMatch[4];
      if (path && content?.trim()) {
        addFile(path, content);
      }
    }
  }

  // ── Strategy 4: Single file with no fences ──
  if (files.length === 0 && input.trim()) {
    if (!looksLikeCode(input)) {
      issues.push({ severity: 'warning', message: 'The pasted text does not contain recognizable source-code patterns.' });
    }
    // Try to detect the language from content
    let ext = 'ts';
    if (/\bdef\s+\w+\s*\(/.test(input) || /\bimport\s+\w+/.test(input) && /:\s*\w+/.test(input)) ext = 'py';
    else if (/\bfunc\s+\w+/.test(input) || /\bpackage\s+\w+/.test(input)) ext = 'go';
    else if (/\bfn\s+\w+/.test(input) || /\blet\s+mut\b/.test(input)) ext = 'rs';
    else if (/<\w+[\s>]/.test(input) && /className|onClick|useState/.test(input)) ext = 'tsx';
    else if (/<\w+[\s>]/.test(input)) ext = 'html';
    else if (/(?:background|color|margin|padding)\s*:/.test(input)) ext = 'css';
    else if (/console\.log|require\(|module\.exports/.test(input)) ext = 'js';

    addFile(`src/index.${ext}`, input.trim());
  }

  return { files, issues };
};

// ── File merger ───────────────────────────────────────────────────────────────

export const mergeFiles = (entries: IngestedFile[]): IngestionResult => {
  const issues: IngestionIssue[] = [];
  const byPath = new Map<string, IngestedFile>();
  for (const entry of entries) {
    const path = safePath(entry.path);
    if (!path) {
      issues.push({ severity: 'error', message: 'Skipped an unsafe file path.', path: entry.path });
      continue;
    }
    const normalized = { ...entry, path, language: entry.language || languageFromPath(path) };
    const existing = byPath.get(path);
    if (existing && existing.content !== normalized.content) {
      issues.push({ severity: 'warning', message: 'Multiple sources contain different content for this path; the latest entry is selected.', path });
    }
    byPath.set(path, normalized);
  }
  return { files: [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path)), issues };
};

// ── Stack detection ───────────────────────────────────────────────────────────

export interface DetectedStack {
  language: string;
  framework: string;
  projectType: string;
  confidence: number;
  files: number;
  packageManager: string;
  hasTests: boolean;
  hasDocker: boolean;
  hasCI: boolean;
  hasEnv: boolean;
  entryPoints: string[];
  dependencies: string[];
}

export const detectStackLocally = (files: IngestedFile[]): DetectedStack => {
  const text = files.map(file => `${file.path}\n${file.content}`).join('\n');
  const names = files.map(file => file.path.toLowerCase());
  const allPaths = files.map(f => f.path);

  // ── Language ──
  const extCounts: Record<string, number> = {};
  for (const name of names) {
    const ext = name.split('.').pop() || '';
    if (LANGUAGE_EXTENSIONS[ext]) extCounts[LANGUAGE_EXTENSIONS[ext]] = (extCounts[LANGUAGE_EXTENSIONS[ext]] || 0) + 1;
  }
  const language = Object.entries(extCounts).sort((a, b) => b[1] - a[1])[0]?.[1]
    ? Object.entries(extCounts).sort((a, b) => b[1] - a[1])[0][0]
    : 'Unknown';
  const langCapitalized = language === 'typescript' ? 'TypeScript'
    : language === 'javascript' ? 'JavaScript'
    : language === 'csharp' ? 'C#'
    : language === 'cpp' ? 'C++'
    : language.charAt(0).toUpperCase() + language.slice(1);

  // ── Framework ──
  let framework = langCapitalized;
  if (/from ['"]next[/'"]/.test(text) || /next[/'"]\s*:/.test(text) || names.some(p => p.includes('next.config'))) framework = 'Next.js';
  else if (/from ['"]nuxt[/'"]/.test(text) || names.some(p => p.includes('nuxt.config'))) framework = 'Nuxt';
  else if (/from ['"]react['"]/.test(text) || /from ['"]react\//.test(text) || names.some(p => p.endsWith('.tsx') || p.endsWith('.jsx'))) framework = 'React';
  else if (/from ['"]vue['"]/.test(text) || /from ['"]vue\//.test(text) || names.some(p => p.includes('.vue'))) framework = 'Vue';
  else if (/from ['"]svelte['"]/.test(text) || names.some(p => p.endsWith('.svelte'))) framework = 'Svelte';
  else if (/\bexpress\b/.test(text) && /require\(['"]express['"]\)|from ['"]express['"]/.test(text)) framework = 'Express';
  else if (/\bnest/.test(text) && /from ['"]@nestjs/.test(text)) framework = 'NestJS';
  else if (/\bfastify/.test(text) || /from ['"]fastify['"]/.test(text)) framework = 'Fastify';
  else if (/\bflask\b/.test(text) || /from flask/.test(text)) framework = 'Flask';
  else if (/\bdjango\b/.test(text) || /from django/.test(text)) framework = 'Django';
  else if (/\bfastapi\b/.test(text) || /from fastapi/.test(text)) framework = 'FastAPI';
  else if (/\bactix/.test(text) || /use actix_web/.test(text)) framework = 'Actix';
  else if (/\baxum/.test(text) || /use axum/.test(text)) framework = 'Axum';
  else if (/\bgin\b/.test(text) || /github\.com\/gin-gonic/.test(text)) framework = 'Gin';
  else if (/\bfiber\b/.test(text) || /github\.com\/gofiber/.test(text)) framework = 'Fiber';
  else if (/\bspring/.test(text) && /\.java$/.test(names.join(''))) framework = 'Spring Boot';

  // ── Project type ──
  let projectType = 'library';
  if (/express|flask|fastapi|django|listen\(|app\.(get|post|put|delete)\(|Server\(/i.test(text)) projectType = 'backend';
  else if (/react|vue|next|nuxt|svelte|<html|<div|<main|<app-/i.test(text)) projectType = 'frontend';
  else if (/(?:app|main)\.(tsx?|jsx?)$/.test(names.join('')) && /router|route/.test(text)) projectType = 'fullstack';
  else if (/commander|yargs|cac\b|clipanion/.test(text) || names.some(p => p.includes('cli'))) projectType = 'cli';
  else if (/main\.go$/.test(names.join(''))) projectType = 'backend';

  // ── Package manager ──
  let packageManager = 'npm';
  if (names.some(p => p.includes('yarn.lock'))) packageManager = 'yarn';
  else if (names.some(p => p.includes('pnpm-lock'))) packageManager = 'pnpm';
  else if (names.some(p => p.includes('bun.lockb'))) packageManager = 'bun';
  else if (names.some(p => p.includes('poetry.lock') || p.includes('pyproject.toml'))) packageManager = 'pip';
  else if (names.some(p => p.includes('go.sum'))) packageManager = 'go mod';
  else if (names.some(p => p.includes('Cargo.lock'))) packageManager = 'cargo';

  // ── Feature detection ──
  const hasTests = names.some(p => p.includes('.test.') || p.includes('.spec.') || p.includes('test_') || p.includes('_test.') || p.includes('__tests__'));
  const hasDocker = names.some(p => p.includes('dockerfile') || p.includes('docker-compose'));
  const hasCI = names.some(p => p.includes('.github/workflows') || p.includes('.gitlab-ci') || p.includes('.circleci'));
  const hasEnv = names.some(p => p.includes('.env'));

  // ── Entry points ──
  const entryPoints: string[] = [];
  if (names.some(p => p.endsWith('main.ts') || p.endsWith('main.tsx'))) entryPoints.push(names.find(p => p.endsWith('main.ts') || p.endsWith('main.tsx'))!);
  if (names.some(p => p.endsWith('main.js') || p.endsWith('main.jsx'))) entryPoints.push(names.find(p => p.endsWith('main.js') || p.endsWith('main.jsx'))!);
  if (names.some(p => p.endsWith('app.ts') || p.endsWith('app.tsx'))) entryPoints.push(names.find(p => p.endsWith('app.ts') || p.endsWith('app.tsx'))!);
  if (names.some(p => p.endsWith('index.ts') || p.endsWith('index.tsx'))) entryPoints.push(names.find(p => p.endsWith('index.ts') || p.endsWith('index.tsx'))!);
  if (names.some(p => p === 'main.go')) entryPoints.push('main.go');
  if (names.some(p => p.endsWith('manage.py'))) entryPoints.push('manage.py');
  if (names.some(p => p.endsWith('app.py'))) entryPoints.push('app.py');

  // ── Dependencies (from imports) ──
  const depSet = new Set<string>();
  const importMatches = text.matchAll(/(?:from|import)\s+['"]([^'"./][^'"]*)['"]/g);
  for (const m of importMatches) {
    const pkg = m[1].split('/')[0];
    if (pkg && !pkg.startsWith('.') && !pkg.startsWith('@types')) depSet.add(pkg);
  }
  const requireMatches = text.matchAll(/require\s*\(\s*['"]([^'"./][^'"]*)['"]\s*\)/g);
  for (const m of requireMatches) {
    const pkg = m[1].split('/')[0];
    if (pkg && !pkg.startsWith('.') && !pkg.startsWith('@types')) depSet.add(pkg);
  }

  // ── Confidence ──
  const evidence = [
    allPaths.some(p => p.includes('package.json')),
    allPaths.some(p => p.includes('requirements.txt') || p.includes('pyproject.toml')),
    allPaths.some(p => p.includes('go.mod')),
    allPaths.some(p => p.includes('Cargo.toml')),
    framework !== langCapitalized,
    /import|export|def |function |class |const |let |var /.test(text),
    files.length > 1,
    hasTests,
    hasCI,
  ].filter(Boolean).length;

  return {
    language: langCapitalized,
    framework,
    projectType,
    confidence: Math.min(98, 30 + evidence * 8),
    files: files.length,
    packageManager,
    hasTests,
    hasDocker,
    hasCI,
    hasEnv,
    entryPoints,
    dependencies: [...depSet].slice(0, 20),
  };
};

// ── File tree builder ─────────────────────────────────────────────────────────

const fileNode = (path: string, content: string): FileNode => ({
  id: path,
  name: path.split('/').pop() || path,
  type: FileType.FILE,
  content,
  language: languageFromPath(path),
});

export const toFileTree = (files: IngestedFile[]): FileNode[] => {
  const roots: FileNode[] = [];
  for (const file of files) {
    const parts = file.path.split('/');
    let level = roots;
    let prefix = '';
    parts.forEach((part, index) => {
      prefix = prefix ? `${prefix}/${part}` : part;
      const existing = level.find(node => node.name === part);
      if (index === parts.length - 1) {
        if (!existing) level.push(fileNode(file.path, file.content));
      } else {
        const folder = existing || { id: prefix, name: part, type: FileType.FOLDER, children: [] };
        if (!existing) level.push(folder);
        level = folder.children || (folder.children = []);
      }
    });
  }
  return roots;
};

// ── File description analysis ─────────────────────────────────────────────────

/** Infer a human-readable description of a file based on its path and content */
const describeFile = (path: string, content: string, detected: DetectedStack): string => {
  const name = path.split('/').pop() || '';
  const dir = path.split('/').slice(0, -1).join('/');

  // Config files
  if (name === 'package.json') return 'NPM package manifest with dependencies and scripts';
  if (name === 'tsconfig.json') return 'TypeScript compiler configuration';
  if (name === 'vite.config.ts' || name === 'vite.config.js') return 'Vite build configuration';
  if (name === 'next.config.js' || name === 'next.config.mjs' || name === 'next.config.ts') return 'Next.js framework configuration';
  if (name === 'nuxt.config.ts' || name === 'nuxt.config.js') return 'Nuxt framework configuration';
  if (name === 'tailwind.config.js' || name === 'tailwind.config.ts' || name === 'tailwind.config.mjs') return 'Tailwind CSS configuration';
  if (name === 'postcss.config.js' || name === 'postcss.config.mjs') return 'PostCSS plugin configuration';
  if (name === '.eslintrc.js' || name === '.eslintrc.json' || name === 'eslint.config.js') return 'ESLint linting rules';
  if (name === '.prettierrc' || name === '.prettierrc.json' || name === 'prettier.config.js') return 'Prettier formatting configuration';
  if (name === 'requirements.txt') return 'Python dependency list';
  if (name === 'pyproject.toml') return 'Python project configuration and dependencies';
  if (name === 'go.mod') return 'Go module definition and dependencies';
  if (name === 'Cargo.toml') return 'Rust crate manifest';
  if (name === 'Makefile') return 'Build automation scripts';
  if (name === 'Dockerfile' || name === 'docker-compose.yml' || name === 'docker-compose.yaml') return 'Docker container configuration';

  // Environment and security
  if (name === '.env.example' || name === '.env') return 'Environment variable template (never commit .env)';
  if (name === '.gitignore') return 'Git ignore rules';
  if (name === '.env.local') return 'Local environment overrides (not committed)';

  // Documentation
  if (name === 'README.md') return 'Project documentation and setup instructions';
  if (name === 'LICENSE') return 'Software license';
  if (name === 'CONTRIBUTING.md') return 'Contribution guidelines';
  if (name === 'SECURITY.md') return 'Security policy and vulnerability reporting';

  // Source files — analyze content
  const isTest = /\.test\.|\.spec\.|test_|_test\./.test(name);
  const isComponent = /(?:Component|Provider|Context)/.test(content) || /export\s+(?:default\s+)?(?:function|const)\s+\w+/.test(content);
  const hasExport = /export\s+(?:default\s+)?(?:function|const|class|interface|type)/.test(content);
  const hasImport = /import\s/.test(content);
  const hasReact = /React|useState|useEffect|jsx|tsx/.test(content);
  const hasExpress = /app\.(get|post|put|delete|use)\(|express\(\)/.test(content);
  const hasRoute = /router\.(get|post|put|delete|use)\(|app\.(get|post|put|delete)\(/.test(content);
  const hasDB = /prisma|mongoose|sequelize|knex|typeorm|drizzle|pool\.query/.test(content.toLowerCase());
  const hasAuth = /auth|login|signup|token|jwt|session|password|bcrypt/.test(content.toLowerCase());

  // Generate description
  if (isTest) return `Test file for ${dir || 'the module'}`;
  if (hasRoute && hasExpress) return 'Express route handlers and API endpoints';
  if (hasAuth) return 'Authentication logic (login, signup, token management)';
  if (hasDB) return 'Database schema, models, or queries';
  if (hasReact && /export\s+default/.test(content)) return 'Main React component';
  if (hasReact) return 'React component with UI logic';
  if (hasExport && name.endsWith('.ts')) {
    const exportMatch = content.match(/export\s+(?:default\s+)?(?:function|const|class)\s+(\w+)/);
    if (exportMatch) return `Exports ${exportMatch[1]} — core module`;
    return 'TypeScript module with exports';
  }
  if (hasExport && name.endsWith('.js')) {
    const exportMatch = content.match(/export\s+(?:default\s+)?(?:function|const|class)\s+(\w+)/);
    if (exportMatch) return `Exports ${exportMatch[1]} — core module`;
    return 'JavaScript module with exports';
  }
  if (name.endsWith('.css') || name.endsWith('.scss')) return 'Stylesheet';
  if (name.endsWith('.html')) return 'HTML template';
  if (name.endsWith('.json')) return 'JSON data or configuration';

  return `${detected.language} source file`;
};

// ── Scaffolding ───────────────────────────────────────────────────────────────

/** Generate a detailed README based on actual file analysis */
const generateReadme = (
  name: string,
  description: string,
  detected: DetectedStack,
  existing: IngestedFile[],
): string => {
  const sections: string[] = [];

  // ── Title and description ──
  sections.push(`# ${name}\n`);
  if (description) {
    sections.push(`> ${description}\n`);
  }

  // ── Overview ──
  const fileDescriptions = existing
    .filter(f => !f.path.includes('.gitignore') && !f.path.includes('LICENSE'))
    .map(f => `- **\`${f.path}\`** — ${describeFile(f.path, f.content, detected)}`);

  if (fileDescriptions.length > 0) {
    sections.push('## Overview\n');
    sections.push(`This project contains **${existing.length} files** built with **${detected.framework}** (${detected.language}). `);
    sections.push(`It appears to be a **${detected.projectType}** project${detected.hasTests ? ' with tests' : ''}${detected.hasDocker ? ' and Docker support' : ''}${detected.hasCI ? ' and CI/CD configuration' : ''}.\n`);
  }

  // ── Project structure ──
  sections.push('## Project structure\n');
  sections.push('```');
  const tree = buildAsciiTree(existing.map(f => f.path));
  sections.push(tree);
  sections.push('```\n');

  // ── File descriptions ──
  if (fileDescriptions.length > 0) {
    sections.push('## Files\n');
    sections.push(...fileDescriptions, '');
  }

  // ── Stack details ──
  sections.push('## Technology\n');
  sections.push(`| Layer | Detail |`);
  sections.push(`|-------|--------|`);
  sections.push(`| Language | ${detected.language} |`);
  sections.push(`| Framework | ${detected.framework} |`);
  sections.push(`| Type | ${detected.projectType} |`);
  sections.push(`| Package manager | ${detected.packageManager} |`);
  if (detected.entryPoints.length > 0) {
    sections.push(`| Entry point | ${detected.entryPoints.map(e => `\`${e}\``).join(', ')} |`);
  }
  if (detected.dependencies.length > 0) {
    sections.push(`| Dependencies | ${detected.dependencies.slice(0, 8).join(', ')}${detected.dependencies.length > 8 ? '…' : ''} |`);
  }
  sections.push('');

  // ── Getting started ──
  sections.push('## Getting started\n');
  sections.push('### Prerequisites\n');

  if (detected.language === 'typescript' || detected.language === 'javascript') {
    sections.push('- Node.js 18+');
    sections.push(`- ${detected.packageManager === 'npm' ? 'npm 9+' : detected.packageManager}`);
  } else if (detected.language === 'python') {
    sections.push('- Python 3.10+');
    sections.push('- pip (or poetry)');
  } else if (detected.language === 'go') {
    sections.push('- Go 1.21+');
  } else if (detected.language === 'rust') {
    sections.push('- Rust toolchain (rustup)');
  } else {
    sections.push('- See project configuration for runtime requirements');
  }
  sections.push('');

  sections.push('### Install\n');
  sections.push('```bash');
  if (detected.packageManager === 'npm') sections.push('npm install');
  else if (detected.packageManager === 'yarn') sections.push('yarn install');
  else if (detected.packageManager === 'pnpm') sections.push('pnpm install');
  else if (detected.packageManager === 'bun') sections.push('bun install');
  else if (detected.packageManager === 'pip') sections.push('pip install -r requirements.txt');
  else if (detected.packageManager === 'go mod') sections.push('go mod download');
  else if (detected.packageManager === 'cargo') sections.push('cargo build');
  sections.push('```\n');

  sections.push('### Run\n');
  sections.push('```bash');
  if (detected.projectType === 'backend' || detected.projectType === 'fullstack') {
    if (detected.framework === 'Express' || detected.framework === 'NestJS' || detected.framework === 'Fastify') {
      sections.push('npm run dev');
    } else if (detected.framework === 'Flask') {
      sections.push('flask run');
    } else if (detected.framework === 'FastAPI') {
      sections.push('uvicorn main:app --reload');
    } else {
      sections.push('# Start the application');
    }
  } else if (detected.projectType === 'frontend') {
    sections.push('npm run dev');
  } else if (detected.projectType === 'cli') {
    sections.push('npm start');
  } else {
    sections.push('# Run the entry point');
  }
  sections.push('```\n');

  if (detected.hasTests) {
    sections.push('### Test\n');
    sections.push('```bash');
    if (detected.language === 'python') sections.push('pytest');
    else if (detected.language === 'rust') sections.push('cargo test');
    else if (detected.language === 'go') sections.push('go test ./...');
    else sections.push('npm test');
    sections.push('```\n');
  }

  // ── Environment variables ──
  if (detected.hasEnv) {
    sections.push('## Environment variables\n');
    sections.push('Copy `.env.example` to `.env` and fill in your values:\n');
    sections.push('```bash');
    sections.push('cp .env.example .env');
    sections.push('```\n');
    sections.push('> **Never commit `.env` files.** They are gitignored by default.\n');
  }

  // ── Scripts / commands ──
  if (detected.language === 'typescript' || detected.language === 'javascript') {
    const pkgJson = existing.find(f => f.path === 'package.json');
    if (pkgJson) {
      try {
        const pkg = JSON.parse(pkgJson.content);
        if (pkg.scripts && Object.keys(pkg.scripts).length > 0) {
          sections.push('## Scripts\n');
          sections.push('| Command | Description |');
          sections.push('|---------|-------------|');
          for (const [cmd, desc] of Object.entries(pkg.scripts)) {
            sections.push(`| \`npm run ${cmd}\` | ${desc} |`);
          }
          sections.push('');
        }
      } catch { /* ignore parse errors */ }
    }
  }

  // ── License ──
  sections.push('## License\n');
  sections.push('See [LICENSE](LICENSE) for details.\n');

  return sections.join('\n');
};

/** Build an ASCII directory tree from a list of file paths */
const buildAsciiTree = (paths: string[]): string => {
  const root: Record<string, any> = {};
  for (const p of paths) {
    const parts = p.split('/');
    let node = root;
    for (const part of parts) {
      if (!node[part]) node[part] = {};
      node = node[part];
    }
  }

  const lines: string[] = [];
  const render = (obj: Record<string, any>, prefix: string, isLast: boolean) => {
    const entries = Object.entries(obj);
    entries.forEach(([key, val], i) => {
      const last = i === entries.length - 1;
      const connector = last ? '└── ' : '├── ';
      const isDir = Object.keys(val).length > 0;
      lines.push(`${prefix}${connector}${isDir ? key + '/' : key}`);
      if (isDir) {
        render(val, prefix + (last ? '    ' : '│   '), last);
      }
    });
  };

  lines.push(`${paths.length > 0 ? paths[0].split('/')[0] + '/' : '.'}`);
  const topLevel: Record<string, any> = {};
  for (const p of paths) {
    const parts = p.split('/');
    const key = parts[0];
    if (!topLevel[key]) topLevel[key] = {};
    let node = topLevel[key];
    for (let i = 1; i < parts.length; i++) {
      if (!node[parts[i]]) node[parts[i]] = {};
      node = node[parts[i]];
    }
  }
  render(topLevel, '', true);
  return lines.join('\n');
};

/** Generate per-language .gitignore */
const generateGitignore = (detected: DetectedStack): string => {
  const lines: string[] = ['# Dependencies', 'node_modules/', '.venv/', 'venv/', '__pycache__/', 'vendor/', 'target/'];
  lines.push('', '# Build output', 'dist/', 'build/', 'out/', '.next/', '.nuxt/', 'coverage/');
  lines.push('', '# Environment', '.env', '.env.*', '!.env.example');
  lines.push('', '# OS', '.DS_Store', 'Thumbs.db', '*.swp', '*~');
  lines.push('', '# IDE', '.idea/', '.vscode/', '*.code-workspace', '.project');
  lines.push('', '# Logs', '*.log', 'logs/', 'npm-debug.log*');

  if (detected.language === 'python') {
    lines.push('', '# Python', '*.pyc', '*.pyo', '.mypy_cache/', '.pytest_cache/', '*.egg-info/');
  }
  if (detected.language === 'rust') {
    lines.push('', '# Rust', 'target/', '*.pdb');
  }
  if (detected.language === 'go') {
    lines.push('', '# Go', '*.exe', '*.test', '*.out');
  }

  return lines.join('\n') + '\n';
};

/** Generate env example based on detected stack */
const generateEnvExample = (detected: DetectedStack): string => {
  const lines: string[] = ['# Environment Variables', '# Copy this file to .env and fill in your values.', '# Never commit .env files — they contain secrets.', ''];

  if (detected.projectType === 'backend' || detected.projectType === 'fullstack') {
    lines.push('# Server');
    lines.push('PORT=3000');
    lines.push('NODE_ENV=development');
    lines.push('');
  }

  if (detected.framework === 'Next.js') {
    lines.push('# Next.js');
    lines.push('NEXT_PUBLIC_API_URL=http://localhost:3000');
    lines.push('');
  }

  if (/prisma|mongoose|sequelize|drizzle|typeorm|knex|pool/.test(detected.dependencies.join(' '))) {
    lines.push('# Database');
    lines.push('DATABASE_URL=postgresql://user:password@localhost:5432/mydb');
    lines.push('');
  }

  if (/firebase|auth|jwt|session/.test(detected.dependencies.join(' ')) || detected.hasEnv) {
    lines.push('# Authentication');
    lines.push('JWT_SECRET=your-secret-key');
    lines.push('');
  }

  lines.push('# Add more variables below as needed');

  return lines.join('\n') + '\n';
};

export const scaffoldFiles = (
  name: string,
  description: string,
  detected: DetectedStack,
  existing: IngestedFile[],
): IngestedFile[] => {
  const paths = new Set(existing.map(file => file.path));
  const add = (path: string, content: string, lang?: string) => {
    if (!paths.has(path)) {
      existing.push({ path, content, source: 'paste', language: lang || languageFromPath(path) });
      paths.add(path);
    }
  };

  add('README.md', generateReadme(name, description, detected, existing));
  add('.gitignore', generateGitignore(detected));
  add('.env.example', generateEnvExample(detected));
  add('LICENSE', `MIT License\n\nCopyright (c) ${new Date().getFullYear()} ${name}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n`);
  add('SECURITY.md', `# Security Policy\n\n## Reporting Vulnerabilities\n\nIf you discover a security vulnerability, please report it responsibly. Do not open a public issue.\n\nInstead, please email the maintainers directly with:\n\n- A description of the vulnerability\n- Steps to reproduce\n- Potential impact\n- Suggested fix (if any)\n\n## Guidelines\n\n- Do not commit credentials, API keys, or production secrets\n- Use environment variables for all sensitive configuration\n- The \`.env\` file is gitignored — never commit it\n- Review \`.env.example\` for required variables\n`);

  return existing;
};
