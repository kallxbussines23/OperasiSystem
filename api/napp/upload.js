import { handleUpload } from "@vercel/blob/client";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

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
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const raw = process.env.FIREBASE_SERVICE_ACCOUNT || (process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 ? Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, "base64").toString("utf8") : "");
        if (!raw || typeof clientPayload !== "string") throw new Error("Login Developer Dashboard diperlukan untuk upload.");
        const serviceAccount = JSON.parse(raw);
        const app = getApps().find(item => item.name === "nexos-upload-auth") || initializeApp({ credential: cert(serviceAccount) }, "nexos-upload-auth");
        const user = await getAuth(app).verifyIdToken(clientPayload);
        if (!user.email || !user.email_verified) throw new Error("Verifikasi email developer diperlukan.");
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
