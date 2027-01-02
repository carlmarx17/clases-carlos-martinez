// Cloudflare Pages Function: /api/files/:key
// Streams uploaded teacher class notes & student submissions from Cloudflare KV.

export async function onRequestGet(context) {
  const { env, params, request } = context;
  const key = params.key;
  if (!key || !env.PORTAL_FILES) {
    return new Response("Archivo no encontrado", { status: 404 });
  }

  const { value, metadata } = await env.PORTAL_FILES.getWithMetadata(key, "arrayBuffer");
  if (!value) {
    return new Response("Archivo no encontrado o eliminado", { status: 404 });
  }

  const mime = metadata?.mime || "application/octet-stream";
  const filename = metadata?.name || key;
  const url = new URL(request.url);
  const forceDownload = url.searchParams.get("dl") === "1";

  const isInlineSafe =
    !forceDownload &&
    (mime === "application/pdf" ||
      mime.startsWith("image/") ||
      mime.startsWith("text/"));

  const safeAscii = filename.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
  const encoded = encodeURIComponent(filename);
  const disp = `${isInlineSafe ? "inline" : "attachment"}; filename="${safeAscii}"; filename*=UTF-8''${encoded}`;

  return new Response(value, {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Disposition": disp,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
