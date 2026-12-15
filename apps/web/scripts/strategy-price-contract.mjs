// The contracts package carries no Zod, so the API and mobile need none. Emit
// the inferred wire types alone into packages/contracts.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const source = fileURLToPath(new URL("../lib/strategy-prices.ts", import.meta.url));
const target = new URL("../../../packages/contracts/src/strategy-prices.ts", import.meta.url);
const program = ts.createProgram([source], {
  strict: true,
  skipLibCheck: true,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  target: ts.ScriptTarget.ES2022,
  types: [],
});
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) throw new Error(ts.flattenDiagnosticMessageText(diagnostics[0].messageText, "\n"));
const checker = program.getTypeChecker();
const lines = ["// Generated from apps/web/lib/strategy-prices.ts by pnpm generate:prices in apps/web/.\n"];
for (const node of program.getSourceFile(source).statements) {
  if (ts.isTypeAliasDeclaration(node)) {
    const type = checker.getTypeAtLocation(node);
    const shape = checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias | ts.TypeFormatFlags.MultilineObjectLiterals);
    lines.push(`export type ${node.name.text} = ${shape};\n`);
  } else if (ts.isVariableStatement(node) && node.declarationList.declarations[0].name.getText() === "PRICE_MODES") {
    lines.push(node.getText() + "\n");
  }
}
const generated = ts.createSourceFile("strategy-prices.ts", lines.join("\n"), ts.ScriptTarget.ES2022);
const output = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed }).printFile(generated);
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8") !== output) throw new Error("Run pnpm generate:prices in apps/web/ to update packages/contracts.");
} else {
  writeFileSync(target, output);
}
