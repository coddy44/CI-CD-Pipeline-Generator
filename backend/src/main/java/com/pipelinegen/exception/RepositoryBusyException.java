package com.pipelinegen.exception;

public class RepositoryBusyException extends RuntimeException {
    public RepositoryBusyException() {
        super("Достигнут лимит одновременных загрузок репозиториев. Повторите запрос позже");
    }
}
