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

## Publish directly to GitHub

Global NAPP uses GitHub's Contents REST API directly from the developer's browser. No Vercel, external upload server, or GitHub Actions secret is required.

1. Create a GitHub fine-grained personal access token.
2. Restrict repository access to `kallxbussines23/OperasiSystem` only.
3. Grant **Contents: Read and write**. No Actions permission is required.
4. Open NexOS → Global NAPP → Developer Publish.
5. Select the `.napp` package and paste the token into the password field.
6. Publish. The package and updated catalog are committed to the `main` branch.

The token is held only in page memory and is cleared after a successful publish or when the store component is closed. Never paste a token into a public issue, chat, or source file. Prefer a short-lived token and revoke it after testing. GitHub token access is powerful: only give trusted developers publishing access.

GitHub Contents API has per-file size limits; the browser publisher currently caps NAPP archives at 50 MB. Publishing the package and catalog uses two commits, so if the catalog update fails after the package commit, retry publishing the same version to finish updating the catalog.
