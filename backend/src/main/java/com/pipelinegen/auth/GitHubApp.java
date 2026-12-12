package com.pipelinegen.auth;

import com.pipelinegen.exception.GitHubAuthException;
import com.pipelinegen.exception.RepositoryAccessException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.JsonNode;

import java.net.URI;
import java.net.http.HttpClient;
import java.nio.file.Path;
import java.security.PrivateKey;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

@Service
public class GitHubApp {
    private static final String GITHUB = "https://github.com";
    private static final String API = "https://api.github.com";
    private static final String REPOSITORY = API + "/repos/{owner}/{repo}";
    private static final Pattern REPOSITORY_URL = Pattern.compile(
            "https://github\\.com/([a-z0-9._-]+)/([a-z0-9._-]+?)(?:\\.git)?/?", Pattern.CASE_INSENSITIVE);

    private final RestClient client;
    private final String clientId;
    private final String clientSecret;
    private final String callbackUrl;
    private final PrivateKey key;

    @Autowired
    public GitHubApp(@Value("${app.github.client-id:}") String clientId,
                     @Value("${app.github.client-secret:}") String clientSecret,
                     @Value("${app.github.private-key-path:}") String privateKeyPath,
                     @Value("${app.github.callback-url:http://localhost:8080/api/v1/auth/github/callback}") String callbackUrl) {
        this(clientId, clientSecret, privateKeyPath, callbackUrl, defaultClient());
    }

    GitHubApp(String clientId, String clientSecret, String privateKeyPath, String callbackUrl, RestClient client) {
        if (!clientId.isBlank() && !clientId.matches("[A-Za-z0-9_.-]+")) {
            throw new IllegalArgumentException("Некорректный Client ID GitHub App");
        }
        this.clientId = clientId;
        this.clientSecret = clientSecret;
        this.callbackUrl = callbackUrl;
        this.client = client;
        this.key = clientId.isBlank() || clientSecret.isBlank() || privateKeyPath.isBlank()
                ? null : GitHubAppJwt.loadKey(Path.of(privateKeyPath));
    }

    public boolean enabled() {
        return key != null;
    }

    public URI authorize(String state, String challenge) {
        requireEnabled();
        return UriComponentsBuilder.fromUriString(GITHUB + "/login/oauth/authorize")
                .queryParam("client_id", clientId)
                .queryParam("redirect_uri", callbackUrl)
                .queryParam("state", state)
                .queryParam("code_challenge", challenge)
                .queryParam("code_challenge_method", "S256")
                .build().encode().toUri();
    }

