import type { GenerateResponse, PipelineStep } from "../api/types";

const installCommand = `if [ -f package-lock.json ] || [ -f npm-shrinkwrap.json ]; then
  npm ci
else
  npm install
fi`;

const detectedStack = {
  language: "TYPESCRIPT",
  languageVersion: "22",
  buildTool: "NPM",
  frameworks: ["react"],
  hasTests: true,
  hasDockerfile: true,
  defaultBranch: "main",
  hasNpmLockfile: true,
  hasNpmTestScript: true,
};

function step(
  id: string,
  label: string,
  stage: string,
  needs: string[],
  command: string,
): PipelineStep {
  return { id, label, stage, actionType: id, needs, details: { command } };
}

const gitlabContent = `stages:
  - build
  - test
  - docker

default:
  image: node:22

build:
  stage: build
  script:
    - |-
${installCommand
  .split("\n")
  .map((line) => "      " + line)
  .join("\n")}
    - npm run build --if-present

test:
  stage: test
  script:
    - npm run test --if-present

docker:
  stage: docker
  image: docker:27
  services:
    - docker:27-dind
  script:
    - docker build -t "app:$CI_COMMIT_SHORT_SHA" .
`;

const jenkinsContent = `pipeline {
  agent {
    docker { image 'node:22' }
  }
  options {
    skipDefaultCheckout()
  }
  stages {
    stage('Checkout') {
      steps {
        checkout scm
      }
    }
    stage('Build') {
      steps {
        sh '''
${installCommand
  .split("\n")
  .map((line) => "          " + line)
  .join("\n")}
        '''
        sh 'npm run build --if-present'
      }
    }
    stage('Test') {
      steps {
        sh 'npm run test --if-present'
      }
    }
    stage('Docker') {
      when { branch 'main' }
      steps {
        sh "docker build -t app:\${env.BUILD_NUMBER} ."
      }
    }
  }
}
`;

const githubContent = `name: CI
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
`;

const demos: Record<string, GenerateResponse> = {
  GITLAB_CI: {
    repoUrl: "https://github.com/demo/pipeline-demo",
    detectedStack,
    pipeline: {
      platform: "GITLAB_CI",
      fileName: ".gitlab-ci.yml",
      content: gitlabContent,
      structure: {
        stages: ["build", "test", "docker"],
        nodes: [
          step("install", "Install dependencies", "build", [], installCommand),
          step("build", "Build project", "build", ["install"], "npm run build --if-present"),
          step("test", "Run tests", "test", ["build"], "npm run test --if-present"),
          step("docker", "Build Docker image", "docker", ["test"], 'docker build -t "app:$CI_COMMIT_SHORT_SHA" .'),
        ],
      },
    },
    warnings: [],
  },
  JENKINS: {
    repoUrl: "https://github.com/demo/pipeline-demo",
    detectedStack,
    pipeline: {
      platform: "JENKINS",
      fileName: "Jenkinsfile",
      content: jenkinsContent,
      structure: {
        stages: ["Checkout", "Build", "Test", "Docker"],
        nodes: [
          step("checkout", "Checkout", "Checkout", [], "checkout scm"),
          step("install", "Install dependencies", "Build", ["checkout"], installCommand),
          step("build", "Build project", "Build", ["install"], "npm run build --if-present"),
          step("test", "Run tests", "Test", ["build"], "npm run test --if-present"),
          step("docker", "Build Docker image", "Docker", ["test"], "docker build -t app:${env.BUILD_NUMBER} ."),
        ],
      },
    },
    warnings: [],
  },
  GITHUB_ACTIONS: {
    repoUrl: "https://github.com/demo/pipeline-demo",
    detectedStack,
    pipeline: {
      platform: "GITHUB_ACTIONS",
      fileName: "ci.yml",
      content: githubContent,
      structure: {
        stages: ["ci"],
        nodes: [
          step("checkout", "Checkout", "ci", [], "uses: actions/checkout@v4\nwith:\n  persist-credentials: false"),
          step("setup", "Set up runtime", "ci", ["checkout"], "uses: actions/setup-node@v4\nwith:\n  node-version: '22'"),
          step("install", "Install dependencies", "ci", ["setup"], installCommand),
          step("build", "Build project", "ci", ["install"], "npm run build --if-present"),
          step("test", "Run tests", "ci", ["build"], "npm run test --if-present"),
          step("docker", "Build Docker image", "ci", ["test"], 'docker build -t "app:$GITHUB_SHA" .'),
        ],
      },
    },
    warnings: [],
  },
};

export function getDemoResponse(platform: string): GenerateResponse {
  return demos[platform] ?? demos.GITLAB_CI;
}