import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// Codacy runs Oxlint with the repository's .oxlintrc.json in a container that has no
// type-aware linter, so type-aware linting is asked for on the command line instead. Without
// these checks it could be switched off here without anything failing.

const manifest = JSON.parse(readFileSync("package.json", "utf8")) as {
  scripts: Record<string, string>;
  "lint-staged": Record<string, string | string[]>;
};

describe("linting", () => {
  it("uses type information in the lint script and the commit hook", () => {
    const hook = Object.values(manifest["lint-staged"]).flat();
    const commands = [manifest.scripts["lint"], ...hook.filter((c) => c.startsWith("oxlint"))];
    expect(commands).toEqual([
      "oxlint --type-aware --deny-warnings .",
      "oxlint --type-aware --deny-warnings",
    ]);
  });

  it("does not ask for type information in the file Codacy also reads", () => {
    expect(readFileSync(".oxlintrc.json", "utf8")).not.toMatch(/^\s*"typeAware"/m);
  });

  it("keeps Codacy's CSSLint, which cannot read custom properties, off the stylesheets", () => {
    const codacy = parse(readFileSync(".codacy.yaml", "utf8")) as {
      engines: Record<string, { exclude_paths: string[] }>;
    };
    expect(codacy.engines["csslint"]?.exclude_paths).toEqual(["**/*.css"]);
  });
});
