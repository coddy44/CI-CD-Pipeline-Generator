package com.pipelinegen.exception;

public class RepositoryLimitException extends RuntimeException {
    public RepositoryLimitException(String message) {
        super(message);
    }
}
