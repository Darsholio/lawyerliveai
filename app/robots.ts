import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/login", "/signup", "/privacy-policy", "/terms&condtions"],
      disallow: [
        "/admin",
        "/legal-consultant",
        "/profile",
        "/messages",
        "/notifications",
        "/payments",
        "/tasks",
        "/change-password",
        "/forgot-password",
        "/background-location",
        "/client",
        "/lawyer",
        "/offline",
        "/api/",
      ],
    },
    sitemap: "https://lawyerliveai.com/sitemap.xml",
  };
}