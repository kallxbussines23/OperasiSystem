# NexOS

NexOS is a mobile-first web operating-system simulator with its own installable `.napp` application package format. It is not an Android runtime and does not execute native APK files.

## Initial scope

- A plain Home Screen for installed NexOS apps.
- `.napp` ZIP archive parsing and manifest validation.
- JSX/TypeScript compilation for app bundles.
- Permission-aware installation and per-app storage.
- Sandboxed iframe runtime for installed apps.
- App management and persistent local installation records.

## Package layout

```text
Example.napp
├── icon_512x512.png
├── manifest.json
└── app/
    ├── app.html
    ├── style.jsx
    ├── logic.ts
    └── assets/
```

## Development status

Foundation work is in progress. The visual direction for the Home Screen has not yet been approved; UI implementation must wait for that direction. Runtime and package infrastructure can be developed independently.
