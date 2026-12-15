import type { MetadataRoute } from "next";
import { organization } from "@/lib/site-data";

const publicRoutes: Array<{
  path: string;
  changeFrequency: NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;
  priority: number;
}> = [
  { path: "", changeFrequency: "weekly", priority: 1.0 },
  { path: "/legal-help", changeFrequency: "monthly", priority: 0.9 },
  { path: "/know-your-rights", changeFrequency: "weekly", priority: 0.9 },
  { path: "/justice-bridge-index", changeFrequency: "monthly", priority: 0.9 },
  { path: "/advocacy", changeFrequency: "weekly", priority: 0.8 },
  { path: "/resources", changeFrequency: "monthly", priority: 0.8 },
  { path: "/about", changeFrequency: "monthly", priority: 0.8 },
  { path: "/support", changeFrequency: "monthly", priority: 0.7 },
  { path: "/contact", changeFrequency: "monthly", priority: 0.7 },
  { path: "/privacy-policy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms-of-use", changeFrequency: "yearly", priority: 0.3 },
  { path: "/legal-aid-disclaimer", changeFrequency: "yearly", priority: 0.3 },
  { path: "/accessibility-statement", changeFrequency: "yearly", priority: 0.3 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = organization.domain.replace(/\/+$/, "");

  return publicRoutes.map(({ path, changeFrequency, priority }) => ({
    url: `${baseUrl}${path}`,
    changeFrequency,
    priority,
  }));
}
