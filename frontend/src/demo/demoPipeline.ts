import type { GenerateResponse } from "../api/types";

const installCommand = `if [ -f package-lock.json ] || [ -f npm-shrinkwrap.json ]; then
  npm ci
else
  npm install
fi`;

export const DEMO_RESPONSE: GenerateResponse = {
  repoUrl: "https://github.com/demo/pipeline-demo",
  detectedStack: {
    language: "TYPESCRIPT",
    languageVersion: "22",
    buildTool: "NPM",
    frameworks: ["react"],
    hasTests: true,
    hasDockerfile: true,
    defaultBranch: "main",
    hasNpmLockfile: true,
    hasNpmTestScript: true,
  },
  pipeline: {
    platform: "GITHUB_ACTIONS",
    fileName: "ci.yml",
    content: `name: CI
"on": [push, pull_request]
permissions:
  contents: read
jobs:
  ci:
    runs-on: ubuntu-24.04
    steps:
      - name: Checkout
        uses: actions/checkout@v4
        with:
          persist-credentials: false
      - name: Set up runtime
        uses: actions/setup-node@v4
        with:
          node-version: '22'
      - name: Install dependencies
        run: |-
${installCommand
  .split("\n")
  .map((line) => "          " + line)
  .join("\n")}
      - name: Build project
        run: npm run build --if-present
      - name: Run tests
        run: npm run test --if-present
      - name: Build Docker image
        run: docker build -t "app:$GITHUB_SHA" .
`,
    structure: {
      stages: ["ci"],
      nodes: [
        {
          id: "checkout",
          label: "Checkout",
          stage: "ci",
          actionType: "checkout",
          needs: [],
          details: { command: "uses: actions/checkout@v4\nwith:\n  persist-credentials: false" },
        },
        {
          id: "setup",
          label: "Set up runtime",
          stage: "ci",
          actionType: "setup",
          needs: ["checkout"],
          details: { command: "uses: actions/setup-node@v4\nwith:\n  node-version: '22'" },
        },
        {
          id: "install",
          label: "Install dependencies",
          stage: "ci",
          actionType: "install",
          needs: ["setup"],
          details: { command: installCommand },
        },
        {
          id: "build",
          label: "Build project",
          stage: "ci",
          actionType: "build",
          needs: ["install"],
          details: { command: "npm run build --if-present" },
        },
        {
          id: "test",
          label: "Run tests",
          stage: "ci",
          actionType: "test",
          needs: ["build"],
          details: { command: "npm run test --if-present" },
        },
        {
          id: "docker",
          label: "Build Docker image",
          stage: "ci",
          actionType: "docker",
          needs: ["test"],
          details: { command: 'docker build -t "app:$GITHUB_SHA" .' },
        },
      ],
    },
  },
  warnings: [],
};