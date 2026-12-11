import type { MetadataRoute } from "next";

/**
 * Web app manifest (Package 5, P2-M10): lets a phone add SiteLedger to its home screen. Installing needs HTTPS outside
 * localhost; real-device checks wait for staging (C-7). No personal data here.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SiteLedger",
    short_name: "SiteLedger",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
