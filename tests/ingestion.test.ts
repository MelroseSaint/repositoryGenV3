import { describe, expect, it } from 'vitest';
import { detectStackLocally, mergeFiles, parsePastedContent, safePath, scaffoldFiles } from '../src/services/ingestion';

describe('RepoGen V3 ingestion', () => {
  it('extracts named fenced files from AI markdown', () => {
    const result = parsePastedContent('File: src/App.tsx\n```tsx\nexport default function App() { return <main /> }\n```');
    expect(result.files[0].path).toBe('src/App.tsx');
    expect(result.files[0].language).toBe('typescript');
  });

  it('rejects traversal and git paths', () => {
    expect(safePath('../../secret.env')).toBeNull();
    expect(safePath('.git/config')).toBeNull();
    expect(safePath('src/main.ts')).toBe('src/main.ts');
  });

  it('reports conflicts and keeps the latest content', () => {
    const result = mergeFiles([
      { path: 'src/index.ts', content: 'one', source: 'paste' },
      { path: 'src/index.ts', content: 'two', source: 'upload' },
    ]);
    expect(result.files[0].content).toBe('two');
    expect(result.issues[0].severity).toBe('warning');
  });

  it('detects a React TypeScript project', () => {
    const result = detectStackLocally([{ path: 'src/App.tsx', content: "import React from 'react';", source: 'paste' }]);
    expect(result.language).toBe('TypeScript');
    expect(result.framework).toBe('React');
  });

  it('adds missing repository essentials', () => {
    const existing = [{ path: 'src/main.js', content: 'export default 1', source: 'paste' as const }];
    const result = scaffoldFiles('demo', 'A demo', detectStackLocally(existing), existing);
    expect(result.some(file => file.path === 'README.md')).toBe(true);
    expect(result.some(file => file.path === '.gitignore')).toBe(true);
    expect(result.some(file => file.path === '.env.example')).toBe(true);
  });
});
