import { BUSINESS } from "@/data/site";
import type { AppRoute } from "@/lib/router";

const SITE_URL = "https://www.atrocitygaming.in.net";
const SITE_NAME = "Atrocity Gaming";
const SITE_TITLE = "Atrocity Gaming | PS4 Gaming in Kavindapadi, Erode";
const SOCIAL_IMAGE = `${SITE_URL}/og-image.png`;
const WEBSITE_STRUCTURED_DATA_ID = "website-structured-data";
const STRUCTURED_DATA_ID = "business-structured-data";
const DESCRIPTION =
  "Experience premium PlayStation gaming at Atrocity Gaming Lounge in Kavindapadi, Erode. Enjoy PS4 and PS4 Pro gaming, group sessions, exciting tournaments and an immersive gaming atmosphere.";
const INITIAL_WEBSITE_SCHEMA =
  document.getElementById(WEBSITE_STRUCTURED_DATA_ID)?.textContent?.trim() ?? "";
const INITIAL_BUSINESS_SCHEMA =
  document.getElementById(STRUCTURED_DATA_ID)?.textContent?.trim() ?? "";

interface PageMetadata {
  title: string;
  description: string;
  path?: string;
  robots?: string;
  publicPage?: boolean;
}

const PAGE_METADATA: Record<AppRoute, PageMetadata> = {
  public: {
    title: SITE_TITLE,
    description: DESCRIPTION,
    path: "/",
    publicPage: true,
  },
  terms: {
    title: `Terms and Conditions | ${BUSINESS.name}`,
    description: "Terms for booking and using gaming sessions at Atrocity Gaming Lounge.",
    path: "/terms-and-conditions",
    publicPage: true,
  },
  privacy: {
    title: `Privacy Policy | ${BUSINESS.name}`,
    description: "How booking, payment, and website information is handled by Atrocity Gaming.",
    path: "/privacy-policy",
    publicPage: true,
  },
  refund: {
    title: `Refund and Cancellation Policy | ${BUSINESS.name}`,
    description: "Cancellation, payment issue, and refund request information for Atrocity Gaming sessions.",
    path: "/refund-policy",
    publicPage: true,
  },
  admin: {
    title: `Admin Portal | ${BUSINESS.name}`,
    description: "Authorized administrator portal for Atrocity Gaming Lounge.",
    robots: "noindex, nofollow",
  },
  staff: {
    title: `Staff Portal | ${BUSINESS.name}`,
    description: "Authorized staff portal for Atrocity Gaming Lounge.",
    robots: "noindex, nofollow",
  },
  "not-found": {
    title: `Page Not Found | ${BUSINESS.name}`,
    description: "The requested page could not be found on the Atrocity Gaming Lounge website.",
    robots: "noindex, nofollow",
  },
};

function setMeta(attribute: "name" | "property", key: string, content: string | null) {
  const selector = `meta[${attribute}="${key}"]`;
  const existing = document.head.querySelector<HTMLMetaElement>(selector);
  if (content === null) {
    existing?.remove();
    return;
  }

  const meta = existing ?? document.createElement("meta");
  meta.setAttribute(attribute, key);
  meta.content = content;
  if (!existing) document.head.append(meta);
}

function setCanonical(path?: string) {
  const existing = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!path) {
    existing?.remove();
    return;
  }

  const canonical = existing ?? document.createElement("link");
  canonical.rel = "canonical";
  canonical.href = new URL(path, SITE_URL).href;
  if (!existing) document.head.append(canonical);
}

function setBusinessStructuredData(include: boolean) {
  const existing = document.getElementById(STRUCTURED_DATA_ID);
  if (!include) {
    existing?.remove();
    return;
  }
  if (existing || !INITIAL_BUSINESS_SCHEMA) return;

  const script = document.createElement("script");
  script.id = STRUCTURED_DATA_ID;
  script.type = "application/ld+json";
  script.textContent = INITIAL_BUSINESS_SCHEMA;
  document.head.append(script);
}

function setWebsiteStructuredData(include: boolean) {
  const existing = document.getElementById(WEBSITE_STRUCTURED_DATA_ID);
  if (!include) {
    existing?.remove();
    return;
  }
  if (existing || !INITIAL_WEBSITE_SCHEMA) return;

  const script = document.createElement("script");
  script.id = WEBSITE_STRUCTURED_DATA_ID;
  script.type = "application/ld+json";
  script.textContent = INITIAL_WEBSITE_SCHEMA;
  document.head.append(script);
}

export function updatePageMetadata(route: AppRoute) {
  const page = PAGE_METADATA[route];
  const isPublicPage = page.publicPage === true;
  document.title = page.title;
  setMeta("name", "description", page.description);
  setMeta("name", "robots", page.robots ?? "index, follow");
  setCanonical(page.path);
  setWebsiteStructuredData(isPublicPage);
  setBusinessStructuredData(isPublicPage);

  setMeta("property", "og:type", isPublicPage ? "website" : null);
  setMeta("property", "og:site_name", isPublicPage ? SITE_NAME : null);
  setMeta("property", "og:title", isPublicPage ? page.title : null);
  setMeta("property", "og:description", isPublicPage ? page.description : null);
  setMeta("property", "og:url", page.path ? new URL(page.path, SITE_URL).href : null);
  setMeta("property", "og:image", isPublicPage ? SOCIAL_IMAGE : null);
  setMeta("property", "og:image:width", isPublicPage ? "1280" : null);
  setMeta("property", "og:image:height", isPublicPage ? "720" : null);
  setMeta("property", "og:image:alt", isPublicPage ? `${BUSINESS.name} gaming lounge` : null);

  setMeta("name", "twitter:card", isPublicPage ? "summary_large_image" : null);
  setMeta("name", "twitter:title", isPublicPage ? page.title : null);
  setMeta("name", "twitter:description", isPublicPage ? page.description : null);
  setMeta("name", "twitter:image", isPublicPage ? SOCIAL_IMAGE : null);
}
