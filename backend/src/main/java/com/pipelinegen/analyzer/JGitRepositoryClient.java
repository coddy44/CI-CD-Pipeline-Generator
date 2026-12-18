package com.pipelinegen.analyzer;

import com.pipelinegen.exception.RepositoryAccessException;
import com.pipelinegen.exception.RepositoryBusyException;
import jakarta.annotation.PostConstruct;
import org.eclipse.jgit.lib.Constants;
import org.eclipse.jgit.lib.Repository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.URL;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

@Component
public class JGitRepositoryClient {
    private static final Set<String> ALLOWED_HOSTS = Set.of("github.com", "gitlab.com");

    private final Path temporaryDirectory;
    private final int timeoutSeconds;
    private final int totalTimeoutSeconds;
    private final long maxCloneBytes;
    private final Semaphore cloneSlots;

    @Autowired
    public JGitRepositoryClient(
            @Value("${app.repository.temp-directory:${java.io.tmpdir}/pipeline-generator}") Path temporaryDirectory,
            @Value("${app.repository.timeout-seconds:30}") int timeoutSeconds,
            @Value("${app.repository.total-timeout-seconds:60}") int totalTimeoutSeconds,
            @Value("${app.repository.max-clone-bytes:104857600}") long maxCloneBytes,
            @Value("${app.repository.max-concurrent-clones:2}") int maxConcurrentClones) {
        if (timeoutSeconds <= 0 || totalTimeoutSeconds <= 0 || maxCloneBytes <= 0) {
            throw new IllegalArgumentException("Таймауты и лимит размера должны быть положительными");
        }
        if (maxConcurrentClones <= 0) {
            throw new IllegalArgumentException("Лимит одновременных клонов должен быть положительным");
        }
        this.temporaryDirectory = temporaryDirectory.toAbsolutePath().normalize();
        this.timeoutSeconds = timeoutSeconds;
        this.totalTimeoutSeconds = totalTimeoutSeconds;
        this.maxCloneBytes = maxCloneBytes;
        this.cloneSlots = new Semaphore(maxConcurrentClones);
    }

    JGitRepositoryClient(Path temporaryDirectory, int timeoutSeconds) {
        this(temporaryDirectory, timeoutSeconds, 60, 104857600, 2);
    }

    @PostConstruct
    void cleanAbandonedClones() {
        RepositoryWorkspace.cleanAbandoned(temporaryDirectory);
    }

    public ClonedRepository cloneRepository(String repoUrl, String branch) throws IOException {
        return cloneRepository(repoUrl, branch, null);
    }

    ClonedRepository cloneRepository(String repoUrl, String branch, String token) throws IOException {
        validateUrl(repoUrl);
        if (token != null && !"github.com".equalsIgnoreCase(URI.create(repoUrl).getHost())) {
            throw new RepositoryAccessException("Токен GitHub App разрешён только для GitHub", null);
        }
        String requestedBranch = validateBranch(branch);
        if (!cloneSlots.tryAcquire()) {
            throw new RepositoryBusyException();
        }
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(totalTimeoutSeconds);
        RepositoryWorkspace workspace;
        try {
            workspace = RepositoryWorkspace.create(temporaryDirectory, cloneSlots::release);
        } catch (IOException | RuntimeException | Error e) {
            cloneSlots.release();
            throw e;
        }
        try {
            String defaultBranch = CloneProcess.run(workspace, repoUrl, requestedBranch,
                    maxCloneBytes, timeoutSeconds, deadline, token);
            Path directory = workspace.directory().resolve(CloneWorker.FILES);
            return new ClonedRepository(workspace, directory,
                    requestedBranch == null ? defaultBranch : requestedBranch, defaultBranch);
        } catch (IOException | RuntimeException | Error e) {
            try {
                workspace.close();
            } catch (IOException cleanupFailure) {
                e.addSuppressed(cleanupFailure);
            }
            throw e;
        }
    }

    static void validateUrl(String repoUrl) {
        URI uri;
        try {
            uri = URI.create(repoUrl == null ? "" : repoUrl);
        } catch (IllegalArgumentException e) {
            throw new RepositoryAccessException("Некорректный адрес репозитория", e);
        }

        if (!allowedConnection(uri.getScheme(), uri.getHost(), uri.getPort(), uri.getRawUserInfo())
                || uri.getRawQuery() != null
                || uri.getRawFragment() != null
                || !uri.getRawPath().matches("/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/?")
                || uri.getRawPath().matches(".*/\\.{1,2}(/.*)?")) {
            throw new RepositoryAccessException(
                    "Ожидается HTTPS-ссылка вида https://github.com/owner/repo или https://gitlab.com/owner/repo", null);
        }
    }

    static boolean allowsHttpConnection(URL url) {
        return allowedConnection(url.getProtocol(), url.getHost(), url.getPort(), url.getUserInfo());
    }

    private static boolean allowedConnection(String scheme, String host, int port, String userInfo) {
        return "https".equalsIgnoreCase(scheme) && host != null
                && ALLOWED_HOSTS.contains(host.toLowerCase(Locale.ROOT)) && port == -1 && userInfo == null;
    }

    private static String validateBranch(String branch) {
        if (branch == null || branch.isBlank()) {
            return null;
        }
        if (branch.length() > CloneWorker.MAX_BRANCH_LENGTH || !Repository.isValidRefName(Constants.R_HEADS + branch)) {
            throw new RepositoryAccessException("Некорректное имя ветки", null);
        }
        return branch;
    }
}
