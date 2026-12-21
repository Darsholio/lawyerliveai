import type { MetadataRoute } from "next";
import { LEGAL_SERVICES } from "@/lib/legal-services";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = "https://lawyerliveai.com";
  const now = new Date();

  const routes = [
    "",
    "/login",
    "/signup",
    "/privacy-policy",
  ];

  const staticRoutes: MetadataRoute.Sitemap = routes.map((route) => ({
    url: `${baseUrl}${route}`,
    lastModified: now,
    changeFrequency: route === "" ? "daily" : "monthly",
    priority: route === "" ? 1 : route === "/signup" || route === "/login" ? 0.8 : 0.6,
  }));

  const serviceRoutes: MetadataRoute.Sitemap = LEGAL_SERVICES.map((service) => ({
    url: `${baseUrl}/services/${service.slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  return [...staticRoutes, ...serviceRoutes];
}