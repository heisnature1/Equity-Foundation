import type { MetadataRoute } from "next";
import { organization } from "@/lib/site-data";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = organization.domain.replace(/\/+$/, "");

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/api/", "/auth/"],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
