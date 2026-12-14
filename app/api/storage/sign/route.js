import path from "path";
import crypto from "crypto";
import { isAdmin, getUser, userIsBlocked } from "@/lib/db";
import { remote, remoteOn } from "@/lib/remote";
import { b2On, b2SignUpload, VIDEO_LIMIT_B2 } from "@/lib/storage";

export const dynamic = "force-dynamic";

/* same limits as the send-media routes; video's effective cap becomes
   VIDEO_LIMIT_B2 when B2 is configured */
const LIMITS = { image: 5 * 1024 * 1024, video: 50 * 1024 * 1024, audio: 15 * 1024 * 1024, doc: 50 * 1024 * 1024 };
const EXT = {
  "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif",
  "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov",
  "audio/webm": ".webm", "audio/ogg": ".ogg", "audio/mpeg": ".mp3", "audio/mp4": ".m4a", "audio/wav": ".wav",
};

/* POST {kind, mime, name, size} -> a signed upload URL the browser PUTs the
   file to directly. Videos go to B2 when configured; other kinds get a
   Supabase signed upload URL; {local:true} when neither exists (client then
   posts multipart like before). */
export async function POST(req) {
  const admin = await isAdmin();
  const u = admin ? null : await getUser();
  if (!admin && !u) return Response.json({ success: false, error: "unauthorized" }, { status: 401 });
  if (u && (await userIsBlocked(u))) {
    return Response.json({ success: false, error: "You are blocked." }, { status: 403 });
  }

  let body = {};
  try { body = await req.json(); } catch {}
  const kind = String(body.kind || "");
  if (!(kind in LIMITS)) return Response.json({ success: false, error: "Bad kind" }, { status: 400 });
  const size = Number(body.size) || 0;
  const limit = kind === "video" && b2On ? VIDEO_LIMIT_B2 : LIMITS[kind];
  if (size > limit) return Response.json({ success: false, error: "File too large" }, { status: 400 });

  const mime = String(body.mime || "") || "application/octet-stream";
  const ext = EXT[mime] || path.extname(String(body.name || "")).toLowerCase() || ".bin";
  const name = crypto.randomBytes(12).toString("hex") + ext;

  if (kind === "video" && b2On) {
    const s = b2SignUpload(name, mime);
    if (!s) return Response.json({ success: false, error: "Sign failed" }, { status: 500 });
    return Response.json({ success: true, provider: "b2", signedUrl: s.signedUrl, name: s.name });
  }
  if (!remoteOn) return Response.json({ success: true, local: true });
  const data = await remote.signUpload(name);
  if (!data?.signedUrl) return Response.json({ success: false, error: "Sign failed" }, { status: 500 });
  return Response.json({ success: true, signedUrl: data.signedUrl, name: data.path || name });
}
