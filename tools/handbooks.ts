import { crc32 } from "node:zlib";
import { lexer, type Token, type Tokens } from "marked";
import { forReaders } from "./guides.js";

// Joins a station's guides into one handbook, and writes it as a Word file that Google Docs
// can import. tools/handbooks-build.ts reads the guides and saves the files.

export interface Station {
  guide: string;
  title: string;
  screen: string;
  readers: string;
}

export const STATIONS = [
  {
    guide: "front-desk",
    title: "Front desk handbook",
    screen: "Use the front desk screen",
    readers: "front desk volunteers",
  },
  {
    guide: "distribution",
    title: "Distribution handbook",
    screen: "Use the distribution screen",
    readers: "distribution volunteers",
  },
] as const satisfies readonly Station[];

export interface HandbookParts {
  card: string;
  gettingStarted: string;
  guide: string;
}

function sectionTitles(markdown: string): Map<string, string> {
  return new Map(
    [...markdown.matchAll(/^## (\d+)\. (.*)$/gm)].map(([, number = "", title = ""]) => [
      number,
      title,
    ]),
  );
}

const named =
  (titles: Map<string, string>) =>
  (reference: string, number: string): string => {
    const title = titles.get(number);
    if (!title) throw new Error(`A guide refers to "${reference}", which does not exist`);
    return `**${title}**`;
  };

