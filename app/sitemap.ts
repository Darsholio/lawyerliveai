import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = "https://lawyerliveai.com";
  const now = new Date();

  const routes = [
    "",
    "/login",
    "/signup",
    "/privacy-policy",
    "/terms&condtions",
  ];

  return routes.map((route) => ({
    url: `${baseUrl}${route}`,
    lastModified: now,
    changeFrequency: route === "" ? "daily" : "monthly",
    priority: route === "" ? 1 : route === "/signup" || route === "/login" ? 0.8 : 0.6,
  }));
}