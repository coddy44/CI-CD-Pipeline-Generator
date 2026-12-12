package com.pipelinegen.analyzer;

import com.pipelinegen.exception.RepositoryAccessException;
import com.pipelinegen.exception.RepositoryBusyException;
import com.pipelinegen.exception.RepositoryLimitException;
import com.pipelinegen.exception.RepositoryTimeoutException;
import org.eclipse.jgit.api.Git;
import org.eclipse.jgit.lib.ObjectId;
import org.eclipse.jgit.lib.ObjectIdRef;
import org.eclipse.jgit.lib.Ref;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.when;

class JGitRepositoryClientTest {
    private static final String URL = "https://github.com/owner/repo";
    @TempDir
    Path root;

    @ParameterizedTest
    @ValueSource(strings = {"http://github.com/a/b", "https://example.org/a/b",
            "https://user@github.com/a/b", "https://github.com:443/a/b",
            "https://github.com/a/b?query", "https://github.com/a/..",
            "https://gitlab.com/group/sub/repo", "https://github.com/a/b c"})
    void rejectsInvalidUrl(String url) {
        var client = new JGitRepositoryClient(root.resolve("clones"), 30);
        assertThrows(RepositoryAccessException.class, () -> client.cloneRepository(url, null));
        assertFalse(Files.exists(root.resolve("clones")));
    }