    public User exchange(String code, String verifier) {
        requireEnabled();
        var form = new LinkedMultiValueMap<String, String>();
        form.add("client_id", clientId);
        form.add("client_secret", clientSecret);
        form.add("redirect_uri", callbackUrl);
        form.add("code", code);
        form.add("code_verifier", verifier);
        try {
            var response = client.post().uri(GITHUB + "/login/oauth/access_token")
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED).accept(MediaType.APPLICATION_JSON)
                    .body(form).retrieve().body(JsonNode.class);
            if (response != null && response.hasNonNull("error")) {
                throw oauthError(response.path("error").asString(""));
            }
            String token = token(response, "access_token");
            var profile = client.get().uri(API + "/user").headers(h -> h.setBearerAuth(token))
                    .retrieve().body(JsonNode.class);
            String login = profile == null ? "" : profile.path("login").asString("");
            if (login.isBlank()) throw unavailable();
            long expires = response.path("expires_in").asLong(28_800);
            return new User(login, token, Instant.now().plusSeconds(Math.clamp(expires, 0, 28_800)));
        } catch (ResourceAccessException e) {
            throw oauthError("network");
        } catch (RestClientException e) {
            throw unavailable();
        }
    }

    public Checkout checkout(String repoUrl, User user) {
        requireEnabled();
        if (user == null || !user.active()) throw loginRequired();
        var match = REPOSITORY_URL.matcher(repoUrl);
        if (!match.matches() || dotSegment(match.group(1)) || dotSegment(match.group(2))) {
            throw new RepositoryAccessException("Для приватного анализа ожидается ссылка на GitHub", null);
        }
        String owner = match.group(1);
        String repo = match.group(2);
        try {
            var metadata = client.get().uri(REPOSITORY, owner, repo)
                    .headers(h -> h.setBearerAuth(user.token())).retrieve().body(JsonNode.class);
            long repositoryId = id(metadata);
            client.get().uri(REPOSITORY + "/branches?per_page=1", owner, repo)
                    .headers(h -> h.setBearerAuth(user.token())).retrieve().toBodilessEntity();

            String jwt = GitHubAppJwt.sign(clientId, key, Instant.now());
            var installation = client.get().uri(REPOSITORY + "/installation", owner, repo)
                    .headers(h -> h.setBearerAuth(jwt)).retrieve().body(JsonNode.class);
            var grant = client.post().uri(API + "/app/installations/{id}/access_tokens", id(installation))
                    .headers(h -> h.setBearerAuth(jwt)).contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("repository_ids", List.of(repositoryId), "permissions", Map.of("contents", "read")))
                    .retrieve().body(JsonNode.class);
            return new Checkout(GITHUB + "/" + owner + "/" + repo + ".git", token(grant, "token"));
        } catch (RestClientResponseException e) {
            int status = e.getStatusCode().value();
            if (status == 403 || status == 404) {
                throw new RepositoryAccessException(
                        "Нет доступа к репозиторию. Проверьте права пользователя и установку GitHub App", null);
            }
            if (status == 401) throw loginRequired();
            throw unavailable();
        } catch (RestClientException e) {
            throw unavailable();
        }
    }

    public static GitHubAuthException loginRequired() {
        return new GitHubAuthException(HttpStatus.UNAUTHORIZED, "GITHUB_LOGIN_REQUIRED", "Войдите через GitHub");
    }

    private void requireEnabled() {
        if (!enabled()) {
            throw new GitHubAuthException(HttpStatus.SERVICE_UNAVAILABLE, "GITHUB_APP_DISABLED",
                    "Вход через GitHub пока не настроен на сервере");
        }
    }

    private static GitHubAuthException unavailable() {
        return new GitHubAuthException(HttpStatus.BAD_GATEWAY, "GITHUB_UNAVAILABLE", "GitHub не подтвердил доступ");
    }

    private static GitHubAuthException oauthError(String error) {
        return switch (error) {
            case "incorrect_client_credentials" -> new GitHubAuthException(HttpStatus.BAD_GATEWAY,
                    "GITHUB_CLIENT_CREDENTIALS", "GitHub отклонил Client ID или Client secret");
            case "redirect_uri_mismatch" -> new GitHubAuthException(HttpStatus.BAD_GATEWAY,
                    "GITHUB_REDIRECT_URI", "GitHub отклонил адрес возврата");
            case "bad_verification_code", "incorrect_code_verifier" -> new GitHubAuthException(HttpStatus.BAD_GATEWAY,
                    "GITHUB_OAUTH_CODE", "GitHub отклонил код входа");
            case "network" -> new GitHubAuthException(HttpStatus.BAD_GATEWAY,
                    "GITHUB_NETWORK", "Backend не смог подключиться к GitHub");
            default -> unavailable();
        };
    }

    private static long id(JsonNode object) {
        long id = object == null ? 0 : object.path("id").asLong(0);
        if (id <= 0) throw unavailable();
        return id;
    }

    private static String token(JsonNode object, String field) {
        String token = object == null ? "" : object.path(field).asString("");
        if (token.isBlank() || token.length() > 8192) throw unavailable();
        return token;
    }

    private static boolean dotSegment(String segment) {
        return segment.equals(".") || segment.equals("..");
    }

    private static RestClient defaultClient() {
        var http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        var requestFactory = new JdkClientHttpRequestFactory(http);
        requestFactory.setReadTimeout(Duration.ofSeconds(12));
        return RestClient.builder().requestFactory(requestFactory)
                .defaultHeader("User-Agent", "pipeline-generator")
                .defaultHeader("X-GitHub-Api-Version", "2026-03-10")
                .defaultHeader("Accept", "application/vnd.github+json")
                .build();
    }

    public record User(String login, String token, Instant expiresAt) {
        public boolean active() {
            return expiresAt.isAfter(Instant.now());
        }

        @Override
        public String toString() {
            return "GitHub user " + login;
        }
    }

    public record Checkout(String repositoryUrl, String token) {
        @Override
        public String toString() {
            return repositoryUrl;
        }
    }
}
