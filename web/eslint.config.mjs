import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // On-screen copy never uses em-dashes or middle-dot separators.
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...["JSXText[value=/[—·]/]", "Literal[value=/[—·]/]", "TemplateElement[value.raw=/[—·]/]"].map(
          (selector) => ({
            selector,
            message: "Use a comma, period or layout instead of an em-dash or middle dot.",
          }),
        ),
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
