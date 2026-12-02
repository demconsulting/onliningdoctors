const SITE_URL = "https://doctorsonlining.com";
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;



const staticPages = [
  { path: "/", priority: "1.0", changefreq: "daily" },
  { path: "/doctors", priority: "0.9", changefreq: "daily" },
  { path: "/about", priority: "0.7", changefreq: "monthly" },
  { path: "/contact", priority: "0.7", changefreq: "monthly" },
  { path: "/doctor-benefits", priority: "0.7", changefreq: "monthly" },
  { path: "/wellness-plus", priority: "0.7", changefreq: "monthly" },
  { path: "/terms", priority: "0.4", changefreq: "monthly" },
  { path: "/privacy", priority: "0.4", changefreq: "monthly" },
  { path: "/refund-policy", priority: "0.4", changefreq: "monthly" },
  { path: "/sitemap.html", priority: "0.3", changefreq: "weekly" },
];

const escapeXml = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&apos;");

async function fetchAllDoctors() {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    console.warn("Skipping doctor sitemap generation: missing Supabase public env vars.");
    return [];
  }

  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/list_public_doctors`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  if (!response.ok) {
    throw new Error(`Supabase sitemap fetch failed: ${response.status} ${response.statusText}`);
  }
  const doctors = await response.json();

  return doctors
    .filter((doctor) => doctor?.profile_id)
    .map((doctor) => ({
      path: `/doctors/${doctor.slug || doctor.profile_id}`,
      priority: "0.8",
      changefreq: "daily",
      lastmod: doctor.updated_at || undefined,
    }));
}

async function generateSitemap() {
  const fs = await import("node:fs/promises");
  const doctorPages = await fetchAllDoctors().catch((error) => {
    console.error(error.message);
    return [];
  });

  const urls = [...staticPages, ...doctorPages]
    .map(
      ({ path, lastmod, changefreq, priority }) => `  <url>\n    <loc>${escapeXml(`${SITE_URL}${path}`)}</loc>${lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : ""}\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`
    )
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;

  await fs.mkdir("public", { recursive: true });
  await fs.writeFile("public/sitemap.xml", xml, "utf8");
  console.log(`Generated sitemap with ${staticPages.length + doctorPages.length} URLs.`);
}

generateSitemap().catch((error) => {
  console.error(error);
  process.exit(1);
});