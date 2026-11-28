# NexOS

NexOS is a mobile-first, browser-based operating-system simulator with a custom installable app format: **NAPP** (`.napp`). It is a web runtime, not Android, and it does not install or execute native `.apk` packages.

## Current foundation

- NAPP archive inspection and path-safety validation.
- Manifest validation with explicit permission declarations.
- Local app registry backed by IndexedDB.
- Runtime boundary designed around a sandboxed iframe.
- A plain Home Screen is planned after the visual direction is approved.

## NAPP package layout

```
Example.napp
├── icon_512x512.png
├── manifest.json
└── app/
    ├── app.html
    ├── style.jsx
    ├── logic.ts
    └── assets/
```

A minimal `manifest.json`:

```json
{
  "id": "com.example.notes",
  "name": "Notes",
  "version": "1.0.0",
  "description": "A small notes app",
  "entry": "app/app.html",
  "icon": "icon_512x512.png",
  "permissions": []
}
```

## Development

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev
npm test
npm run build
```

## Security notes

NAPP archives and their source files are untrusted input. The installer validates package metadata and archive paths before storing an app. App code must never execute in the NexOS host document. The runtime must use an opaque-origin sandboxed iframe and a permission-checked message bridge. A browser sandbox is defense-in-depth, not a guarantee that hostile code is harmless.

## Status

The repository is in its foundation stage. Home Screen styling is intentionally pending the owner's design direction; no visual theme has been assumed.
