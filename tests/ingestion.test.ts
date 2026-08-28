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

  it('extracts multiple fenced files without before-window contamination', () => {
    const input = [
      'File: src/App.tsx', '```tsx', 'export default function App() { return <main /> }', '```', '',
      'File: src/utils.ts', '```ts', 'export const add = (a: number, b: number) => a + b;', '```', '',
      'File: package.json', '```json', '{"name": "my-app"}', '```',
    ].join('\n');
    const result = parsePastedContent(input);
    expect(result.files.map(f => f.path)).toEqual(['src/App.tsx', 'src/utils.ts', 'package.json']);
    expect(result.issues).toHaveLength(0);
  });

  it('detects paths from markdown headings with backticks', () => {
    const input = [
      '## `src/main.py`', '```python', 'from flask import Flask', 'app = Flask(__name__)', '```', '',
      '## `requirements.txt`', '```', 'flask==3.0.0', '```', '',
      '## `Dockerfile`', '```', 'FROM python:3.11-slim', '```',
    ].join('\n');
    const result = parsePastedContent(input);
    expect(result.files.map(f => f.path)).toContain('src/main.py');
    expect(result.files.map(f => f.path)).toContain('requirements.txt');
    expect(result.files.map(f => f.path)).toContain('Dockerfile');
  });

  it('detects paths from bold markers', () => {
    const input = [
      '**src/App.tsx**', '```tsx', 'export default function App() { return <main /> }', '```', '',
      '**package.json**', '```json', '{"name": "my-app"}', '```',
    ].join('\n');
    const result = parsePastedContent(input);
    expect(result.files.map(f => f.path)).toContain('src/App.tsx');
    expect(result.files.map(f => f.path)).toContain('package.json');
  });

  it('parses directory tree format into files', () => {
    const input = 'my-project/\n├── src/\n│   ├── index.ts\n│   └── App.tsx\n├── package.json\n└── README.md';
    const result = parsePastedContent(input);
    expect(result.files.map(f => f.path).sort()).toEqual(
      ['App.tsx', 'README.md', 'index.ts', 'package.json'].sort()
    );
  });

  it('detects Python/FastAPI from raw paste', () => {
    const input = `from fastapi import FastAPI\nfrom pydantic import BaseModel\n\napp = FastAPI()\n\nclass Item(BaseModel):\n    name: str\n\n@app.get('/items/{item_id}')\nasync def read_item(item_id: int):\n    return {'item_id': item_id}`;
    const result = parsePastedContent(input);
    const detected = detectStackLocally(result.files);
    expect(detected.language).toBe('Python');
    expect(detected.framework).toBe('FastAPI');
    expect(detected.projectType).toBe('backend');
  });
});
