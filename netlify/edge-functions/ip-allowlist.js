// Route all requests here via netlify.toml. Only trust Netlify's client IP.
export default async (request, context) => {
  const allowed = (Netlify.env.get("ALLOWED_IP") || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);

  if (!context.ip || !allowed.includes(context.ip)) {
    return new Response("Access denied", {
      status: 403,
      headers: { "content-type": "text/plain", "cache-control": "no-store" },
    });
  }

  return context.next();
};
