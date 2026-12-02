package com.pipelinegen.generator;

import com.pipelinegen.exception.UnsupportedStackException;
import com.pipelinegen.model.CiPlatform;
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

    static PipelineStructure create(ProjectStack stack, CiPlatform platform) {
        List<Step> steps = new ArrayList<>();
        boolean jenkins = platform == CiPlatform.JENKINS;
        if (jenkins) {
            add(steps, "checkout", "Checkout", "Checkout", "checkout scm");
        }

        switch (stack.language()) {
            case JAVA -> addMavenSteps(steps, stack, jenkins);
            case TYPESCRIPT -> addNpmSteps(steps, stack, jenkins);
            case PYTHON -> addPipSteps(steps, stack, jenkins);
            case JAVASCRIPT -> throw new UnsupportedStackException("Для JavaScript нет шаблона");
        }

        List<String> stages = steps.stream().map(Step::stage).distinct().toList();
        return new PipelineStructure(stages, steps);
    }

    private static void addMavenSteps(List<Step> steps, ProjectStack stack, boolean jenkins) {
        add(steps, "build", "Build project", jenkins ? "Build" : "build", "mvn -B package -DskipTests");
        if (stack.hasTests()) {
            add(steps, "test", "Run tests", jenkins ? "Test" : "test", "mvn -B test");
        }
        if (stack.hasDockerfile()) {
            String command = jenkins ? "docker build -t app:${env.BUILD_NUMBER} ."
                    : "docker build -t \"$CI_PROJECT_NAME:$CI_COMMIT_SHORT_SHA\" .";
            add(steps, "docker", "Build Docker image", jenkins ? "Docker" : "docker", command);
        }
    }

    private static void addNpmSteps(List<Step> steps, ProjectStack stack, boolean jenkins) {
        String buildStage = jenkins ? "Build" : "build";
        add(steps, "install", "Install dependencies", buildStage, NPM_INSTALL);
        add(steps, "build", "Build project", buildStage, "npm run build --if-present");
        if (stack.hasNpmTestScript()) {
            add(steps, "test", "Run tests", jenkins ? "Test" : buildStage, "npm run test --if-present");
        }
    }

    private static void addPipSteps(List<Step> steps, ProjectStack stack, boolean jenkins) {
        add(steps, "install", "Install dependencies", jenkins ? "Install" : "verify", PIP_INSTALL);
        if (stack.hasTests()) {
            add(steps, "test", "Run tests", jenkins ? "Test" : "verify",
                    "python -m pip install pytest && python -m pytest");
        }
    }

    private static void add(List<Step> steps, String id, String label, String stage, String command) {
        List<String> needs = steps.isEmpty() ? List.of() : List.of(steps.getLast().id());
        steps.add(new Step(id, label, stage, id, needs, new Details(command)));
    }
}