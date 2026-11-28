# Global NAPP repository

This directory stores published NexOS application packages and the public catalog.

- `catalog.json` is consumed by the NexOS Global NAPP Store.
- Published packages are stored under `<app-id>/<version>.napp`.
- Only validated `.napp` archives should be published here.

Uploads are handled by the server-side API in `api/napp/upload.ts`. Never put a GitHub token in browser code.
