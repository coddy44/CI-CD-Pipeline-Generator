package com.pipelinegen.api;

import com.pipelinegen.auth.GitHubApp;
import com.pipelinegen.exception.GitHubAuthException;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;

@RestController
@RequestMapping("/api/v1/auth/github")
public class GitHubAuthController {
    private static final Logger log = LoggerFactory.getLogger(GitHubAuthController.class);
    private static final String PENDING = GitHubAuthController.class.getName() + ".pending";
    private static final String USER = GitHubAuthController.class.getName() + ".user";
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Base64.Encoder BASE64_URL = Base64.getUrlEncoder().withoutPadding();

    private final GitHubApp app;
    private final String frontendUrl;

    public GitHubAuthController(GitHubApp app, @Value("${app.github.frontend-url:http://localhost:5173/}") String frontendUrl) {
        this.app = app;
        this.frontendUrl = frontendUrl;
    }

    @GetMapping("/login")
    public ResponseEntity<Void> login(HttpServletRequest request) {
        String state = randomToken();
        String verifier = randomToken();
        URI target = app.authorize(state, challenge(verifier));
        request.getSession().setAttribute(PENDING, new LoginAttempt(state, verifier, Instant.now().plusSeconds(300)));
        return redirect(target);
    }

    @GetMapping("/callback")
    public ResponseEntity<Void> callback(@RequestParam(required = false) String state,
                                         @RequestParam(required = false) String code,
                                         HttpServletRequest request) {
        var session = request.getSession(false);
        if (session == null || !(session.getAttribute(PENDING) instanceof LoginAttempt attempt)
                || !attempt.expiresAt().isAfter(Instant.now()) || state == null
                || !MessageDigest.isEqual(attempt.state().getBytes(StandardCharsets.US_ASCII),
                                          state.getBytes(StandardCharsets.UTF_8))) {
            return failedLogin("GITHUB_LOGIN_STATE");
        }
        session.removeAttribute(PENDING);
        if (code == null || code.isBlank()) return failedLogin("GITHUB_LOGIN_CANCELLED");
        try {
            var user = app.exchange(code, attempt.verifier());
            request.changeSessionId();
            session.setAttribute(USER, user);
            return redirect(URI.create(frontendUrl));
        } catch (GitHubAuthException e) {
            return failedLogin(e.code());
        }
    }

    @GetMapping("/session")
    public ResponseEntity<SessionStatus> session(HttpServletRequest request) {
        var user = user(request);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new SessionStatus(app.enabled(), user == null ? null : user.login()));
    }

    @PostMapping(value = "/logout", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<Void> logout(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session != null) session.invalidate();
        return ResponseEntity.noContent().build();
    }

    static GitHubApp.User user(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session == null || !(session.getAttribute(USER) instanceof GitHubApp.User user)) return null;
        if (user.active()) return user;
        session.removeAttribute(USER);
        return null;
    }

    private ResponseEntity<Void> failedLogin(String code) {
        log.warn("Вход через GitHub не завершён ({})", code);
        return redirect(UriComponentsBuilder.fromUriString(frontendUrl).replaceQueryParam("github", code)
                .build().toUri());
    }

    private static ResponseEntity<Void> redirect(URI location) {
        return ResponseEntity.status(HttpStatus.FOUND).location(location).cacheControl(CacheControl.noStore()).build();
    }

    private static String randomToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return BASE64_URL.encodeToString(bytes);
    }

    private static String challenge(String verifier) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII));
            return BASE64_URL.encodeToString(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    public record SessionStatus(boolean enabled, String login) {
    }

    private record LoginAttempt(String state, String verifier, Instant expiresAt) {
    }
}
