import { defineConfig, type OxlintConfig } from "oxlint";
import { withBaseline } from "outtrue";
import recommended from "outtrue/configs/recommended.json" with { type: "json" };
import codeRecommended from "outtrue/configs/code-recommended.json" with { type: "json" };
import baseline from "./lint/design-system-baseline.json" with { type: "json" };

export default defineConfig(
  withBaseline(
    {
      extends: [recommended as OxlintConfig, codeRecommended as OxlintConfig],
      ignorePatterns: [".next/**", "out/**", "build/**", "next-env.d.ts", "src/gen/**"],
      plugins: ["jsx-a11y", "react", "nextjs", "react-perf", "import", "promise"],
      settings: {
        "design-system": {
          primitives: "src/components/ui",
        },
      },
      rules: {
        "no-unused-vars": "error",
        "design-system/semantic-tokens-only": "error",
        "design-system/layout-only-classname": [
          "error",
          {
            allowFor: {
              ButtonPrimitive: [".*"],
            },
          },
        ],
      },
    },
    baseline,
  ),
);
