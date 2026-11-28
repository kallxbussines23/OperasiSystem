# Global NAPP

This directory stores published NexOS application packages and the public catalog.

- `catalog.json` is consumed by the NexOS Global NAPP Store.
- Packages are stored under `<app-id>/<version>.napp`.
- Package downloads are checksum-verified before installation.
- Installed packages are stored locally in IndexedDB. Offline operation depends on each app's implementation.

## Developer manifest metadata

Optional fields:

```json
{
  "developer": "Studio Name",
  "offlineSupport": true,
  "networkAccess": "optional"
}
```

Use `networkAccess: "none"` for fully local apps, `"optional"` for hybrid apps that can work offline but use network features when available, or `"required"` when core features need a remote service. An app cannot declare both `offlineSupport: true` and `networkAccess: "required"`.

## Publish through NexOS

Developers open NexOS → Global NAPP → Developer Publish, select a `.napp` file, and publish. No GitHub token is requested from developers.

The Vercel serverless endpoint validates the package and uses the repository owner's `GITHUB_TOKEN` environment variable to commit the package to this repository and update `NAPP/catalog.json`. The token must never be exposed in frontend code or sent to the browser.

### Vercel setup

Add `GITHUB_TOKEN` in the Vercel project's Environment Variables (Production and Preview if both are used). Use a fine-grained GitHub token restricted to `kallxbussines23/OperasiSystem` with **Contents: Read and write** permission, then redeploy.

The current Vercel Functions upload endpoint accepts packages up to 3 MB because of the serverless request-body limit. Larger packages need a direct-upload storage flow rather than increasing the browser-side limit.
