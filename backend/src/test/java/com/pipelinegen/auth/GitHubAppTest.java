package com.pipelinegen.auth;

import com.pipelinegen.exception.GitHubAuthException;
import com.pipelinegen.exception.RepositoryAccessException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.nio.file.Files;
import java.nio.file.Path;
import java.net.SocketTimeoutException;
import java.security.KeyPairGenerator;
import java.time.Instant;
import java.util.Base64;

import static org.hamcrest.Matchers.startsWith;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class GitHubAppTest {
    private static final String REPO = "https://api.github.com/repos/owner/private";
    private static final String URL = "https://github.com/owner/private";
    @TempDir Path temp;
    private MockRestServiceServer server;
    private GitHubApp app;

    @BeforeEach
    void configureGitHub() throws Exception {
        var builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        var generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        var key = generator.generateKeyPair().getPrivate();
        Path pem = temp.resolve("app.pem");
        Files.writeString(pem, "-----BEGIN PRIVATE KEY-----\n"
                + Base64.getMimeEncoder().encodeToString(key.getEncoded()) + "\n-----END PRIVATE KEY-----\n");
        app = new GitHubApp("Iv1.demo", "client-secret", pem.toString(), "http://localhost:8080/callback", builder.build());
    }

    @Test
    void exchangesCodeAndUsesGitHubLogin() {
        server.expect(requestTo("https://github.com/login/oauth/access_token"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(content().formDataContains(java.util.Map.of("code_verifier", "verifier", "code", "code")))
                .andRespond(withSuccess("{\"access_token\":\"user\",\"expires_in\":600}", MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://api.github.com/user")).andExpect(header("Authorization", "Bearer user"))
                .andRespond(withSuccess("{\"login\":\"fixture\"}", MediaType.APPLICATION_JSON));

        var user = app.exchange("code", "verifier");
        assertEquals("fixture", user.login());
        assertTrue(user.active());
        server.verify();
    }

    @Test
    void distinguishesRejectedAppCredentialsFromNetworkFailure() {
        server.expect(requestTo("https://github.com/login/oauth/access_token"))
                .andRespond(withSuccess("{\"error\":\"incorrect_client_credentials\"}", MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://github.com/login/oauth/access_token"))
                .andRespond(request -> { throw new SocketTimeoutException(); });

        var credentials = assertThrows(GitHubAuthException.class, () -> app.exchange("code", "verifier"));
        assertEquals("GITHUB_CLIENT_CREDENTIALS", credentials.code());
        var network = assertThrows(GitHubAuthException.class, () -> app.exchange("code", "verifier"));
        assertEquals("GITHUB_NETWORK", network.code());
        server.verify();
    }

    @Test
    void issuesReadTokenOnlyForTheRepositoryTheUserCanRead() {
        server.expect(requestTo(REPO)).andExpect(header("Authorization", "Bearer user"))
                .andRespond(withSuccess("{\"id\":42}", MediaType.APPLICATION_JSON));
        server.expect(requestTo(REPO + "/branches?per_page=1")).andExpect(header("Authorization", "Bearer user"))
                .andRespond(withSuccess("[]", MediaType.APPLICATION_JSON));
        server.expect(requestTo(REPO + "/installation")).andExpect(header("Authorization", startsWith("Bearer ey")))
                .andRespond(withSuccess("{\"id\":71}", MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://api.github.com/app/installations/71/access_tokens"))
                .andExpect(method(HttpMethod.POST)).andExpect(header("Authorization", startsWith("Bearer ey")))
                .andExpect(content().json("{\"repository_ids\":[42],\"permissions\":{\"contents\":\"read\"}}"))
                .andRespond(withSuccess("{\"token\":\"installation\"}", MediaType.APPLICATION_JSON));

        var checkout = app.checkout(URL, user());
        assertEquals(URL + ".git", checkout.repositoryUrl());
        assertEquals("installation", checkout.token());
        server.verify();
    }

    @Test
    void doesNotUseAppInstallationWhenUserCannotReadContents() {
        server.expect(requestTo(REPO)).andExpect(header("Authorization", "Bearer user"))
                .andRespond(withSuccess("{\"id\":42}", MediaType.APPLICATION_JSON));
        server.expect(requestTo(REPO + "/branches?per_page=1")).andExpect(header("Authorization", "Bearer user"))
                .andRespond(withResourceNotFound());

        assertThrows(RepositoryAccessException.class, () -> app.checkout(URL, user()));
        server.verify();
    }

    private static GitHubApp.User user() {
        return new GitHubApp.User("fixture", "user", Instant.now().plusSeconds(120));
    }
}
