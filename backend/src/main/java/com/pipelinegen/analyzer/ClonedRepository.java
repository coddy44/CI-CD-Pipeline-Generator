package com.pipelinegen.analyzer;

import java.io.IOException;
import java.nio.file.AccessDeniedException;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.attribute.BasicFileAttributes;
import java.nio.file.attribute.DosFileAttributeView;

/** Временная рабочая копия. Закрытие удаляет её файлы, не переходя по символьным ссылкам. */
public final class ClonedRepository implements AutoCloseable {

    private final RepositoryWorkspace workspace;
    private final Path directory;
    private final String branch;
    private final String defaultBranch;

    ClonedRepository(RepositoryWorkspace workspace, Path directory, String branch, String defaultBranch) {
        this.workspace = workspace;
        this.directory = directory;
        this.branch = branch;
        this.defaultBranch = defaultBranch;
    }

    public Path directory() {
        return directory;
    }

    /** Фактически полученная ветка; не обязательно ветка репозитория по умолчанию. */
    public String branch() {
        return branch;
    }

    public String defaultBranch() {
        return defaultBranch;
    }

    @Override
    public void close() throws IOException {
        workspace.close();
    }

    static void deleteDirectory(Path directory) throws IOException {
        if (Files.notExists(directory)) {
            return;
        }
        Files.walkFileTree(directory, new SimpleFileVisitor<>() {
            @Override
            public FileVisitResult visitFile(Path file, BasicFileAttributes attributes) throws IOException {
                delete(file);
                return FileVisitResult.CONTINUE;
            }

            @Override
            public FileVisitResult postVisitDirectory(Path dir, IOException failure) throws IOException {
                if (failure != null) {
                    throw failure;
                }
                delete(dir);
                return FileVisitResult.CONTINUE;
            }
        });
    }

    private static void delete(Path path) throws IOException {
        try {
            Files.delete(path);
        } catch (AccessDeniedException e) {
            // Git pack-файлы на Windows могут иметь атрибут read-only.
            DosFileAttributeView attributes = Files.getFileAttributeView(
                    path, DosFileAttributeView.class, LinkOption.NOFOLLOW_LINKS);
            if (attributes == null || !attributes.readAttributes().isReadOnly()) {
                throw e;
            }
            attributes.setReadOnly(false);
            Files.delete(path);
        }
    }
}
