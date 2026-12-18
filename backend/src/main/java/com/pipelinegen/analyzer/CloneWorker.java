package com.pipelinegen.analyzer;

import com.pipelinegen.exception.RepositoryAccessException;
import com.pipelinegen.exception.RepositoryLimitException;
import org.eclipse.jgit.api.Git;
import org.eclipse.jgit.api.TransportConfigCallback;
import org.eclipse.jgit.api.errors.GitAPIException;
import org.eclipse.jgit.errors.CorruptObjectException;
import org.eclipse.jgit.internal.storage.dfs.DfsRepositoryDescription;
import org.eclipse.jgit.internal.storage.dfs.InMemoryRepository;
import org.eclipse.jgit.lib.Constants;
import org.eclipse.jgit.lib.FileMode;
import org.eclipse.jgit.lib.ObjectChecker;
import org.eclipse.jgit.lib.Ref;
import org.eclipse.jgit.lib.Repository;
import org.eclipse.jgit.transport.RefSpec;
import org.eclipse.jgit.transport.TagOpt;
import org.eclipse.jgit.transport.TransportHttp;
import org.eclipse.jgit.transport.UsernamePasswordCredentialsProvider;
import org.eclipse.jgit.treewalk.TreeWalk;
import org.eclipse.jgit.util.FS;

import java.io.DataInputStream;
import java.io.IOException;
import java.net.URI;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Base64;
import java.util.Map;

public final class CloneWorker {
    public static final String MODE = "--internal-clone-worker";
    static final String RESULT = "default-branch";
    static final String FILES = "files";
    static final int INACCESSIBLE = 10;
    static final int SIZE = 11;
    static final int STORAGE = 12;
    static final int TIMEOUT = 13;
    private static final int MAX_ENTRIES = 20_000;
    static final int MAX_BRANCH_LENGTH = 1024;

    private CloneWorker() {
    }

    public static void run(String[] args) {
        Path workspace = Path.of(args[1]);
        String remote = args[2];
        String branch = args[3];
        long maximum = Long.parseLong(args[4]);
        int timeout = Integer.parseInt(args[5]);
        FS.DETECTED.setUserHome(workspace.toFile());
        var channel = new DataInputStream(System.in);
        String token;
        try {
            token = channel.readUTF();
        } catch (IOException e) {
            System.exit(STORAGE);
            return;
        }
        Thread.ofVirtual().start(() -> {
            try {
                if (channel.read() == -1) Runtime.getRuntime().halt(STORAGE);
            } catch (IOException e) {
                Runtime.getRuntime().halt(STORAGE);
            }
        });
        var budget = new CloneHttpBudget(maximum, url -> JGitRepositoryClient.allowsHttpConnection(url)
                && (token.isEmpty() || "github.com".equalsIgnoreCase(url.getHost())));
        var transport = transport(budget, token);
        try {
            JGitRepositoryClient.validateUrl(remote);
            if (!token.isEmpty() && !"github.com".equalsIgnoreCase(URI.create(remote).getHost())) {
                throw new RepositoryAccessException("Токен GitHub App разрешён только для GitHub", null);
            }
            try (var repository = newRepository()) {
                String defaultBranch = discoverBranch(remote, timeout, transport);
                Path directory = Files.createDirectory(workspace.resolve(FILES));
                fetch(repository, directory, remote, branch.isEmpty() ? defaultBranch : branch,
                        maximum, timeout, transport);
                Files.writeString(workspace.resolve(RESULT), defaultBranch, StandardOpenOption.CREATE_NEW);
            }
        } catch (RepositoryLimitException | OutOfMemoryError e) {
            System.exit(SIZE);
        } catch (GitAPIException | RepositoryAccessException e) {
            System.exit(budget.exceeded() ? SIZE : hasSocketTimeout(e) ? TIMEOUT : INACCESSIBLE);
        } catch (IOException e) {
            System.exit(STORAGE);
        }
    }

    static TransportConfigCallback transport(CloneHttpBudget budget, String token) {
        return connection -> {
            budget.configure(connection);
            if (!token.isEmpty()) {
                connection.setCredentialsProvider(new UsernamePasswordCredentialsProvider("x-access-token", token));
                String credentials = Base64.getEncoder().encodeToString(
                        ("x-access-token:" + token).getBytes(StandardCharsets.UTF_8));
                ((TransportHttp) connection).setAdditionalHeaders(Map.of("Authorization", "Basic " + credentials));
            }
        };
    }

