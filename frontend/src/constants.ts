export interface PlatformMeta {
  label: string;
  docsUrl: string;
}

export const PLATFORM_META: Record<string, PlatformMeta> = {
  GITLAB_CI: {
    label: "GitLab CI",
    docsUrl: "https://docs.gitlab.com/ee/ci/yaml/",
  },
  JENKINS: {
    label: "Jenkins",
    docsUrl: "https://www.jenkins.io/doc/book/pipeline/syntax/",
  },
  GITHUB_ACTIONS: {
    label: "GitHub Actions",
    docsUrl:
      "https://docs.github.com/en/actions/using-workflows/workflow-syntax-for-github-actions",
  },
};

export function getPlatformLabel(platform: string) {
  return PLATFORM_META[platform]?.label ?? platform;
}

export function getPlatformDocsUrl(platform: string) {
  return PLATFORM_META[platform]?.docsUrl ?? "https://docs.github.com/en/actions";
}

export interface StepGuide {
  summary: string;
  docsUrl?: string;
}

const STEP_GUIDE: Record<string, StepGuide> = {
  checkout: {
    summary:
      "Получает исходный код репозитория в рабочую директорию CI-агента. Без этого шага остальные команды не увидят файлы проекта.",
    docsUrl: "https://github.com/actions/checkout",
  },
  setup: {
    summary:
      "Устанавливает нужную версию рантайма (JDK, Node.js или Python), чтобы сборка шла в предсказуемом окружении.",
  },
  install: {
    summary:
      "Устанавливает зависимости проекта. При наличии lock-файла используется воспроизводимая установка, иначе — обычная.",
  },
  build: {
    summary:
      "Собирает проект: компилирует код и пакует артефакты. Тесты здесь обычно пропускаются, чтобы быстрее получить артефакт.",
  },
  test: {
    summary:
      "Запускает тесты проекта. Падение этого шага останавливает пайплайн и не даёт задеплоить непроверенный код.",
  },
  docker: {
    summary:
      "Собирает Docker-образ из Dockerfile в корне репозитория и тегирует его идентификатором коммита или номером сборки.",
    docsUrl: "https://docs.docker.com/reference/cli/docker/image/build/",
  },
  deploy: {
    summary: "Выкатывает собранный артефакт в целевое окружение.",
  },
};

export function getStepGuide(stepId: string, actionType: string): StepGuide {
  return (
    STEP_GUIDE[actionType] ??
    STEP_GUIDE[stepId] ?? {
      summary:
        "Шаг пайплайна. Точное поведение определяется командой ниже и настройками выбранной CI-системы.",
    }
  );
}