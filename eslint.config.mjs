import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Project guard rails (CLAUDE.md): exact money only, no raw HTML injection.
    rules: {
      "no-restricted-globals": ["error", { name: "parseFloat", message: "Money must use decimal.js helpers in src/lib/money.ts." }],
      "no-restricted-properties": [
        "error",
        { object: "Number", property: "parseFloat", message: "Money must use decimal.js helpers in src/lib/money.ts." },
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: "Raw HTML injection is not allowed." },
        { selector: "CallExpression[callee.property.name='toFixed']", message: "Format money with formatINR() from src/lib/money.ts." },
      ],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // The money module is the single place allowed to format decimals.
    files: ["src/lib/money.ts"],
    rules: { "no-restricted-syntax": "off" },
  },
  globalIgnores([".next/**", "out/**", "build/**", "dist/**", "next-env.d.ts", "src/generated/**", "storage/**", "storage-test/**", "playwright-report/**", "test-results/**"]),
]);

export default eslintConfig;
