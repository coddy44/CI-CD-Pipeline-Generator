package com.pipelinegen.analyzer;

import com.pipelinegen.api.GlobalExceptionHandler;
import com.pipelinegen.api.GitHubAuthController;
import com.pipelinegen.api.PipelineController;
import com.pipelinegen.auth.GitHubApp;
import com.pipelinegen.exception.RepositoryBusyException;
import com.pipelinegen.exception.RepositoryLimitException;
import com.pipelinegen.exception.RepositoryTimeoutException;
import com.pipelinegen.generator.TemplatePipelineGenerator;
import com.pipelinegen.service.PipelineService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class RepositoryAnalysisApiTest {
    private static final String URL = "https://github.com/owner/repo";
    private static final String PRIVATE_REQUEST = """
            {"repoUrl":"https://github.com/owner/repo","ciPlatform":"GITLAB_CI","privateRepository":true}
            """;
    @TempDir Path root;
    private JGitRepositoryClient client;
    private GitHubApp github;
    private MockMvc api;

    @BeforeEach
    void configureApi() {
        client = mock(JGitRepositoryClient.class);
        github = mock(GitHubApp.class);
        var analyzer = new JGitRepositoryAnalyzer(client, new StackDetector());
        var service = new PipelineService(analyzer, new TemplatePipelineGenerator());
        api = MockMvcBuilders.standaloneSetup(new PipelineController(service, github),
                        new GitHubAuthController(github, "http://localhost:5173/"))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void authenticatesThenGeneratesFromPrivateCheckoutAndClosesIt() throws Exception {
        var user = new GitHubApp.User("demo", "user-token", Instant.now().plusSeconds(120));
        var checkout = new GitHubApp.Checkout(URL + ".git", "installation-token");
        when(github.enabled()).thenReturn(true);
        when(github.authorize(anyString(), anyString())).thenAnswer(call ->
                URI.create("https://github.com/login/oauth/authorize?state=" + call.getArgument(0)));
        when(github.exchange(anyString(), anyString())).thenReturn(user);
        when(github.checkout(URL, user)).thenReturn(checkout);
        when(github.checkout(URL, null)).thenThrow(GitHubApp.loginRequired());

        api.perform(post("/api/v1/pipelines/generate").contentType(MediaType.APPLICATION_JSON).content(PRIVATE_REQUEST))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("GITHUB_LOGIN_REQUIRED"));

        var login = api.perform(get("/api/v1/auth/github/login")).andExpect(status().isFound()).andReturn();
        var session = (MockHttpSession) login.getRequest().getSession(false);
        String state = URI.create(login.getResponse().getHeader("Location")).getQuery().substring("state=".length());
        api.perform(get("/api/v1/auth/github/callback").session(session).param("state", "wrong").param("code", "code"))
                .andExpect(header().string("Location", "http://localhost:5173/?github=GITHUB_LOGIN_STATE"));
        api.perform(get("/api/v1/auth/github/callback").session(session).param("state", state).param("code", "code"))
                .andExpect(header().string("Location", "http://localhost:5173/"));

        api.perform(get("/api/v1/auth/github/session").session(session))
                .andExpect(jsonPath("$.login").value("demo"))
                .andExpect(jsonPath("$.token").doesNotExist());

        try (var workspace = RepositoryWorkspace.create(root)) {
            Path directory = workspace.directory();
            Files.writeString(directory.resolve("pom.xml"), "<project><artifactId>app</artifactId></project>");
            Files.createDirectories(directory.resolve("src/main/java"));
            Files.createFile(directory.resolve("src/main/java/App.java"));
            when(client.cloneRepository(checkout.repositoryUrl(), null, checkout.token()))
                    .thenReturn(new ClonedRepository(workspace, directory, "main", "main"));

            api.perform(post("/api/v1/pipelines/generate").session(session)
                            .contentType(MediaType.APPLICATION_JSON).content(PRIVATE_REQUEST))
                    .andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.detectedStack.language").value("JAVA"))
                    .andExpect(jsonPath("$.pipeline.fileName").value(".gitlab-ci.yml"));
            assertThat(directory).doesNotExist();
        }

        api.perform(post("/api/v1/auth/github/logout").session(session).contentType(MediaType.APPLICATION_JSON))
                .andExpect(status().isNoContent());
        assertThat(session.isInvalid()).isTrue();
    }

    @Test
    void generatesPipelineWithFallbackAndClosesClone() throws Exception {
        var workspace = RepositoryWorkspace.create(root);
        Path directory = workspace.directory();
        try (workspace) {
            Files.writeString(directory.resolve("pom.xml"), "<project><artifactId>app</artifactId></project>");
            Files.createDirectories(directory.resolve("src/main/java"));
            Files.createFile(directory.resolve("src/main/java/App.java"));
            when(client.cloneRepository(URL, "feature/build"))
                    .thenReturn(new ClonedRepository(workspace, directory, "feature/build", "main"));

            api.perform(post("/api/v1/pipelines/generate").contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {"repoUrl":"https://github.com/owner/repo","branch":"feature/build","ciPlatform":"GITLAB_CI"}
                                    """))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.detectedStack.defaultBranch").value("main"))
                    .andExpect(jsonPath("$.detectedStack.languageVersion").value("21"))
                    .andExpect(jsonPath("$.warnings[0]").value("Версия среды не определена. Используется версия 21"))
                    .andExpect(jsonPath("$.pipeline.content").value(
                            org.hamcrest.Matchers.containsString("maven:3.9-eclipse-temurin-21")))
                    .andExpect(jsonPath("$.pipeline.structure.stages[0]").value("build"))
                    .andExpect(jsonPath("$.pipeline.structure.nodes[0].id").value("build"))
                    .andExpect(jsonPath("$.pipeline.structure.nodes[0].details.command")
                            .value("mvn -B package -DskipTests"));
            assertThat(directory).doesNotExist();
        }
    }

    @Test
    void reportsInvalidManifestAs422AndClosesClone() throws Exception {
        var workspace = RepositoryWorkspace.create(root);
        Path directory = workspace.directory();
        try (workspace) {
            Files.writeString(directory.resolve("pom.xml"), "<project>");
            when(client.cloneRepository(URL, null))
                    .thenReturn(new ClonedRepository(workspace, directory, "main", "main"));

            api.perform(post("/api/v1/pipelines/generate").contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {"repoUrl":"https://github.com/owner/repo","ciPlatform":"GITLAB_CI"}
                                    """))
                    .andExpect(status().is(422))
                    .andExpect(jsonPath("$.code").value("UNSUPPORTED_STACK"));
            assertThat(directory).doesNotExist();
        }
    }

    @ParameterizedTest
    @CsvSource({"422, REPOSITORY_TOO_LARGE", "504, REPOSITORY_TIMEOUT", "503, REPOSITORY_BUSY"})
    void reportsCloneLimitFailures(int statusCode, String code) throws Exception {
        RuntimeException failure = switch (statusCode) {
            case 422 -> new RepositoryLimitException("size");
            case 503 -> new RepositoryBusyException();
            default -> new RepositoryTimeoutException("deadline");
        };
        when(client.cloneRepository(URL, null)).thenThrow(failure);

        api.perform(post("/api/v1/pipelines/generate").contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"repoUrl":"https://github.com/owner/repo","ciPlatform":"GITLAB_CI"}
                                """))
                .andExpect(status().is(statusCode))
                .andExpect(jsonPath("$.code").value(code));
    }
}
