package com.pipelinegen.analyzer;

import com.pipelinegen.exception.RepositoryLimitException;
import org.eclipse.jgit.transport.Transport;
import org.eclipse.jgit.transport.TransportHttp;
import org.eclipse.jgit.transport.http.HttpConnection;
import org.eclipse.jgit.transport.http.HttpConnectionFactory;
import org.eclipse.jgit.transport.http.JDKHttpConnection;

import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Proxy;
import java.net.URL;
import java.util.function.Predicate;

final class CloneHttpBudget implements HttpConnectionFactory {
    private final Predicate<URL> allowed;
    private long remaining;
    private boolean exceeded;

    CloneHttpBudget(long maximum, Predicate<URL> allowed) {
        this.remaining = maximum;
        this.allowed = allowed;
    }

    void configure(Transport transport) {
        if (!(transport instanceof TransportHttp http)) {
            throw new IllegalArgumentException("Разрешён только HTTPS-транспорт Git");
        }
        http.setHttpConnectionFactory(this);
    }

    boolean exceeded() {
        return exceeded;
    }

    @Override
    public HttpConnection create(URL url) throws IOException {
        return create(url, null);
    }

    @Override
    public HttpConnection create(URL url, Proxy proxy) throws IOException {
        checkLimit();
        if (!allowed.test(url)) {
            throw new IOException("Удалённый Git-сервер вне разрешённого списка");
        }
        var connection = new JDKHttpConnection(url, proxy == null ? Proxy.NO_PROXY : proxy) {
            @Override
            public void setRequestProperty(String key, String value) {
                super.setRequestProperty(key, key.equalsIgnoreCase("Accept-Encoding") ? "identity" : value);
            }

            @Override
            public InputStream getInputStream() throws IOException {
                checkLimit();
                String encoding = getHeaderField("Content-Encoding");
                if (encoding != null && !encoding.equalsIgnoreCase("identity")) {
                    throw new IOException("Сжатие HTTP-ответа Git-сервера не поддерживается");
                }
                return limit(super.getInputStream());
            }
        };
        connection.setRequestProperty("Connection", "close");
        return connection;
    }

    private InputStream limit(InputStream input) {
        return new FilterInputStream(input) {
            @Override
            public boolean markSupported() {
                return false;
            }

            @Override
            public synchronized void reset() throws IOException {
                throw new IOException("Поток не поддерживает возврат");
            }

            @Override
            public int read() throws IOException {
                checkLimit();
                int value = in.read();
                if (value != -1) charge(1);
                return value;
            }

            @Override
            public int read(byte[] buffer, int offset, int length) throws IOException {
                checkLimit();
                int count = in.read(buffer, offset, (int) Math.min(length, Math.max(1, remaining)));
                if (count > 0) charge(count);
                return count;
            }

            @Override
            public long skip(long amount) throws IOException {
                checkLimit();
                long count = in.skip(Math.min(amount, remaining));
                charge(count);
                return count;
            }
        };
    }

    private void charge(long count) {
        if (count > remaining) {
            exceeded = true;
        }
        checkLimit();
        remaining -= count;
    }

    private void checkLimit() {
        if (exceeded) {
            throw new RepositoryLimitException("Превышен лимит размера данных Git");
        }
    }
}
