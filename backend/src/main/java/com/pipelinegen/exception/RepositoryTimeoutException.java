package com.pipelinegen.exception;

public class RepositoryTimeoutException extends RuntimeException {
    public RepositoryTimeoutException(String message) {
        super(message);
    }
}
