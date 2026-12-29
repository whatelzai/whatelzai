// Public inventory. Keep historical names out of discovery and usage totals.
export const TOOL_SCOPES: Record<string, string> = {
  "community.overview": "events:read",
  "reports.list": "reports:read",
  "reports.create": "reports:write",
  "studio.list_briefs": "dashboard:read",
  "studio.check_incoming": "dashboard:read",
  "studio.import_incoming": "dashboard:write",
  "studio.write_copy": "dashboard:write",
  "reels.list_clips": "reels:read",
  social_prepare_post: "social:prepare",
  social_publish_post: "social:publish",
  list_docs: "docs:read",
  list_sections: "docs:read",
  read_section: "docs:read",
  read_doc: "docs:read",
  list_recent_changes: "docs:read",
  create_section: "docs:write",
  append_section: "docs:write",
  update_section: "docs:write",
  delete_section: "docs:write",
  set_doc_status: "docs:write",
  delete_doc: "docs:write",
  "dashboard.list_cards": "dashboard:read",
  "dashboard.upsert_card": "dashboard:write",
  "dashboard.delete_card": "dashboard:write",
  "testimonials.list": "testimonials:read",
  "testimonials.aggregate_keywords": "testimonials:read",
  "testimonials.update": "testimonials:write", // 'featured' uses testimonials:feature instead
  "system.metrics": "system:read",
};

export const WRITE_VERBS = new Set(
  Object.keys(TOOL_SCOPES).filter(
    (name) => !TOOL_SCOPES[name].endsWith(":read"),
  ),
);

const aliases: Record<string, string> = {
  "testimonials.get": "testimonials.list",
  "testimonials.list_public": "testimonials.list",
  "testimonials.list_all": "testimonials.list",
  "testimonials.set_headline": "testimonials.update",
  "testimonials.set_keywords": "testimonials.update",
  "testimonials.set_featured": "testimonials.update",
  patch_section: "update_section",
  rename_section: "update_section",
  move_section: "update_section",
  trash_doc: "set_doc_status",
  restore_doc: "set_doc_status",
};

export function canonicalAction(name: string): string {
  return Object.hasOwn(aliases, name) ? aliases[name] : name;
}
