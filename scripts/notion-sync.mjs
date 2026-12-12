// md fayllarını Notion səhifələrinə birtərəfli köçürür (repo -> Notion).
// Xəritə: docs/notion-map.json  { "docs/x.md": "<notion page id>" }
// Token: NOTION_TOKEN (GitHub secret). Səhifə integration ilə paylaşılmalıdır.
import { readFileSync } from "node:fs";
import { Client } from "@notionhq/client";
import { markdownToBlocks } from "@tryfabric/martian";

const token = process.env.NOTION_TOKEN;
if (!token) throw new Error("NOTION_TOKEN yoxdur");
const notion = new Client({ auth: token });
const map = JSON.parse(readFileSync("docs/notion-map.json", "utf8"));

async function clearChildren(pageId) {
  let cursor;
  do {
    const res = await notion.blocks.children.list({ block_id: pageId, start_cursor: cursor, page_size: 100 });
    for (const b of res.results) await notion.blocks.delete({ block_id: b.id });
    cursor = res.has_more ? res.next_cursor : undefined;
  } while (cursor);
}

for (const [file, pageId] of Object.entries(map)) {
  const md = readFileSync(file, "utf8");
  const blocks = markdownToBlocks(md);
  await clearChildren(pageId);
  for (let i = 0; i < blocks.length; i += 100) {
    await notion.blocks.children.append({ block_id: pageId, children: blocks.slice(i, i + 100) });
  }
  console.log(`OK ${file} -> ${pageId} (${blocks.length} blok)`);
}
