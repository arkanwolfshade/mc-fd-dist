import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { handbookDocx, handbookMarkdown, STATIONS } from "./handbooks.js";

const guide = (title: string, body: string) =>
  `# ${title}\n**Version 1.0.0** · Shift tracker · 2026-11-08 · For volunteers\n\n---\n\n## AI READING INSTRUCTION\n\nRead it.\n\n---\n\n${body}`;

const PARTS = {
  card: guide("Card", "## Serve\n\n**[SPEC]**\n1. Tap **Confirm**.\n"),
  gettingStarted: guide(
    "Getting started",
    "## 1. Open\n\nOpen it.\n\n---\n\n## 2. Offline\n\nWait.\n",
  ),
  guide: guide(
    "Front desk guide",
    "## 1. Screen\n\nRead section 2 of **Getting started**.\n\n## 2. Fix\n\n**[BUG] It stops**\nSymptom: Nothing.\nCause: A fault.\nFix: Do section 1.\n",
  ),
};

describe("handbookMarkdown", () => {
  const text = handbookMarkdown(STATIONS[0], PARTS);

  it("puts the quick card first, then getting started, then the station's guide", () => {
    expect(text.match(/^#+ .*/gm)).toEqual([
      "# About this handbook",
      "# Quick card",
      "## Serve",
      "# Get started",
      "## Open",
      "## Offline",
      "# Use the front desk screen",
      "## Screen",
      "## Fix",
    ]);
  });

  it("names a section that a guide refers to by number", () => {
    expect(text).toContain("Read **Offline**.");
    expect(text).toContain("Do **Screen**.");
  });

  it("refuses a reference to a section that is not there", () => {
    const broken = { ...PARTS, guide: guide("Guide", "## 1. Screen\n\nRead section 9.\n") };
    expect(() => handbookMarkdown(STATIONS[0], broken)).toThrow("section 9");
  });

  it.each(STATIONS)("builds the $title from the guides as they are now", (station) => {
    const read = (name: string) => readFileSync(resolve(`docs/guides/en/${name}.md`), "utf8");
    const real = handbookMarkdown(station, {
      card: read(`${station.guide}-card`),
      gettingStarted: read("getting-started"),
      guide: read(station.guide),
    });
    expect(real).toContain(`# ${station.screen}`);
    expect(real).not.toMatch(/\[(SPEC|BUG|NOTE|\?)\]|<!--|section \d/);
    expect(() => handbookDocx("Title", "Line", real, readPicture)).not.toThrow();
  });
});

const readPicture = (src: string) => readFileSync(resolve("docs/guides/en", src));

// The parts of the file are stored without compression, so their text can be read here.
const docx = (markdown: string) =>
  handbookDocx("Desk & door", "A line", markdown, readPicture).toString("utf8");

describe("handbookDocx", () => {
  it("links each entry in the table of contents to its own heading, even when two match", () => {
    const text = docx("# One\n\n## Fix\n\n# Two\n\n## Fix\n");
    const links = [...text.matchAll(/w:anchor="([^"]+)"/g)].map((match) => match[1]);
    const headings = [...text.matchAll(/w:bookmarkStart w:id="\d+" w:name="([^"]+)"/g)];
    expect(links).toHaveLength(4);
    expect(new Set(links).size).toBe(4);
    expect(headings.map((match) => match[1])).toEqual(links);
  });

  it("starts each numbered list again at 1", () => {
    const text = docx("1. First\n2. Second\n\nThen:\n\n1. Again\n\n- A point\n");
    const lists = [...text.matchAll(/w:numId w:val="(\d+)"/g)].map((match) => match[1]);
    expect(lists).toEqual(["2", "2", "3", "1"]);
  });

  it("keeps bold text, tables and pictures with their descriptions", () => {
    const text = docx(
      "Tap **Save**.\n\n| People | Bags |\n|---|---|\n| 1 to 4 | 1 |\n\n![The form](../images/sign-in.png)\n",
    );
    expect(text).toContain('<w:b/></w:rPr><w:t xml:space="preserve">Save</w:t>');
    expect(text.match(/<w:tc>/g)).toHaveLength(4);
    expect(text).toContain('descr="The form"');
    expect(text).toContain("word/media/image1.png");
  });

  it("escapes characters that mean something in the file's own markup", () => {
    expect(docx("# A\n\nFood & drink < 5 lb\n")).toContain("Food &amp; drink &lt; 5 lb");
    expect(docx("# A\n")).toContain("Desk &amp; door");
  });

  it("refuses Markdown it cannot show, so that nothing goes missing", () => {
    expect(() => docx("> A quotation\n")).toThrow("blockquote");
    expect(() => docx("See [a page](https://example.com).\n")).toThrow("link");
  });
});
