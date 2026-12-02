package com.pipelinegen.generator;

import com.pipelinegen.exception.UnsupportedStackException;
import com.pipelinegen.model.CiPlatform;
import com.pipelinegen.model.Language;
import com.pipelinegen.model.PipelineStructure;
import com.pipelinegen.model.PipelineStructure.Details;
import com.pipelinegen.model.PipelineStructure.Step;
import com.pipelinegen.model.ProjectStack;

import java.util.ArrayList;
import java.util.List;

final class PipelinePlan {

    private static final String NPM_INSTALL = """
            if [ -f package-lock.json ] || [ -f npm-shrinkwrap.json ]; then
                npm ci
            else
                npm install
            fi""";

    private static final String PIP_INSTALL = """
            if [ -f requirements.txt ]; then
                python -m pip install -r requirements.txt
            else
                python -m pip install .
            fi""";

    private PipelinePlan() {
    }

    static PipelineStructure create(ProjectStack stack, CiPlatform platform, String languageVersion) {
        List<Step> steps = new ArrayList<>();
        if (platform == CiPlatform.JENKINS) {
            add(steps, "checkout", "Checkout", "Checkout", "checkout scm");
        } else if (platform == CiPlatform.GITHUB_ACTIONS) {
            add(steps, "checkout", "Checkout", "ci", """
                    uses: actions/checkout@v7
                    with:
                      persist-credentials: false""");
            add(steps, "setup", "Set up runtime", "ci", githubSetup(stack.language(), languageVersion));
        }

        switch (stack.language()) {
            case JAVA -> addMavenSteps(steps, stack, platform);
            case TYPESCRIPT -> addNpmSteps(steps, stack, platform);
            case PYTHON -> addPipSteps(steps, stack, platform);
            case JAVASCRIPT -> throw new UnsupportedStackException("Для JavaScript нет шаблона");
        }

        List<String> stages = steps.stream().map(Step::stage).distinct().toList();
        return new PipelineStructure(stages, steps);
    }

    private static void addMavenSteps(List<Step> steps, ProjectStack stack, CiPlatform platform) {
        add(steps, "build", "Build project", stage(platform, "build", "Build"), "mvn -B package -DskipTests");
        if (stack.hasTests()) {
            add(steps, "test", "Run tests", stage(platform, "test", "Test"), "mvn -B test");
        }
        if (stack.hasDockerfile()) {
            String command = switch (platform) {
                case JENKINS -> "docker build -t app:${env.BUILD_NUMBER} .";
                case GITLAB_CI -> "docker build -t \"$CI_PROJECT_NAME:$CI_COMMIT_SHORT_SHA\" .";
                case GITHUB_ACTIONS -> "docker build -t \"app:$GITHUB_SHA\" .";
            };
            add(steps, "docker", "Build Docker image", stage(platform, "docker", "Docker"), command);
        }
    }

    private static void addNpmSteps(List<Step> steps, ProjectStack stack, CiPlatform platform) {
        String buildStage = stage(platform, "build", "Build");
        add(steps, "install", "Install dependencies", buildStage, NPM_INSTALL);
        add(steps, "build", "Build project", buildStage, "npm run build --if-present");
        if (stack.hasNpmTestScript()) {
            add(steps, "test", "Run tests", stage(platform, "build", "Test"), "npm run test --if-present");
        }
    }

    private static void addPipSteps(List<Step> steps, ProjectStack stack, CiPlatform platform) {
        add(steps, "install", "Install dependencies", stage(platform, "verify", "Install"), PIP_INSTALL);
        if (stack.hasTests()) {
            add(steps, "test", "Run tests", stage(platform, "verify", "Test"),
                    "python -m pip install pytest && python -m pytest");
        }
    }

    private static String stage(CiPlatform platform, String gitlab, String jenkins) {
        return switch (platform) {
            case GITLAB_CI -> gitlab;
            case JENKINS -> jenkins;
            case GITHUB_ACTIONS -> "ci";
        };
    }

    private static String githubSetup(Language language, String version) {
        return switch (language) {
            case JAVA -> """
                    uses: actions/setup-java@v6
                    with:
                      distribution: temurin
                      java-version: '%s'""".formatted(version);
            case TYPESCRIPT -> """
                    uses: actions/setup-node@v7
                    with:
                      node-version: '%s'
                      package-manager-cache: false""".formatted(version);
            case PYTHON -> """
                    uses: actions/setup-python@v7
                    with:
                      python-version: '%s'""".formatted(version);
            case JAVASCRIPT -> throw new UnsupportedStackException("Для JavaScript нет шаблона");
        };
    }

    private static void add(List<Step> steps, String id, String label, String stage, String command) {
        List<String> needs = steps.isEmpty() ? List.of() : List.of(steps.getLast().id());
        steps.add(new Step(id, label, stage, id, needs, new Details(command)));
    }
}