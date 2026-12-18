import type {
  ApiError,
  GenerateRequest,
  GenerateResponse,
  SupportedResponse,
} from "./types";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:8080/api/v1";
const GITHUB_AUTH = `${BASE_URL}/auth/github`;

export const githubLoginUrl = `${GITHUB_AUTH}/login`;

export interface GitHubSession {
  enabled: boolean;
  login: string | null;
}

export async function getGitHubSession(): Promise<GitHubSession> {
  const res = await fetch(`${GITHUB_AUTH}/session`, { credentials: "include" });
  if (!res.ok) throw new Error("Не удалось проверить вход через GitHub");
  return (await res.json()) as GitHubSession;
}

export async function githubLogout(): Promise<void> {
  const res = await fetch(`${GITHUB_AUTH}/logout`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error("Не удалось выйти из GitHub");
}

export class BackendError extends Error {
  status: number;
  code: string;
  details: string[];

  constructor(
    status: number,
    code: string,
    message: string,
    details: string[] = [],
  ) {
    super(message);
    this.name = "BackendError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function getSupported(): Promise<SupportedResponse> {
  const res = await fetch(`${BASE_URL}/supported`);
  if (!res.ok) {
    throw new Error("Не удалось загрузить список поддерживаемых платформ");
  }
  return (await res.json()) as SupportedResponse;
}

export async function generatePipeline(
  req: GenerateRequest,
): Promise<GenerateResponse> {
  const res = await fetch(`${BASE_URL}/pipelines/generate`, {
    method: "POST",
    credentials: req.privateRepository ? "include" : "same-origin",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(req),
  });

  if (!res.ok) {
    let payload: ApiError | null = null;
    try {
      payload = (await res.json()) as ApiError;
    } catch {
      // тело ответа не JSON: ниже используем сообщение по умолчанию
    }
    throw new BackendError(
      res.status,
      payload?.code || "UNKNOWN",
      payload?.message || `Ошибка сервера (HTTP ${res.status})`,
      payload?.details || [],
    );
  }

  return (await res.json()) as GenerateResponse;
}
