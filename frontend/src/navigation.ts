import { useEffect, useState } from "react";

export const pageNames = [
  "Explore",
  "Find a story",
  "My library",
  "Collections",
  "Your taste",
  "Reading DNA",
] as const;
export type PageName = (typeof pageNames)[number];
const pageSlugs = [
  "explore",
  "discover",
  "library",
  "collections",
  "taste",
  "dna",
] as const;
export const discoveryModes = [
  "conversation",
  "title_finder",
  "image",
] as const;
export type DiscoveryMode = (typeof discoveryModes)[number];
export const categories = ["all", "bl", "manga", "manhwa", "manhua"] as const;
export const shelfIds = [
  "shoujo",
  "bl",
  "historical-romance",
  "josei-romance",
  "fantasy-adventure",
] as const;
export type AppRoute = {
  page: PageName;
  mode: DiscoveryMode;
  category: (typeof categories)[number];
  shelf: (typeof shelfIds)[number] | "";
  view: "browse" | "for-you";
  search: string;
  gems: boolean;
};
export function readRoute(search = location.search): AppRoute {
  const params = new URLSearchParams(search);
  const index = pageSlugs.findIndex((slug) => slug === params.get("page"));
  const view = params.get("view") === "for-you" ? "for-you" : "browse";
  const shelf =
    view === "browse"
      ? shelfIds.find((id) => id === params.get("shelf")) || ""
      : "";
  return {
    page: pageNames[index] || "Explore",
    mode:
      discoveryModes.find((mode) => mode === params.get("mode")) ||
      "conversation",
    view,
    shelf,
    category: shelf
      ? "all"
      : categories.find((category) => category === params.get("category")) ||
        "all",
    search: shelf ? "" : (params.get("q") || "").trim().slice(0, 200),
    gems: !shelf && params.get("gems") === "1",
  };
}
function routeUrl(route: AppRoute): string {
  const params = new URLSearchParams();
  if (route.page !== "Explore")
    params.set("page", pageSlugs[pageNames.indexOf(route.page)]);
  if (route.mode !== "conversation") params.set("mode", route.mode);
  if (route.view !== "browse") params.set("view", route.view);
  if (route.shelf) params.set("shelf", route.shelf);
  if (route.category !== "all") params.set("category", route.category);
  if (route.gems) params.set("gems", "1");
  if (route.search) params.set("q", route.search);
  return "/" + (params.size ? "?" + params.toString() : "") + location.hash;
}
export function useBrowserRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    // Canonicalize only parsed public navigation, without adding a history entry.
    // Unknown parameters (including any attempted permission flags) are discarded.
    const restore = () => {
      const current = readRoute();
      history.replaceState(history.state, "", routeUrl(current));
      setRoute(current);
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  const navigate = (patch: Partial<AppRoute>) => {
    const next = { ...readRoute(), ...patch };
    const normalized = readRoute(
      new URL(routeUrl(next), location.origin).search,
    );
    const url = routeUrl(normalized);
    if (url !== location.pathname + location.search + location.hash)
      history.pushState(null, "", url);
    setRoute(normalized);
  };
  return [route, navigate] as const;
}
