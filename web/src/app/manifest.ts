import type { MetadataRoute } from "next";

// Makes WorkPing installable as an app on phones (Android "Install app", iPhone "Add to Home Screen") and laptops.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "WorkPing – Daily Reports",
    short_name: "WorkPing",
    description: "Write your daily task report, let AI polish it, and send it to your WhatsApp group.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f3f6f5",
    theme_color: "#064e3b",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
