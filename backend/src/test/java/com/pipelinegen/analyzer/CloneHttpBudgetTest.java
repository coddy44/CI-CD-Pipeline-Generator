package com.pipelinegen.analyzer;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.eclipse.jgit.api.Git;
import org.eclipse.jgit.api.errors.GitAPIException;
import com.pipelinegen.exception.RepositoryLimitException;
import org.eclipse.jgit.lib.Repository;
import org.eclipse.jgit.transport.PacketLineOut;
import org.eclipse.jgit.transport.RefAdvertiser.PacketLineOutRefAdvertiser;
import org.eclipse.jgit.transport.UploadPack;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Random;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.zip.GZIPInputStream;

import static org.junit.jupiter.api.Assertions.*;

class CloneHttpBudgetTest {
    @TempDir Path root;

    @Test
    void limitsActualSmartHttpFetchWhileAllowingSmallClones() throws Exception {
        Path remote = root.resolve("remote");
        byte[] content = new byte[32_768];
        new Random(42).nextBytes(content);
        try (Git git = Git.init().setDirectory(remote.toFile()).setInitialBranch("trunk").call()) {
            Files.write(remote.resolve("content.bin"), content);
            git.add().addFilepattern("content.bin").call();
            git.commit().setMessage("fixture").setAuthor("Test", "test@example.com")
                    .setCommitter("Test", "test@example.com").call();

            var fetchRequests = new AtomicInteger();
            var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/repo/info/refs", exchange -> advertise(git.getRepository(), exchange));
            server.createContext("/repo/git-upload-pack", exchange -> {
                fetchRequests.incrementAndGet();
                upload(git.getRepository(), exchange);
            });
            server.start();
            try {
                String url = "http://127.0.0.1:" + server.getAddress().getPort() + "/repo";
                var smallBudget = new CloneHttpBudget(4096, address -> address.getHost().equals("127.0.0.1"));
                Path rejected = Files.createDirectory(root.resolve("rejected"));
                try (var repository = CloneWorker.newRepository()) {
                    assertEquals("trunk", CloneWorker.discoverBranch(url, 5, smallBudget::configure));
                    var failure = assertThrows(Exception.class, () -> CloneWorker.fetch(repository,
                            rejected, url, "trunk", 100_000, 5, smallBudget::configure));
                    assertTrue(failure instanceof GitAPIException || failure instanceof RepositoryLimitException, failure.toString());
                    assertTrue(smallBudget.exceeded(), () -> failure + " / " + failure.getCause());
                }
                assertTrue(fetchRequests.get() > 0);
                assertFalse(Files.exists(rejected.resolve("content.bin")));

                var sufficientBudget = new CloneHttpBudget(100_000, address -> address.getHost().equals("127.0.0.1"));
                Path accepted = Files.createDirectory(root.resolve("accepted"));
                try (var repository = CloneWorker.newRepository()) {
                    assertEquals("trunk", CloneWorker.discoverBranch(url, 5, sufficientBudget::configure));
                    CloneWorker.fetch(repository, accepted, url, "trunk", 100_000, 5, sufficientBudget::configure);
                }
                assertArrayEquals(content, Files.readAllBytes(accepted.resolve("content.bin")));
            } finally {
                server.stop(0);
            }
        }
    }

    private static void advertise(Repository repository, HttpExchange exchange) throws IOException {
        try (exchange; var pack = uploadPack(repository, exchange)) {
            exchange.getResponseHeaders().set("Content-Type", "application/x-git-upload-pack-advertisement");
            exchange.sendResponseHeaders(200, 0);
            var output = new PacketLineOut(exchange.getResponseBody());
            try {
                pack.sendAdvertisedRefs(new PacketLineOutRefAdvertiser(output), "git-upload-pack");
            } finally {
                pack.getRevWalk().close();
            }
        }
    }

    private static void upload(Repository repository, HttpExchange exchange) throws IOException {
        try (exchange; var pack = uploadPack(repository, exchange)) {
            exchange.getResponseHeaders().set("Content-Type", "application/x-git-upload-pack-result");
            exchange.sendResponseHeaders(200, 0);
            var input = exchange.getRequestBody();
            if ("gzip".equalsIgnoreCase(exchange.getRequestHeaders().getFirst("Content-Encoding"))) {
                input = new GZIPInputStream(input);
            }
            pack.uploadWithExceptionPropagation(input, exchange.getResponseBody(), null);
        }
    }

    private static UploadPack uploadPack(Repository repository, HttpExchange exchange) {
        var pack = new UploadPack(repository);
        pack.setBiDirectionalPipe(false);
        var protocol = exchange.getRequestHeaders().getFirst("Git-Protocol");
        if (protocol != null) pack.setExtraParameters(List.of(protocol.split(":")));
        return pack;
    }
}