    @Test
    void acceptsGitSuffixAndRejectsInvalidBranchBeforeCloning() {
        var client = new JGitRepositoryClient(root.resolve("clones"), 30);
        String url = "https://github.com/owner/repo.git";
        assertDoesNotThrow(() -> JGitRepositoryClient.validateUrl(url));
        var failure = assertThrows(RepositoryAccessException.class,
                () -> client.cloneRepository(url, "bad..branch"));
        assertEquals("Некорректное имя ветки", failure.getMessage());
        assertFalse(Files.exists(root.resolve("clones")));
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"other"})
    void fetchesOnlyTheSelectedBranch(String branch) throws Exception {
        Path remoteDirectory = root.resolve("remote");
        try (var remote = Git.init().setDirectory(remoteDirectory.toFile()).setInitialBranch("trunk").call();
             var repository = CloneWorker.newRepository()) {
            commit(remote, "common.txt");
            remote.checkout().setCreateBranch(true).setName("other").call();
            var otherTip = commit(remote, "other.txt");
            remote.checkout().setName("trunk").call();
            var defaultTip = commit(remote, "src/main/main.txt");

            String defaultBranch = CloneWorker.discoverBranch(remoteDirectory.toString(), 30, transport -> {});
            assertEquals("trunk", defaultBranch);
            String selected = branch == null ? defaultBranch : branch;
            Path output = Files.createDirectory(root.resolve("files"));
            CloneWorker.fetch(repository, output, remoteDirectory.toString(), selected,
                    1024L, 30, transport -> {});
            boolean useDefault = branch == null;
            assertEquals(useDefault ? defaultTip : otherTip, repository.resolve("refs/heads/" + selected));
            assertNull(repository.exactRef("refs/heads/" + (useDefault ? "other" : "trunk")));
            assertFalse(repository.getObjectDatabase().has(useDefault ? otherTip : defaultTip));
            assertTrue(Files.exists(output.resolve(useDefault ? "src/main/main.txt" : "other.txt")));
        }
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void resolvesDirectHeadOnlyWhenOneBranchMatches(boolean ambiguous) {
        var headTip = ObjectId.fromString("1".repeat(40));
        var otherTip = ambiguous ? headTip : ObjectId.fromString("2".repeat(40));
        Map<String, Ref> refs = Map.of(
                "HEAD", new ObjectIdRef.Unpeeled(Ref.Storage.NETWORK, "HEAD", headTip),
                "refs/heads/trunk", new ObjectIdRef.Unpeeled(Ref.Storage.NETWORK, "refs/heads/trunk", headTip),
                "refs/heads/other", new ObjectIdRef.Unpeeled(Ref.Storage.NETWORK, "refs/heads/other", otherTip));
        if (ambiguous) {
            assertThrows(RepositoryAccessException.class, () -> CloneWorker.selectDefaultBranch(refs));
        } else {
            assertEquals("trunk", CloneWorker.selectDefaultBranch(refs));
        }
    }

    @Test
    void rejectsExpandedCheckoutBeforeCreatingTheFileThatExceedsTheBudget() throws Exception {
        Path remoteDirectory = root.resolve("remote");
        Path output = Files.createDirectory(root.resolve("files"));
        try (var remote = Git.init().setDirectory(remoteDirectory.toFile()).setInitialBranch("trunk").call();
             var repository = CloneWorker.newRepository()) {
            writeAndCommit(remote, "a.txt", "a".repeat(2048));
            writeAndCommit(remote, "b.txt", "b".repeat(2049));
            assertThrows(RepositoryLimitException.class, () -> CloneWorker.fetch(repository, output,
                    remoteDirectory.toString(), "trunk", 4096L, 30, transport -> {}));
            assertEquals(2048L, Files.size(output.resolve("a.txt")));
            assertFalse(Files.exists(output.resolve("b.txt")));
        }
    }

    private static ObjectId commit(Git remote, String filename) throws Exception {
        return writeAndCommit(remote, filename, filename);
    }

    private static ObjectId writeAndCommit(Git remote, String filename, String content) throws Exception {
        Path file = remote.getRepository().getWorkTree().toPath().resolve(filename);
        Files.createDirectories(file.getParent());
        Files.writeString(file, content);
        remote.add().addFilepattern(filename).call();
        return remote.commit().setMessage(filename)
                .setAuthor("Test", "test@example.com").setCommitter("Test", "test@example.com").call().getId();
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void cleansWorkspaceAndLockAfterCloneLimit(boolean timeout) throws Exception {
        var client = new JGitRepositoryClient(root, 30, 60, 4096L, 1);
        RuntimeException failure = timeout ? new RepositoryTimeoutException("timeout")
                : new RepositoryLimitException("size");

        try (var worker = mockStatic(CloneProcess.class)) {
            worker.when(() -> CloneProcess.run(any(RepositoryWorkspace.class), eq(URL), isNull(), eq(4096L), eq(30), anyLong(), isNull()))
                    .thenAnswer(call -> {
                        RepositoryWorkspace workspace = call.getArgument(0);
                        Files.writeString(workspace.directory().resolve("partial.txt"), "partial clone");
                        throw failure;
                    });
            assertSame(failure, assertThrows(failure.getClass(), () -> client.cloneRepository(URL, null)));
            assertSame(failure, assertThrows(failure.getClass(), () -> client.cloneRepository(URL, null)));
        }
        try (var entries = Files.list(root)) {
            assertEquals(0L, entries.count());
        }
    }

    @Test
    void rejectsAnotherCloneUntilTheFirstCopyIsClosed() throws Exception {
        var client = new JGitRepositoryClient(root, 30, 60, 4096L, 1);
        try (var worker = mockStatic(CloneProcess.class)) {
            worker.when(() -> CloneProcess.run(any(RepositoryWorkspace.class), eq(URL), isNull(), eq(4096L), eq(30), anyLong(), isNull()))
                    .thenAnswer(call -> {
                        RepositoryWorkspace workspace = call.getArgument(0);
                        Files.createDirectory(workspace.directory().resolve(CloneWorker.FILES));
                        return "main";
                    });
            try (var clone = client.cloneRepository(URL, null)) {
                assertThrows(RepositoryBusyException.class, () -> client.cloneRepository(URL, null));
                try (var entries = Files.list(root)) {
                    assertEquals(2L, entries.count());
                }
            }
            try (var clone = client.cloneRepository(URL, null)) {
                assertEquals("main", clone.defaultBranch());
            }
        }
    }

    @Test
    void defersWorkspaceDeletionAndSlotReleaseWhileWorkerIsAlive() throws Exception {
        var exit = new CountDownLatch(1);
        var waitingAfterInterrupt = new CountDownLatch(1);
        var released = new CountDownLatch(1);
        Process worker = mock(Process.class);
        when(worker.isAlive()).thenAnswer(call -> exit.getCount() > 0);
        when(worker.waitFor(1, TimeUnit.SECONDS)).thenThrow(new InterruptedException()).thenAnswer(call -> {
            waitingAfterInterrupt.countDown();
            return exit.await(1, TimeUnit.SECONDS);
        });

        try (var workspace = RepositoryWorkspace.create(root, released::countDown)) {
            Path file = Files.createFile(workspace.directory().resolve("in-progress.txt"));
            Path lock = workspace.directory().resolveSibling(workspace.directory().getFileName() + ".lock");
            workspace.attachWorker(worker);
            try {
                workspace.close();
                assertTrue(waitingAfterInterrupt.await(5, TimeUnit.SECONDS));
                assertTrue(Files.exists(file));
                assertTrue(Files.exists(lock));
                assertEquals(1L, released.getCount());
            } finally {
                exit.countDown();
            }
            assertTrue(released.await(5, TimeUnit.SECONDS));
            assertFalse(Files.exists(file));
            assertFalse(Files.exists(lock));
        }
    }

    @Test
    void startupCleanupRemovesAbandonedCloneAndKeepsActiveAndUnmarkedDirectories() throws Exception {
        Path abandoned = Files.createDirectory(root.resolve("repository-abandoned"));
        Path abandonedLock = Files.createFile(root.resolve("repository-abandoned.lock"));
        Path unmarked = Files.createDirectory(root.resolve("repository-unmarked"));

        try (var active = RepositoryWorkspace.create(root)) {
            new JGitRepositoryClient(root, 30).cleanAbandonedClones();
            assertTrue(Files.isDirectory(active.directory()));
            assertTrue(Files.isDirectory(unmarked));
            assertFalse(Files.exists(abandoned));
            assertFalse(Files.exists(abandonedLock));
        }
    }
}
