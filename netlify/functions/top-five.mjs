import { getStore } from "@netlify/blobs";
import { handlePublicTopFive } from "./lib/top-five.mjs";

// Public, read-only. GET /api/top-five?subject=<slug> returns that subject's Pick 5! worked
// problems and video IDs; with no subject it returns the subject list. Edited at /admin/;
// see netlify/functions/lib/top-five.mjs.
export default async (req) => {
  const slug = new URL(req.url).searchParams.get("subject");
  const result = await handlePublicTopFive(getStore("site"), slug);
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
};

export const config = { path: "/api/top-five" };
