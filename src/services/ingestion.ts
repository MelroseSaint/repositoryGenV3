import { FileNode, FileType } from '../types';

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

const LANGUAGE_EXTENSIONS: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java',
  html: 'html', css: 'css', scss: 'scss', json: 'json', md: 'markdown',
  yml: 'yaml', yaml: 'yaml', sql: 'sql', sh: 'shell',
};

export const languageFromPath = (path: string): string | undefined => {
  const extension = path.split('.').pop()?.toLowerCase();
  return extension ? LANGUAGE_EXTENSIONS[extension] : undefined;
};

export const safePath = (value: string): string | null => {
  const normalized = value.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '');
  if (!normalized || normalized.split('/').some(part => part === '..' || part.toLowerCase() === '.git')) return null;
  if (normalized.includes('\0') || normalized.length > 240) return null;
  return normalized;
};

const looksLikeCode = (content: string) => /(?:import\s|export\s|function\s|const\s+\w+\s*=|class\s+\w+|<\w+[^>]*>|from\s+\w+\s+import|def\s+\w+|package\s+\w+)/m.test(content);

export const parsePastedContent = (input: string): IngestionResult => {
  const files: IngestedFile[] = [];
  const issues: IngestionIssue[] = [];
  const fence = /```([\w+#.-]*)\s*\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = fence.exec(input))) {
    const before = input.slice(Math.max(0, match.index - 180), match.index);
    const pathMatch = before.match(/(?:file|filename|path)\s*[:=]\s*[`"']?([\w./-]+)|(?:^|\n)\s*([\w./-]+\.(?:ts|tsx|js|jsx|py|go|rs|java|html|css|json|md|yml|yaml))\s*$/i);
    const language = match[1].toLowerCase();
    const extension = language === 'python' ? 'py' : language === 'typescript' || language === 'tsx' ? 'ts' : language === 'javascript' || language === 'jsx' ? 'js' : 'txt';
    const path = safePath(pathMatch?.[1] || pathMatch?.[2] || `src/snippet-${++index}.${extension}`);
    if (!path) {
      issues.push({ severity: 'error', message: 'A pasted block contained an unsafe filename.' });
      continue;
    }
    files.push({ path, content: match[2].trimEnd(), source: 'paste', language: languageFromPath(path) || match[1] || undefined });
  }
  if (files.length === 0 && input.trim()) {
    if (!looksLikeCode(input)) issues.push({ severity: 'warning', message: 'The pasted text does not contain recognizable source-code patterns.' });
    files.push({ path: 'src/index.ts', content: input.trim(), source: 'paste', language: 'typescript' });
  }
  return { files, issues };
};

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

export const detectStackLocally = (files: IngestedFile[]) => {
  const text = files.map(file => `${file.path}\n${file.content}`).join('\n');
  const names = files.map(file => file.path.toLowerCase());
  const language = names.some(p => p.endsWith('.py')) ? 'Python' : names.some(p => p.endsWith('.rs')) ? 'Rust' : names.some(p => p.endsWith('.go')) ? 'Go' : names.some(p => /\.tsx?$|\.jsx?$/.test(p)) ? (names.some(p => p.endsWith('.ts') || p.endsWith('.tsx')) ? 'TypeScript' : 'JavaScript') : 'Unknown';
  const framework = /next["']\s*:/i.test(text) || /from ['"]next\//.test(text) ? 'Next.js' : /react|from ['"]react['"]/.test(text) ? 'React' : /express/.test(text) ? 'Express' : /flask|django|fastapi/.test(text) ? 'Python web' : language;
  const projectType = /express|flask|fastapi|django|listen\(/i.test(text) ? 'backend' : /react|vue|next|<html/i.test(text) ? 'frontend' : files.length ? 'library' : 'unknown';
  const evidence = [names.some(p => p.includes('package.json')), names.some(p => p.includes('requirements.txt')), /import|export|def |function /.test(text), files.length > 1].filter(Boolean).length;
  return { language, framework, projectType, confidence: Math.min(96, 48 + evidence * 12), files: files.length };
};

const fileNode = (path: string, content: string): FileNode => ({ id: path, name: path.split('/').pop() || path, type: FileType.FILE, content, language: languageFromPath(path) });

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

export const scaffoldFiles = (name: string, description: string, detected: ReturnType<typeof detectStackLocally>, existing: IngestedFile[]): IngestedFile[] => {
  const paths = new Set(existing.map(file => file.path));
  const add = (path: string, content: string) => { if (!paths.has(path)) existing.push({ path, content, source: 'paste', language: languageFromPath(path) }); };
  add('README.md', `# ${name}\n\n${description || 'A GitHub-ready project organized by RepoGen V3.'}\n\n## Getting started\n\nReview the detected source in src/. Install the dependencies required by your chosen runtime, then run the project’s entry point.\n\n## Detected stack\n\n- Language: ${detected.language}\n- Framework: ${detected.framework}\n- Project type: ${detected.projectType}\n`);
  add('.gitignore', `node_modules/\ndist/\nbuild/\n.env\n.env.*\n!.env.example\n__pycache__/\n.venv/\n.DS_Store\n`);
  add('.env.example', '# Copy this file to .env and add local values. Never commit secrets.\n');
  add('LICENSE', `MIT License\n\nCopyright (c) 2026\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software, to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.\n`);
  add('SECURITY.md', '# Security\n\nDo not commit credentials or production environment files. Please report vulnerabilities privately.\n');
  return existing;
};
