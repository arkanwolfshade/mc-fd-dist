// Builds the station handbooks as Word files, from the same Markdown as the Help tab.
//
//   npm run docs:handbooks
//
// The files are written to dist/handbooks/. Upload one to Google Drive and open it as a
// Google Doc. A new copy does not include edits made to an earlier one.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { handbookDocx, handbookMarkdown, STATIONS } from "./handbooks.js";

const SOURCE = resolve("docs/guides/en");
const OUTPUT = resolve("dist/handbooks");

const read = (name: string) => readFileSync(join(SOURCE, `${name}.md`), "utf8");

mkdirSync(OUTPUT, { recursive: true });
for (const station of STATIONS) {
  const guide = read(station.guide);
  const date = /^\*\*Version .* · (\d{4}-\d{2}-\d{2}) · /m.exec(guide)?.[1];
  if (!date) throw new Error(`${station.guide}.md has no date in its version line`);
  const markdown = handbookMarkdown(station, {
    card: read(`${station.guide}-card`),
    gettingStarted: read("getting-started"),
    guide,
  });
  const day = new Date(date).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
  const subtitle = `For ${station.readers}. Matches the in-app guide of ${day}.`;
  const file = join(OUTPUT, `${station.title}.docx`);
  writeFileSync(
    file,
    handbookDocx(station.title, subtitle, markdown, (src) => readFileSync(join(SOURCE, src))),
  );
  console.log(`wrote ${file}`);
}
