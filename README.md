<div align="center">

# RepoGen V3

**Paste code. Get a repo.**

A browser-based tool that takes unstructured code — pasted blocks, loose files, or ZIP archives — and organizes it into a GitHub-ready repository with README, `.gitignore`, environment template, license, and proper project structure.

No server. No account. Everything runs locally in your browser.

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-18+-339933.svg)](https://nodejs.org)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://typescriptlang.org)

</div>

---

## Screenshots

| Step | What you see |
|------|-------------|
| **01 — Intake** | Paste code from any AI, or drop files and ZIPs |
| **02 — Detect** | Language, framework, and project type detected locally |
| **03 — Review** | Editable file tree with auto-generated boilerplate |
| **04 — Configure** | Name the repo, review security warnings |
| **05 — Ship** | Download ZIP or push to GitHub via OAuth |

<div align="center">

![Intake — paste your code](docs/screenshots/01-intake.png)

*Stage 1: Paste code from Gemini, ChatGPT, or any source — or drop files and ZIPs.*

</div>

<div align="center">

![Detect — what we picked up](docs/screenshots/02-detect.png)

*Stage 2: Stack detected automatically — TypeScript, React, frontend, with confidence score.*

</div>

<div align="center">

![Review — check the structure](docs/screenshots/03-review.png)

*Stage 3: File tree with editable source preview. Boilerplate generated automatically.*

</div>

<div align="center">

![Configure — name and review warnings](docs/screenshots/04-configure.png)

*Stage 4: Name the repo, review security checks. All clean — ready to ship.*

</div>

<div align="center">

![Ship — your repo is ready](docs/screenshots/05-ship.png)

*Stage 5: Download the ZIP, or connect GitHub and push directly.*

</div>

---

## What it does

1. **Paste** code from ChatGPT, Gemini, Claude, or any source
2. **Upload** individual files or ZIP archives
3. **Detect** language, framework, and project type automatically
4. **Review** the generated file tree with editable source preview
5. **Download** a ZIP or **push directly to GitHub** via OAuth

## Features

### Code Ingestion
- Markdown fenced-code parsing with automatic filename inference
- ZIP archive extraction with path normalization
- Individual file upload with drag-and-drop
- Mixed input: paste blocks and upload files in the same session

### Stack Detection
- Language detection from file extensions, imports, and syntax patterns
- Framework recognition (React, Next.js, Vue, Express, Flask, etc.)
- Project type classification (frontend, backend, library, CLI)
- Confidence scoring with editable results

### Repository Scaffolding
- `README.md` with detected stack info and setup instructions
- `.gitignore` tailored to the detected language
- `.env.example` for environment variable documentation
- `LICENSE` (MIT by default)
- `SECURITY.md` with basic security guidance
- Automatic conflict resolution for duplicate file paths

### Security
- Unsafe path rejection (traversal attacks, `.git` directory exposure)
- Hardcoded secret detection in source files
- `.env` file detection with warnings
- All processing happens in-browser — no data leaves your machine

### GitHub Integration
- OAuth connection with popup-based authorization
- One-click repository creation (private by default)
- File-by-file push with tree diffing (create, update, delete)
- Account badge in the topbar showing connected state

### Design
- Dark OLED palette from [ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill)
- JetBrains Mono for code and UI chrome
- Inter for headings and body text
- Animated walkthrough demonstrating the full workflow
- Scroll-triggered reveal animations (respects `prefers-reduced-motion`)

## Architecture

```
repositoryGenV3/
├── server.js                    # Express backend (OAuth + GitHub API proxy)
├── index.html                   # Vite entry point
├── vite.config.ts               # Dev server + API proxy config
├── package.json
├── src/
│   ├── App.tsx                  # Main app with 5-stage workflow
│   ├── index.tsx                # React entry + CSS import
│   ├── style.css                # All styles (dark OLED tokens)
│   ├── types.ts                 # Shared TypeScript types
│   └── services/
│       ├── ingestion.ts         # Parser, detector, merger, scaffolder
│       ├── githubAuth.ts        # Frontend OAuth + GitHub API client
│       ├── aiService.ts         # Optional AI provider adapters (V2 origin)
│       ├── blueprintEngine.ts   # Blueprint system (V2 origin)
│       ├── githubService.ts     # Low-level GitHub API (V2 origin)
│       └── validationEngine.ts  # Repository validation (V2 origin)
├── tests/
│   ├── blueprintEngine.test.ts  # Blueprint engine tests
│   └── ingestion.test.ts        # Parser, security, merge, detection tests
└── .env.example                 # GitHub OAuth setup template
```

## Getting started

### Prerequisites
- Node.js 18+
- npm 9+

### Install

```bash
git clone https://github.com/MelroseSaint/repositoryGenV3.git
cd repositoryGenV3
npm install
```

### Run (without GitHub push)

```bash
npm run dev
# Open http://127.0.0.1:5173
```

### Run (with GitHub push)

1. Create a GitHub OAuth App at https://github.com/settings/developers
   - Set callback URL to `http://127.0.0.1:3001/api/auth/callback`
2. Copy `.env.example` to `.env.local` and fill in your credentials:
   ```bash
   GITHUB_CLIENT_ID=your_client_id
   GITHUB_CLIENT_SECRET=your_client_secret
   ```
3. Start both servers:
   ```bash
   node server.js & npm run dev
   # API on http://127.0.0.1:3001
   # Frontend on http://127.0.0.1:5173
   ```

### Build for production

```bash
npm run build
# Output in dist/
```

### Run tests

```bash
npm test
```

## How the workflow works

### Stage 1 — Input
Paste code blocks (with or without Markdown fences), drop individual files, or upload a ZIP archive. The parser extracts filenames from code fences and surrounding context, normalizes paths, and rejects unsafe traversals.

### Stage 2 — Detect
Local analysis identifies language, framework, and project type from file extensions, import statements, and syntax patterns. No API calls — everything stays in your browser. Confidence is shown as a percentage.

### Stage 3 — Files
A file tree is built from the parsed input. Boilerplate files (README, .gitignore, .env.example, LICENSE) are generated based on the detected stack. Every file is editable in the built-in code view.

### Stage 4 — Configure
Name the repository, add a description, and review any security warnings. The hardening pass checks for hardcoded secrets, duplicate paths, and unsafe file locations.

### Stage 5 — Ship
Download the organized repository as a ZIP file, or connect your GitHub account via OAuth and push directly. The GitHub integration creates a new private repository and uploads all files with proper commit messages.

## Tech stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19, TypeScript 5.8, Vite 6 |
| Styling | Tailwind CSS 4, custom CSS tokens |
| Archive | JSZip |
| Icons | Lucide React |
| Backend | Express 5, Node.js |
| Auth | GitHub OAuth 2.0 |
| Testing | Vitest |
| Design tokens | [ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) |

## Design system

RepoGen V3 uses the **Developer Tool / IDE** palette from [ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill):

| Token | Value | Usage |
|-------|-------|-------|
| Background | `#0F172A` | Page, panels |
| Surface | `#1E293B` | Cards, inputs |
| Accent | `#22C55E` | CTAs, active states, badges |
| Foreground | `#F8FAFC` | Primary text |
| Muted | `#94A3B8` | Labels, secondary text |
| Border | `#334155` | Dividers, card edges |
| Destructive | `#EF4444` | Errors, warnings |

Typography: **JetBrains Mono** for code/labels, **Inter** for headings/body.

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/my-feature`
3. Make your changes
4. Run tests: `npm test`
5. Commit: `git commit -m "Add my feature"`
6. Push: `git push origin feature/my-feature`
7. Open a pull request

## License

MIT — see [LICENSE](LICENSE) for details.

---

<div align="center">

**Built by [MelroseSaint](https://github.com/MelroseSaint)**

</div>
