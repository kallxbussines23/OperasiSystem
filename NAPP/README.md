# Global NAPP

This directory stores published NexOS application packages and the public catalog.

- `catalog.json` is consumed by the NexOS Global NAPP Store.
- Packages are stored under `<app-id>/<version>.napp`.
- The upload API validates the archive, manifest, file paths, file counts, and expanded size before publishing.
- Package downloads are checksum-verified by the client before installation.
- Installed packages are stored in local IndexedDB. Offline execution still depends on the app not requiring remote services or network resources.

## Developer manifest metadata

Optional fields:

```json
{
  "developer": "Studio Name",
  "offlineSupport": true,
  "networkAccess": "optional"
}
```

Set `offlineSupport: true` only when all required app code, styles, fonts, and assets are packaged locally and the app's core features work without a connection. Set `networkRequired: true` when core functionality needs a remote service. Do not set both to true.

## Upload API

The API is `/api/napp/upload` and accepts a raw `.napp` request body with the `X-NAPP-Upload-Key` header. For the current Vercel serverless setup, the request upload limit is 4 MB. Larger packages need a separate object-storage upload flow before being committed to GitHub.

Never put the GitHub token in frontend code. Configure these server-side environment variables in the Vercel project:

- `NAPP_UPLOAD_TOKEN`: fine-grained GitHub token with Contents read/write access to this repository.
- `NAPP_UPLOAD_KEY`: separate shared key given only to trusted test developers; this is not the GitHub token.
- `NAPP_REPOSITORY`: `kallxbussines23/OperasiSystem`.
- `NAPP_BRANCH`: `main`.
- `NAPP_ALLOWED_ORIGIN`: `https://kallxbussines23.github.io`.

Set the public API URL as the GitHub Actions repository secret `NAPP_API_URL`; the Pages build injects it as `VITE_NAPP_API_URL`.

GitHub Actions secrets are not automatically available to a deployed Vercel Function. The runtime token must be configured in Vercel's Environment Variables (or deployed there through a secured CI pipeline).
