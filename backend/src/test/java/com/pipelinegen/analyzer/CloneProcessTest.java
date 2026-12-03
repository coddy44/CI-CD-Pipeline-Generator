package com.pipelinegen.analyzer;

import com.pipelinegen.exception.RepositoryTimeoutException;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.io.IOException;
import java.nio.file.Path;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.longThat;
import static org.mockito.Mockito.*;

class CloneProcessTest {
    @Test
    void deadlineKillsAndAwaitsWorker() throws IOException {
        Process worker = startWorker();
        assertThrows(RepositoryTimeoutException.class,
                () -> CloneProcess.await(worker, System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(100)));
        assertFalse(worker.isAlive());
    }

    @Test
    void interruptionKillsAndAwaitsWorker() throws IOException {
        Process worker = startWorker();
        Thread.currentThread().interrupt();
        try {
            assertThrows(IOException.class,
                    () -> CloneProcess.await(worker, System.nanoTime() + TimeUnit.SECONDS.toNanos(1)));
            assertTrue(Thread.currentThread().isInterrupted());
            assertFalse(worker.isAlive());
        } finally {
            Thread.interrupted();
        }
    }

    @Test
    void destroysWorkerAndUsesBoundedWaitEvenWhenDescendantLookupFails() throws InterruptedException {
        Process worker = mock(Process.class);
        when(worker.isAlive()).thenReturn(true);
        when(worker.descendants()).thenThrow(new SecurityException("cannot list descendants"));

        assertThrows(RepositoryTimeoutException.class, () -> CloneProcess.await(worker, System.nanoTime()));

        verify(worker).destroyForcibly();
        verify(worker).waitFor(longThat(nanos -> nanos > 0 && nanos <= TimeUnit.SECONDS.toNanos(1)),
                eq(TimeUnit.NANOSECONDS));
        verify(worker, never()).waitFor();
    }

    private static Process startWorker() throws IOException {
        String java = Path.of(System.getProperty("java.home"), "bin",
                File.separatorChar == '\\' ? "java.exe" : "java").toString();
        String classPath = System.getProperty("surefire.test.class.path", System.getProperty("java.class.path"));
        return new ProcessBuilder(java, "-cp", classPath, SlowWorker.class.getName())
                .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                .redirectError(ProcessBuilder.Redirect.DISCARD)
                .start();
    }

    public static class SlowWorker {
        public static void main(String[] args) throws InterruptedException {
            Thread.sleep(30_000);
        }
    }
}