export function handbookMarkdown(station: Station, parts: HandbookParts): string {
  const started = sectionTitles(parts.gettingStarted);

  // Section numbers mean nothing once the guides are joined, so a reference names the section.
  const sections = (markdown: string): string => {
    const own = sectionTitles(markdown);
    const text = forReaders(markdown);
    return text
      .slice(text.search(/^## /m))
      .replace(/^---$\n?/gm, "")
      .replace(/^## \d+\. /gm, "## ")
      .replace(/section (\d+) of \*\*Getting started\*\*/g, named(started))
      .replace(/section (\d+)/g, named(own))
      .trim();
  };

  return `# About this handbook

This handbook is for ${station.readers}. You can read it without the app, or print it.

- The app has the same guide. Tap **Help** at the top of the screen.
- If this handbook and the in-app guide do not agree, follow the in-app guide. It changes with the app. This handbook does not.
- The pictures show made-up data.
- Never write a Family's name, or a password, in this handbook.

# Quick card

${sections(parts.card)}

# Get started

${sections(parts.gettingStarted)}

# ${station.screen}

${sections(parts.guide)}
`;
}

// Sizes: Word measures the page in twentieths of a point, and pictures in 914,400ths of an inch.
const TEXT_WIDTH = 9360;
const INCH = 914_400;
const LINE_COLOR = "B8C4BC";

const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const NAMESPACES = `xmlns:w="${WORD}" xmlns:r="${OFFICE}" xmlns:wp="${DRAWING}/wordprocessingDrawing" xmlns:a="${DRAWING}/main" xmlns:pic="${DRAWING}/picture"`;
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

const escapeXml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const run = (text: string, style = "") =>
  `<w:r><w:rPr>${style}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;

const paragraph = (runs: string, style = "") => `<w:p><w:pPr>${style}</w:pPr>${runs}</w:p>`;

const field = (code: string, shown: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${shown}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;

// Stops on anything it cannot show, so that no part of a guide goes missing without notice.
function unsupported(token: Token): never {
  throw new Error(`A handbook cannot show Markdown of type "${token.type}": ${token.raw}`);
}

function inline(tokens: Token[] = [], style = ""): string {
  return tokens
    .map((token) => {
      if (token.type === "strong") return inline(token.tokens, `${style}<w:b/>`);
      if (token.type === "text" || token.type === "escape") return run(token.text as string, style);
      return unsupported(token);
    })
    .join("");
}

function table(token: Tokens.Table): string {
  const first = Math.round(TEXT_WIDTH / 3);
  const rest = Math.floor((TEXT_WIDTH - first) / (token.header.length - 1));
  const widths = token.header.map((_, column) => (column === 0 ? first : rest));
  const row = (cells: Tokens.TableCell[], heading: boolean) => {
    const shown = cells.map(
      (cell, column) =>
        `<w:tc><w:tcPr><w:tcW w:w="${widths[column]}" w:type="dxa"/>${heading ? '<w:shd w:val="clear" w:color="auto" w:fill="DDE9E1"/>' : ""}</w:tcPr>${paragraph(inline(cell.tokens, heading ? "<w:b/>" : ""), '<w:spacing w:before="0" w:after="0"/>')}</w:tc>`,
    );
    return `<w:tr><w:trPr><w:cantSplit/>${heading ? "<w:tblHeader/>" : ""}</w:trPr>${shown.join("")}</w:tr>`;
  };
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"].map(
    (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="${LINE_COLOR}"/>`,
  );
  const margins = Object.entries({ top: 70, left: 110, bottom: 70, right: 110 }).map(
    ([side, width]) => `<w:${side} w:w="${width}" w:type="dxa"/>`,
  );
  const columns = widths.map((width) => `<w:gridCol w:w="${width}"/>`);
  return `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/><w:tblBorders>${borders.join("")}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar>${margins.join("")}</w:tblCellMar></w:tblPr><w:tblGrid>${columns.join("")}</w:tblGrid>${row(token.header, true)}${token.rows.map((cells) => row(cells, false)).join("")}</w:tbl>${paragraph("")}`;
}

function picture(description: string, png: Buffer, id: number): string {
  // A PNG file holds its width and height at these places.
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const widest = width > 700 ? 6.3 : width < 450 ? 3.3 : 4.6;
  const inches = Math.min(widest, (5.2 * width) / height);
  const across = Math.round(inches * INCH);
  const down = Math.round((across * height) / width);
  const name = `id="${id}" name="Picture ${id}" descr="${escapeXml(description)}"`;
  return paragraph(
    `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${across}" cy="${down}"/><wp:docPr ${name}/><a:graphic><a:graphicData uri="${DRAWING}/picture"><pic:pic><pic:nvPicPr><pic:cNvPr ${name}/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="image${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${across}" cy="${down}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:ln w="9525"><a:solidFill><a:srgbClr val="${LINE_COLOR}"/></a:solidFill></a:ln></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`,
    '<w:spacing w:before="120" w:after="160"/>',
  );
}

const style = (id: string, name: string, size: number, before: number, after: number, more = "") =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${more.includes("outlineLvl") ? "<w:keepNext/>" : ""}<w:spacing w:before="${before}" w:after="${after}"/>${more}</w:pPr><w:rPr>${id === "TOC2" ? "" : "<w:b/>"}<w:color w:val="${id === "Heading1" ? "1F6B45" : "1D2B24"}"/><w:sz w:val="${size}"/></w:rPr></w:style>`;

function styles(): string {
  return `${XML}<w:styles ${NAMESPACES}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:sz w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${style("Title", "Title", 52, 0, 80)}${style("Heading1", "heading 1", 36, 0, 160, '<w:outlineLvl w:val="0"/>')}${style("Heading2", "heading 2", 26, 280, 100, '<w:outlineLvl w:val="1"/>')}${style("TOC1", "toc 1", 22, 100, 30)}${style("TOC2", "toc 2", 20, 0, 20, '<w:ind w:left="360"/>')}</w:styles>`;
}

// List 1 is the bullets. Each numbered list has a definition of its own, so that it starts at 1.
function numbering(lists: number): string {
  const ids = Array.from({ length: lists }, (_, index) => index + 1);
  const definitions = ids.map(
    (id) =>
      `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${id === 1 ? "bullet" : "decimal"}"/><w:lvlText w:val="${id === 1 ? "•" : "%1."}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="540" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>`,
  );
  const uses = ids.map((id) => `<w:num w:numId="${id}"><w:abstractNumId w:val="${id}"/></w:num>`);
  return `${XML}<w:numbering ${NAMESPACES}>${definitions.join("")}${uses.join("")}</w:numbering>`;
}

interface Heading {
  level: number;
  text: string;
}

function renderBody(markdown: string, readPicture: (src: string) => Buffer) {
  const contents: Heading[] = [];
  const pictures: Buffer[] = [];
  let lists = 1;

  const block = (token: Token): string => {
    switch (token.type) {
      case "space":
        return "";
      case "heading": {
        contents.push({ level: token.depth as number, text: token.text as string });
        const id = contents.length;
        return paragraph(
          `<w:bookmarkStart w:id="${id}" w:name="_Toc${id}"/>${inline(token.tokens)}<w:bookmarkEnd w:id="${id}"/>`,
          `<w:pStyle w:val="Heading${token.depth}"/>${token.depth === 1 ? "<w:pageBreakBefore/>" : ""}`,
        );
      }
      case "table":
        return table(token as Tokens.Table);
      case "list": {
        const { ordered, items } = token as Tokens.List;
        const list = ordered ? ++lists : 1;
        const inList = `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${list}"/></w:numPr><w:spacing w:after="60"/>`;
        return items
          .flatMap((item) => item.tokens)
          .filter((line) => line.type !== "space")
          .map((line) =>
            line.type === "text" || line.type === "paragraph"
              ? paragraph(inline((line as Tokens.Text).tokens), inList)
              : unsupported(line),
          )
          .join("");
      }
      case "paragraph": {
        const [only, ...others] = token.tokens ?? [];
        if (only?.type !== "image" || others.length > 0) return paragraph(inline(token.tokens));
        const png = readPicture(only.href as string);
        return picture(only.text as string, png, pictures.push(png));
      }
      default:
        return unsupported(token);
    }
  };
  const body = lexer(markdown).map(block).join("");

  return { body, contents, pictures, lists };
}

