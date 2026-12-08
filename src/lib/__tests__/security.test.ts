import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT_DIR = process.cwd();

function collectFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

describe("Security, secret hygiene & UI polish audit", () => {
  it("contains zero hardcoded CoinGecko API keys or NEXT_PUBLIC_COINGECKO vars", () => {
    const srcFiles = collectFiles(path.join(ROOT_DIR, "src")).filter(
      (file) => !file.endsWith("security.test.ts"),
    );
    const checkTargets = [...srcFiles, path.join(ROOT_DIR, ".env.example")];

    for (const file of checkTargets) {
      const content = fs.readFileSync(file, "utf8");
      expect(content, `Literal CG key in ${file}`).not.toMatch(
        /CG-[A-Za-z0-9]{16,}/,
      );
      expect(content, `NEXT_PUBLIC_COINGECKO leak in ${file}`).not.toContain(
        "NEXT_PUBLIC_COINGECKO",
      );
    }
  });

  it("enforces .gitignore blocking of .env* secrets while keeping .env.example", () => {
    const gitignore = fs.readFileSync(path.join(ROOT_DIR, ".gitignore"), "utf8");
    expect(gitignore).toContain(".env*");
    expect(gitignore).toContain("!.env.example");
  });

  it("contains zero leftover Stage placeholder copy in src/components or src/app", () => {
    const uiFiles = [
      ...collectFiles(path.join(ROOT_DIR, "src", "components")),
      ...collectFiles(path.join(ROOT_DIR, "src", "app")),
    ];

    for (const file of uiFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(content, `Leftover Stage copy in ${file}`).not.toMatch(
        /\bStage\s+[1-9]\b/,
      );
    }
  });
});