    static InMemoryRepository newRepository() throws IOException {
        return new InMemoryRepository.Builder()
                .setRepositoryDescription(new DfsRepositoryDescription())
                .setFS(FS.DETECTED)
                .build();
    }

    static String discoverBranch(String remote, int timeout, TransportConfigCallback transport)
            throws GitAPIException {
        var refs = Git.lsRemoteRepository()
                .setRemote(remote)
                .setTimeout(timeout)
                .setCredentialsProvider(new UsernamePasswordCredentialsProvider("", ""))
                .setTransportConfigCallback(transport)
                .callAsMap();
        return selectDefaultBranch(refs);
    }

    static String selectDefaultBranch(Map<String, Ref> refs) {
        var head = refs.get(Constants.HEAD);
        if (head != null && head.isSymbolic() && head.getTarget().getName().startsWith(Constants.R_HEADS)) {
            return branchName(head.getTarget());
        }
        if (head != null && !head.isSymbolic() && head.getObjectId() != null) {
            var matches = refs.values().stream()
                    .filter(ref -> ref.getName().startsWith(Constants.R_HEADS))
                    .filter(ref -> head.getObjectId().equals(ref.getObjectId()))
                    .limit(2).toList();
            if (matches.size() == 1) return branchName(matches.getFirst());
        }
        throw new RepositoryAccessException("Репозиторий не сообщил ветку по умолчанию", null);
    }

    private static String branchName(Ref ref) {
        if (ref.getName().length() > MAX_BRANCH_LENGTH + Constants.R_HEADS.length()
                || !Repository.isValidRefName(ref.getName())) {
            throw new RepositoryAccessException("Некорректное имя ветки по умолчанию", null);
        }
        return ref.getName().substring(Constants.R_HEADS.length());
    }

    static void fetch(Repository repository, Path directory, String remote, String branch, long maximum,
                      int timeout, TransportConfigCallback transport) throws GitAPIException, IOException {
        String ref = Constants.R_HEADS + branch;
        Git.wrap(repository).fetch()
                .setRemote(remote)
                .setRefSpecs(new RefSpec(ref + ":" + ref))
                .setTagOpt(TagOpt.NO_TAGS)
                .setThin(false)
                .setDepth(1)
                .setTimeout(timeout)
                .setCredentialsProvider(new UsernamePasswordCredentialsProvider("", ""))
                .setTransportConfigCallback(transport)
                .call();
        var tree = repository.resolve(ref + "^{tree}");
        if (tree == null) throw new RepositoryAccessException("Репозиторий не содержит коммитов", null);
        try (var walk = new TreeWalk(repository)) {
            walk.addTree(tree);
            var checker = new ObjectChecker().setSafeForWindows(true).setSafeForMacOS(true);
            int entries = 0;
            long remaining = maximum;
            while (walk.next()) {
                if (++entries > MAX_ENTRIES) {
                    throw new RepositoryLimitException("Превышен лимит числа файлов и каталогов клона");
                }
                if (walk.isSubtree()) {
                    Files.createDirectory(snapshotPath(directory, walk, checker));
                    walk.enterSubtree();
                    continue;
                }
                var mode = walk.getFileMode(0);
                if (mode != FileMode.REGULAR_FILE && mode != FileMode.EXECUTABLE_FILE) continue;
                var object = repository.open(walk.getObjectId(0), Constants.OBJ_BLOB);
                if (object.getSize() > remaining) {
                    throw new RepositoryLimitException("Превышен лимит размера рабочей копии Git");
                }
                remaining -= object.getSize();
                Path path = snapshotPath(directory, walk, checker);
                try (var stream = Files.newOutputStream(path, StandardOpenOption.CREATE_NEW)) {
                    object.copyTo(stream);
                }
            }
        }
    }

    private static Path snapshotPath(Path directory, TreeWalk walk, ObjectChecker checker) {
        String name = walk.getPathString();
        if (name.indexOf('\\') >= 0 || name.indexOf(':') >= 0) {
            throw new RepositoryAccessException("Некорректный путь к файлу репозитория", null);
        }
        try {
            checker.checkPath(walk.getRawPath(), 0, walk.getPathLength());
            Path destination = directory.resolve(name).normalize();
            if (!destination.equals(directory) && destination.startsWith(directory)) {
                return destination;
            }
        } catch (InvalidPathException | CorruptObjectException e) {
            throw new RepositoryAccessException("Некорректный путь к файлу репозитория", e);
        }
        throw new RepositoryAccessException("Некорректный путь к файлу репозитория", null);
    }

    private static boolean hasSocketTimeout(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof SocketTimeoutException) return true;
        }
        return false;
    }
}