function tableOfContents(contents: Heading[]): string {
  const entries = contents.map(({ level, text }, index) =>
    paragraph(
      `<w:hyperlink w:anchor="_Toc${index + 1}" w:history="1">${run(text, '<w:color w:val="1155CC"/><w:u w:val="single"/>')}</w:hyperlink>`,
      `<w:pStyle w:val="TOC${level}"/>`,
    ),
  );
  // The field starts in the first entry and ends in the last, so Word and Google Docs both
  // see one table of contents that they can update.
  const [start, end] = field('TOC \\o "1-2" \\n \\h \\z \\u', "|").split("|") as [string, string];
  return entries
    .join("")
    .replace("</w:pPr>", `</w:pPr>${start}`)
    .replace(/<\/w:p>$/, `${end}</w:p>`);
}

const partType = (part: string, kind: string) =>
  `<Override PartName="/word/${part}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/>`;
const link = (id: string, kind: string, target: string) =>
  `<Relationship Id="${id}" Type="${OFFICE}/${kind}" Target="${target}"/>`;
const links = (all: string[]) =>
  `${XML}<Relationships xmlns="${PACKAGE}/relationships">${all.join("")}</Relationships>`;

export function handbookDocx(
  title: string,
  subtitle: string,
  markdown: string,
  readPicture: (src: string) => Buffer,
): Buffer {
  const { body, contents, pictures, lists } = renderBody(markdown, readPicture);
  const front = `${paragraph(run(title), '<w:pStyle w:val="Title"/>')}${paragraph(run("Food bank shift tracker"))}${paragraph(run(subtitle))}${paragraph(run("Table of contents", '<w:b/><w:sz w:val="30"/>'), '<w:spacing w:before="240" w:after="120"/>')}${tableOfContents(contents)}`;
  const small = '<w:sz w:val="18"/>';
  const footer = paragraph(`${run(`${title}. Page `, small)}${field("PAGE", run("1", small))}`);
  const pictureNames = pictures.map((_, index) => `image${index + 1}`);
  return zip({
    "[Content_Types].xml": `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${partType("document", "document.main")}${partType("styles", "styles")}${partType("numbering", "numbering")}${partType("footer", "footer")}</Types>`,
    "_rels/.rels": links([link("document", "officeDocument", "word/document.xml")]),
    "word/document.xml": `${XML}<w:document ${NAMESPACES}><w:body>${front}${body}<w:sectPr><w:footerReference w:type="default" r:id="footer"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "word/_rels/document.xml.rels": links([
      ...["styles", "numbering", "footer"].map((part) => link(part, part, `${part}.xml`)),
      ...pictureNames.map((name) => link(name, "image", `media/${name}.png`)),
    ]),
    "word/styles.xml": styles(),
    "word/numbering.xml": numbering(lists),
    "word/footer.xml": `${XML}<w:ftr ${NAMESPACES}>${footer}</w:ftr>`,
    ...Object.fromEntries(
      pictures.map((png, index) => [`word/media/${pictureNames[index]}.png`, png]),
    ),
  });
}

// A Word file is a zip. Nothing is compressed, because pictures are most of the size and PNG
// files are compressed already. The fixed date gives the same file for the same guides.
function zip(files: Record<string, string | Buffer>): Buffer {
  const JANUARY_1_1980 = 0x21;
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const name = Buffer.from(path);
    // The fields that a file's own header and its line in the directory share.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0); // the version of the zip format needed: 2.0
    shared.writeUInt16LE(JANUARY_1_1980, 8);
    shared.writeUInt32LE(crc32(data), 10);
    shared.writeUInt32LE(data.length, 14);
    shared.writeUInt32LE(data.length, 18);
    shared.writeUInt16LE(name.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(offset, 10);
    parts.push(Buffer.from("PK\x03\x04"), shared, name, data);
    directory.push(Buffer.from("PK\x01\x02"), Buffer.from([20, 0]), shared, place, name);
    offset += 4 + shared.length + name.length + data.length;
  }
  const lines = Buffer.concat(directory);
  const end = Buffer.alloc(18);
  const count = Object.keys(files).length;
  end.writeUInt16LE(count, 4);
  end.writeUInt16LE(count, 6);
  end.writeUInt32LE(lines.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...parts, lines, Buffer.from("PK\x05\x06"), end]);
}
