// md fayllarını Notion-a birtərəfli köçürür (repo -> Notion). Konfiqurasiya: .notion-sync.json
// { "parentPageId": "<Notion ana səhifə>", "paths": ["docs", "README.md"] }  (qovluq və ya tək md fayl)
// Hər md = ana səhifənin altında bir alt səhifə (başlıq = fayl yolu). NOTION_TOKEN secret-dir.
// push: yalnız dəyişən/silinən md-lər. workflow_dispatch: hamısı (tam yenilənmə).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, posix } from "node:path";
import { execFileSync } from "node:child_process";
import { Client } from "@notionhq/client";
import { markdownToBlocks } from "@tryfabric/martian";

const cfg = JSON.parse(readFileSync(".notion-sync.json", "utf8"));
const token = process.env.NOTION_TOKEN;
if (!token) throw new Error("NOTION_TOKEN yoxdur");
const notion = new Client({ auth: token });
const roots = (cfg.paths || ["docs"]).map((r) => r.replace(/\/$/, ""));
const repo = process.env.GITHUB_REPOSITORY || "";
const branch = process.env.GITHUB_REF_NAME || "main";
const before = process.env.BEFORE_SHA || "";

const walk = (d) =>
  d.toLowerCase().endsWith(".md") ? (existsSync(d) ? [d] : []) : !existsSync(d) ? [] : readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(d, e.name)) : e.name.toLowerCase().endsWith(".md") ? [join(d, e.name).split("\\").join("/")] : []);
const rootOf = (p) => roots.find((r) => r === p || p.startsWith(r + "/"));
const titleOf = (p) => (roots.length === 1 && roots[0] !== p ? p.slice(roots[0].length + 1) : p).replace(/\//g, " / ");

let changed = roots.flatMap(walk);
let deleted = [];
if (before && !/^0+$/.test(before)) {
  try {
    const out = execFileSync("git", ["diff", "--name-status", "--no-renames", before, "HEAD", "--", ...roots], { encoding: "utf8" });
    changed = []; 
    for (const line of out.split("\n").filter(Boolean)) {
      const [st, p] = line.split("\t");
      if (!p.toLowerCase().endsWith(".md") || !rootOf(p)) continue;
      (st === "D" ? deleted : changed).push(p);
    }
  } catch { /* əvvəlki commit tapılmadı: tam yenilənmə */ }
}
console.log(`dəyişən: ${changed.length}, silinən: ${deleted.length}`);

async function childPages() {
  const m = new Map(); let cursor;
  do {
    const r = await notion.blocks.children.list({ block_id: cfg.parentPageId, start_cursor: cursor, page_size: 100 });
    for (const b of r.results) if (b.type === "child_page") m.set(b.child_page.title, b.id);
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return m;
}
async function clear(id) {
  let cursor;
  do {
    const r = await notion.blocks.children.list({ block_id: id, start_cursor: cursor, page_size: 100 });
    for (const b of r.results) await notion.blocks.delete({ block_id: b.id });
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
}
// Notion nisbi linkləri qəbul etmir: repo daxilindəki linkləri mütləq GitHub linkinə çevir.
const fixLinks = (md, path) =>
  md.replace(/(!?)\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (m, bang, text, url) => {
    if (/^(https?:|mailto:)/i.test(url)) return m;
    if (url.startsWith("#")) return text;
    const rel = posix.normalize(posix.join(posix.dirname(path), url.split(/[?#]/)[0]));
    return rel.startsWith("..") ? text : `[${text}](https://github.com/${repo}/blob/${branch}/${rel})`;
  });
const prep = (md, path) =>
  fixLinks(md, path).replace(/<summary>([\s\S]*?)<\/summary>/gi, (_, t) => `\n**${t.trim()}**\n`).replace(/<\/?details[^>]*>/gi, "\n");
const failed = [];
const pages = await childPages();

for (const path of changed) {
  if (!existsSync(path)) continue;
  try {
  const title = titleOf(path);
  const src = `https://github.com/${repo}/blob/${branch}/${path}`;
  const blocks = markdownToBlocks(`_Mənbə: [${path}](${src}). Avtomatik köçürülür, Notion-da əl ilə dəyişmə._\n\n` + prep(readFileSync(path, "utf8"), path));
  let id = pages.get(title);
  if (id) await clear(id);
  else {
    const p = await notion.pages.create({
      parent: { page_id: cfg.parentPageId },
      icon: { type: "emoji", emoji: "🔄" },
      properties: { title: { title: [{ type: "text", text: { content: title } }] } },
    });
    id = p.id; pages.set(title, id);
  }
  for (let i = 0; i < blocks.length; i += 100)
    await notion.blocks.children.append({ block_id: id, children: blocks.slice(i, i + 100) });
  console.log(`OK ${path} -> ${title} (${blocks.length} blok)`);
  } catch (e) { failed.push(path); console.error(`XƏTA ${path}: ${e.message}`); }
}
for (const path of deleted) {
  const id = pages.get(titleOf(path));
  if (id) { await notion.pages.update({ page_id: id, archived: true }); console.log(`ARXİV ${path}`); }
}
if (failed.length) { console.error(`Alınmadı: ${failed.join(", ")}`); process.exit(1); }
