import { cleanAdminPath } from "./admin-navigation";

// Labels double as stable audit keys. Never fall back to a path or page title.
const routes: Record<string, RegExp> = {
  Home: /^\/$/,
  Today: /^\/today$/,
  Chat: /^\/chat$/,
  Profile: /^\/(?:profile|settings)$/,
  "AI Access": /^\/profile\/ai-access(?:\/usage)?$/,
  Calendar: /^\/calendar$/,
  Focus: /^\/(?:personal\/|network-marketing\/|ai-business\/)?focus\/[^/]+$/,
  Rhythm: /^\/(?:rhythm\/[^/]+|today\/(?:routines(?:\/[^/]+)?|weekly))$/,
  Personal: /^\/personal$/,
  Money: /^\/personal\/money$/,
  Mandala: /^\/personal\/mandala$/,
  "Personal tools": /^\/personal\/tools$/,
  "NM Business": /^\/network-marketing$/,
  "Quarterly goals": /^\/network-marketing\/goals$/,
  Reports: /^\/network-marketing\/reports$/,
  Leads: /^\/network-marketing\/app\/leads(?:\/[^/]+)?$/,
  Culture: /^\/network-marketing\/app\/culture$/,
  "Product catalogue": /^\/network-marketing\/app\/catalogue$/,
  "Club calendar": /^\/network-marketing\/app\/calendar(?:\/event)?$/,
  "Club access": /^\/calendar-access$/,
  "Member resources": /^\/network-marketing\/app\/resources$/,
  Briefings: /^\/network-marketing\/app\/briefings(?:\/[^/]+)?$/,
  Community:
    /^\/(?:network-marketing\/app\/communities|community(?:\/chats(?:\/[^/]+)?)?)$/,
  People: /^\/users$/,
  Team: /^\/team(?:\/[^/]+)?$/,
  Marketing: /^\/marketing$/,
  "Reel bank": /^\/personal\/reels$/,
  Blog: /^\/blog(?:\/[^/]+)?$/,
  Testimonials: /^\/testimonials(?:\/templates)?(?:\/[^/]+)?$/,
  Events: /^\/(?:ai-business|(?:ai-business\/)?events(?:\/[^/]+)?)$/,
  "Event check-in": /^\/event-checkin$/,
  "Event invitations": /^\/ai-business\/invites$/,
  "Event attendees": /^\/ai-business\/people$/,
  "Event costs": /^\/ai-business\/costs$/,
  "Event operations": /^\/ai-business\/operations$/,
  Playbook: /^\/playbook$/,
  Website: /^\/(?:website|site-dashboard)$/,
};

export const ADMIN_FEATURES: readonly string[] = Object.keys(routes);

export function adminFeature(pathname: string): string | null {
  const path =
    cleanAdminPath(pathname.split(/[?#]/, 1)[0]).replace(/\/$/, "") || "/";
  return ADMIN_FEATURES.find((feature) => routes[feature].test(path)) ?? null;
}
