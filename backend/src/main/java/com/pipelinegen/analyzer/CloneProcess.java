package com.pipelinegen.analyzer;

import com.pipelinegen.PipelineGeneratorApplication;
import com.pipelinegen.exception.RepositoryAccessException;
import com.pipelinegen.exception.RepositoryLimitException;
import com.pipelinegen.exception.RepositoryTimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.DataOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

final class CloneProcess {
    private static final Logger log = LoggerFactory.getLogger(CloneProcess.class);
    private static final long TERMINATION_WAIT_NANOS = TimeUnit.SECONDS.toNanos(1);

    private CloneProcess() {
    }

    static String run(RepositoryWorkspace workspace, String remote, String branch, long maximumBytes, int networkSeconds,
                      long deadlineNanos, String token) throws IOException {
        if (deadlineNanos - System.nanoTime() <= 0) throw timeout();
        Path directory = workspace.directory();
        var processBuilder = new ProcessBuilder(javaCommand(directory, remote, branch, maximumBytes, networkSeconds));
        processBuilder.redirectOutput(ProcessBuilder.Redirect.DISCARD);
        processBuilder.redirectError(ProcessBuilder.Redirect.DISCARD);
        processBuilder.environment().put("GIT_CONFIG_NOSYSTEM", "1");
        processBuilder.environment().put("XDG_CONFIG_HOME", directory.resolve("config").toString());
        processBuilder.environment().put("XDG_CACHE_HOME", directory.resolve("cache").toString());
        processBuilder.environment().keySet().removeIf(key -> key.toUpperCase(Locale.ROOT).startsWith("APP_GITHUB_"));

        Process process = processBuilder.start();
        workspace.attachWorker(process);
        try (var input = new DataOutputStream(process.getOutputStream())) {
            try {
                input.writeUTF(token == null ? "" : token);
                input.flush();
            } catch (IOException e) {
                destroyProcessTree(process);
                waitForTermination(process);
                throw e;
            }
            switch (await(process, deadlineNanos)) {
                case 0 -> {
                    Path status = directory.resolve(CloneWorker.RESULT);
                    if (Files.size(status) > CloneWorker.MAX_BRANCH_LENGTH * 4L) {
                        throw new IOException("Некорректный результат загрузчика репозитория");
                    }
                    return Files.readString(status);
                }
                case CloneWorker.SIZE -> throw new RepositoryLimitException("Превышен лимит размера клона репозитория");
                case CloneWorker.TIMEOUT -> throw timeout();
                case CloneWorker.INACCESSIBLE -> throw new RepositoryAccessException(
                        "Не удалось получить публичный репозиторий или указанную ветку", null);
                case CloneWorker.STORAGE -> throw new IOException("Не удалось записать временную копию репозитория");
                default -> throw new IOException("Процесс загрузки репозитория аварийно завершился: " + process.exitValue());
            }
        }
    }

    static int await(Process process, long deadlineNanos) throws IOException {
        try {
            long remaining = deadlineNanos - System.nanoTime();
            if (remaining <= 0 || !process.waitFor(remaining, TimeUnit.NANOSECONDS)
                    || deadlineNanos - System.nanoTime() <= 0) throw timeout();
            return process.exitValue();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Ожидание загрузки репозитория прервано", e);
        } finally {
            if (process.isAlive()) {
                destroyProcessTree(process);
                waitForTermination(process);
            }
        }
    }

    private static void destroyProcessTree(Process process) {
        try (var descendants = process.descendants()) {
            descendants.forEach(ProcessHandle::destroyForcibly);
        } catch (RuntimeException e) {
            log.warn("Не удалось остановить дочерние процессы загрузчика репозитория", e);
        } finally {
            try {
                process.destroyForcibly();
            } catch (RuntimeException e) {
                log.warn("Не удалось принудительно остановить загрузчик репозитория", e);
            }
        }
    }

    private static void waitForTermination(Process process) {
        long deadline = System.nanoTime() + TERMINATION_WAIT_NANOS;
        boolean interrupted = Thread.interrupted();
        try {
            while (process.isAlive()) {
                long remaining = deadline - System.nanoTime();
                if (remaining <= 0) return;
                try {
                    if (!process.waitFor(remaining, TimeUnit.NANOSECONDS)) return;
                } catch (InterruptedException e) {
                    interrupted = true;
                }
            }
        } finally {
            if (interrupted) Thread.currentThread().interrupt();
        }
    }

    private static List<String> javaCommand(Path workspace, String remote, String branch, long maximumBytes,
                                            int networkSeconds) {
        String java = Path.of(System.getProperty("java.home"), "bin",
                File.separatorChar == '\\' ? "java.exe" : "java").toString();
        String classPath = System.getProperty("surefire.test.class.path", System.getProperty("java.class.path"));
        boolean packaged = PipelineGeneratorApplication.class.getClassLoader().getClass().getName()
                .equals("org.springframework.boot.loader.launch.LaunchedClassLoader");
        String mainClass = packaged ? "org.springframework.boot.loader.launch.JarLauncher"
                : PipelineGeneratorApplication.class.getName();
        return List.of(java, "-Xmx384m", "-Djava.io.tmpdir=" + workspace, "-cp", classPath,
                mainClass, CloneWorker.MODE, workspace.toString(), remote, branch == null ? "" : branch,
                Long.toString(maximumBytes), Integer.toString(networkSeconds));
    }

    private static RepositoryTimeoutException timeout() {
        return new RepositoryTimeoutException("Не удалось загрузить репозиторий за отведённое время");
    }
}
