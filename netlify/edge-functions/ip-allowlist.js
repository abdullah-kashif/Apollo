// Restricts access to this entire site to ONE fixed IP address.
// Set the ALLOWED_IP environment variable in Netlify
// (Project configuration -> Environment variables) to that single address,
// e.g. "203.0.113.7". This version fails CLOSED: if ALLOWED_IP is not set,
// every request is denied, so make sure you set it before deploying.

export default async (request, context) => {
  const allowedIP = (Netlify.env.get("ALLOWED_IP") || "").trim();

  if (!allowedIP) {
    // Misconfigured -- deny everything rather than leaving the site open.
    return new Response("Access denied (no ALLOWED_IP configured)", {
      status: 403,
      headers: { "content-type": "text/plain", "cache-control": "no-store" },
    });
  }

  const ip = context.ip; // Netlify Edge Functions expose the real client IP here

  if (ip !== allowedIP) {
    return new Response("Access denied. Your IP: " + ip, {
      status: 403,
      headers: { "content-type": "text/plain", "cache-control": "no-store" },
    });
  }

  return context.next();
};
