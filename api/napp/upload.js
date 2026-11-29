import { handleUpload } from "@vercel/blob/client";

export const config = { api: { bodyParser: true } };

function send(res, status, payload) {
  res.status(status).json(payload);
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return true;
  try { return new URL(origin).host === host; } catch { return false; }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "Method not allowed." });
  }
  if (!sameOrigin(req)) return send(res, 403, { error: "Cross-origin upload is not allowed." });
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return send(res, 500, { error: "BLOB_READ_WRITE_TOKEN belum tersedia di Vercel Environment Variables." });
  }
  try {
    const result = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (typeof pathname !== "string" || !pathname.startsWith("napp-uploads/") || pathname.includes("..")) {
          throw new Error("Invalid NAPP upload path.");
        }
        return {
          allowedContentTypes: ["application/zip", "application/octet-stream"],
          maximumSizeInBytes: 50 * 1024 * 1024,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ purpose: "global-napp-publish" })
        };
      },
      onUploadCompleted: async () => {
        // The client calls /api/napp/publish after receiving the completed public Blob URL.
      }
    });
    return send(res, 200, result);
  } catch (error) {
    console.error("NAPP Blob token error:", error);
    return send(res, 400, { error: error instanceof Error ? error.message : "Could not authorize Blob upload." });
  }
}
