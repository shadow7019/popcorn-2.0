import type { Metadata } from "next";
import { TVHome } from "@/components/streaming/tv/TVHome";

export const metadata: Metadata = {
  title: "Popcorn TV",
  description: "TV mode — remote-first interface for televisions.",
};

/** The 10-foot UI. tvOS / Android TV wrappers load this route; TV browsers
 * arrive via the middleware UA redirect. Must not render any desktop chrome. */
export default function TVPage() {
  return <TVHome />;
}
