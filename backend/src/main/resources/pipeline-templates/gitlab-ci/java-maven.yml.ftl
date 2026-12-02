stages:
<#list stages as stage>
  - [=stage]
</#list>

default:
  image: maven:3.9-eclipse-temurin-[=languageVersion]

variables:
  MAVEN_OPTS: "-Dmaven.repo.local=$CI_PROJECT_DIR/.m2/repository"

cache:
  key: "$CI_COMMIT_REF_SLUG"
  paths:
    - .m2/repository

workflow:
  rules:
    - if: $CI_COMMIT_BRANCH == "[=branch]"
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"

build:
  stage: build
  script:
    - [=steps.build[0]]
  artifacts:
    paths:
      - target/*.jar
<#if steps.test??>

test:
  stage: test
  script:
    - [=steps.test[0]]
  artifacts:
    when: always
    reports:
      junit: target/surefire-reports/TEST-*.xml
</#if>
<#if steps.docker??>

docker:
  stage: docker
  image: docker:27
  services:
    - docker:27-dind
  script:
    - [=steps.docker[0]]
</#if>
