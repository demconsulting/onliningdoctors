import { useEffect } from "react";

interface SeoProps {
  title: string;
  description: string;
  path: string;
  image?: string;
  noIndex?: boolean;
  jsonLd?: Record<string, unknown>;
}

const SITE_NAME = "Doctors Onlining";
const SITE_URL = "https://doctorsonlining.com";
// Served from our own public folder so shared links never depend on a preview screenshot.
const DEFAULT_IMAGE = `${SITE_URL}/og-image.jpg`;

const upsertMeta = (selector: string, attributes: Record<string, string>) => {
  let element = document.head.querySelector(selector) as HTMLMetaElement | null;

  if (!element) {
    element = document.createElement("meta");
    document.head.appendChild(element);
  }

  Object.entries(attributes).forEach(([key, value]) => {
    element?.setAttribute(key, value);
  });
};

const upsertLink = (rel: string, href: string, attrs: Record<string, string> = {}) => {
  const sizes = attrs.sizes;
  const selector = sizes
    ? `link[rel="${rel}"][sizes="${sizes}"]`
    : `link[rel="${rel}"]:not([sizes])`;
  let element = document.head.querySelector(selector) as HTMLLinkElement | null;

  if (!element) {
    element = document.createElement("link");
    element.rel = rel;
    document.head.appendChild(element);
  }

  element.href = href;
  Object.entries(attrs).forEach(([k, v]) => element?.setAttribute(k, v));
};

const Seo = ({ title, description, path, image = DEFAULT_IMAGE, noIndex = false, jsonLd }: SeoProps) => {
  useEffect(() => {
    const canonicalUrl = `${SITE_URL}${path}`;
    document.title = title;
    upsertLink("canonical", canonicalUrl);
    upsertLink("icon", "/favicon.ico", { sizes: "any" });

    upsertLink("icon", "/favicon-48x48.png", {
      type: "image/png",
      sizes: "48x48",
    });

    upsertLink("icon", "/favicon-32x32.png", {
      type: "image/png",
      sizes: "32x32",
    });

    upsertMeta('meta[name="description"]', { name: "description", content: description });
    upsertMeta('meta[name="robots"]', { name: "robots", content: noIndex ? "noindex, nofollow" : "index, follow" });
    upsertMeta('meta[property="og:type"]', { property: "og:type", content: "website" });
    upsertMeta('meta[property="og:site_name"]', { property: "og:site_name", content: SITE_NAME });
    upsertMeta('meta[property="og:title"]', { property: "og:title", content: title });
    upsertMeta('meta[property="og:description"]', { property: "og:description", content: description });
    upsertMeta('meta[property="og:url"]', { property: "og:url", content: canonicalUrl });
    upsertMeta('meta[property="og:image"]', { property: "og:image", content: image });
    upsertMeta('meta[name="twitter:card"]', { name: "twitter:card", content: "summary_large_image" });
    upsertMeta('meta[name="twitter:title"]', { name: "twitter:title", content: title });
    upsertMeta('meta[name="twitter:description"]', { name: "twitter:description", content: description });
    upsertMeta('meta[name="twitter:image"]', { name: "twitter:image", content: image });
  }, [description, image, noIndex, path, title]);

  const jsonLdText = jsonLd ? JSON.stringify(jsonLd).replace(/</g, "\\u003c") : "";
  useEffect(() => {
    if (!jsonLdText) return;
    const el = document.createElement("script");
    el.type = "application/ld+json";
    el.setAttribute("data-seo-page", "true");
    el.text = jsonLdText;
    document.head.appendChild(el);
    return () => el.remove();
  }, [jsonLdText]);

  return null;
};

export default Seo;
