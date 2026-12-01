import {
	CLIENT_CAPABILITIES_META_KEY,
	createMcpHandler,
	isLegacyRequest,
	readRequestBody,
	WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { ConvexHttpClient } from "convex/browser";
import { RECIPE_PHOTO_MAX_BYTES } from "../../../convex/lib/recipePhotoLimits";
import {
	authChallenge,
	clerkIssuer,
	createClerkTokenVerifier,
	MCP_SCOPES,
	type McpAccess,
	type McpTokenVerifier,
	mcpResourceUrl,
	parseBearerToken,
} from "./auth";
import { createGatherMcpServer } from "./server";
import type { GatherBackend } from "./tools/define";
import { FILES_EXTENSION } from "./tools/files";

/**
 * The largest request body read: a recipe photo sent inline (APP-1031) is
 * base64, four bytes for every three, plus the rest of the call.
 */
export const MAX_REQUEST_BODY_BYTES =
	Math.ceil((RECIPE_PHOTO_MAX_BYTES * 4) / 3) + 1024 * 1024;

export type GatherMcpOptions = {
	issuer?: string;
	verifyToken?: McpTokenVerifier;
	createBackend?: (token: string) => GatherBackend;
	fetchUserInfo?: (
		access: McpAccess,
	) => Promise<Record<string, unknown> | undefined>;
	now?: () => Date;
};

/** Browser origins allowed to call the endpoint; server-side clients send none. */
const ALLOWED_ORIGINS = new Set([
	"https://claude.ai",
	"https://claude.com",
	"https://chatgpt.com",
]);

export function isAllowedOrigin(request: Request): boolean {
	const origin = request.headers.get("origin");
	if (!origin) return true;
	const self = new URL(request.url);
	if (origin === self.origin || ALLOWED_ORIGINS.has(origin)) return true;
	let parsed: URL;
	try {
		parsed = new URL(origin);
	} catch {
		return false;
	}
	const local = (host: string) => host === "localhost" || host === "127.0.0.1";
	// Local browser tools (MCP Inspector) may reach a local dev server only.
	return local(self.hostname) && local(parsed.hostname);
}

export function corsHeaders(request: Request): Headers {
	const headers = new Headers({ Vary: "Origin" });
	const origin = request.headers.get("origin");
	if (origin && isAllowedOrigin(request)) {
		headers.set("Access-Control-Allow-Origin", origin);
		headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
		headers.set(
			"Access-Control-Allow-Headers",
			"Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Method, Mcp-Name",
		);
		headers.set(
			"Access-Control-Expose-Headers",
			"WWW-Authenticate, Mcp-Protocol-Version",
		);
	}
	return headers;
}

function withHeaders(response: Response, extra: Headers): Response {
	const headers = new Headers(response.headers);
	for (const [key, value] of extra) headers.set(key, value);
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

function jsonError(
	request: Request,
	status: number,
	error: string,
	description: string,
	headers: Record<string, string> = {},
) {
	const response = Response.json(
		{ error, error_description: description },
		{ status, headers },
	);
	return withHeaders(response, corsHeaders(request));
}

function convexUrl(): string {
	const url = import.meta.env.VITE_CONVEX_URL;
	if (!url) throw new Error("missing env var VITE_CONVEX_URL");
	return url;
}

/**
 * Where a recipe photo is served from: the deployment's HTTP routes
 * (`/recipes/photo`, APP-1039), on `.convex.site` beside a cloud deployment's
 * `.convex.cloud`, and one port up from a local one's.
 */
export function convexSiteOrigin(cloudUrl: string): string {
	const url = new URL(cloudUrl);
	if (url.hostname.endsWith(".convex.cloud"))
		url.hostname = url.hostname.replace(/\.convex\.cloud$/, ".convex.site");
	else if (url.port) url.port = String(Number(url.port) + 1);
	return url.origin;
}

export async function handleGatherMcpRequest(
	request: Request,
	options: GatherMcpOptions = {},
): Promise<Response> {
	if (!isAllowedOrigin(request)) {
		return jsonError(request, 403, "forbidden", "Origin not allowed.");
	}
	if (request.method === "OPTIONS") {
		return new Response(null, { status: 204, headers: corsHeaders(request) });
	}
	if (request.method !== "POST") {
		// Stateless server: no standalone SSE stream and no sessions to delete.
		return jsonError(
			request,
			405,
			"method_not_allowed",
			"Use POST for MCP requests.",
			{ Allow: "POST, OPTIONS" },
		);
	}

	const token = parseBearerToken(request.headers.get("authorization"));
	const issuer = options.issuer ?? clerkIssuer();
	const verify = options.verifyToken ?? createClerkTokenVerifier(issuer);
	const access = token
		? await verify(token, mcpResourceUrl(request))
		: undefined;
	if (!access) {
		return jsonError(
			request,
			401,
			token ? "invalid_token" : "unauthorized",
			"Sign in to Gather to use this MCP server.",
			{
				"WWW-Authenticate": authChallenge(
					request,
					token ? "invalid_token" : undefined,
				),
			},
		);
	}
	if (
		!access.scopes.has(MCP_SCOPES.read) &&
		!access.scopes.has(MCP_SCOPES.write)
	) {
		return jsonError(
			request,
			403,
			"insufficient_scope",
			`Grant ${MCP_SCOPES.read} or ${MCP_SCOPES.write} to use Gather.`,
			{ "WWW-Authenticate": authChallenge(request, "insufficient_scope") },
		);
	}

	const backend =
		options.createBackend?.(access.token) ?? convexBackend(access.token);
	const imageOrigin = options.createBackend
		? undefined
		: convexSiteOrigin(convexUrl());
	// 2025-era clients get the stateless JSON transport Gather always served;
	// 2026-07-28 clients (per-request envelope) get the SDK's handler, which
	// is where skills listing and elicitation round trips live.
	// The body is read once, under the SDK's own bound, and handed on parsed.
	const body = await readBody(request);
	if (body.tooLarge) {
		return withHeaders(
			Response.json(
				{
					jsonrpc: "2.0",
					id: null,
					error: { code: -32600, message: "Request body too large" },
				},
				{ status: 413 },
			),
			corsHeaders(request),
		);
	}
	const { parsedBody } = body;
	const legacy = await isLegacyRequest(request, parsedBody);
	const canElicit = !legacy && declaresFormElicitation(parsedBody);
	const fileArguments =
		(!legacy && declaresFilesExtension(parsedBody)) ||
		(parsedBody as { method?: unknown } | undefined)?.method === "tools/call";
	const factory = () =>
		createGatherMcpServer(
			{
				backend,
				access,
				endpointUrl: mcpResourceUrl(request),
				now: options.now ?? (() => new Date()),
				userInfo: () =>
					(options.fetchUserInfo ?? ((a) => fetchUserInfo(issuer, a)))(access),
				canElicit,
				fileArguments,
			},
			imageOrigin,
		);
	let response: Response;
	if (legacy) {
		const server = await factory();
		const transport = new WebStandardStreamableHTTPServerTransport({
			sessionIdGenerator: undefined,
			enableJsonResponse: true,
			maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
		});
		await server.connect(transport);
		response = await transport.handleRequest(request, { parsedBody });
	} else {
		// No tool sends mid-call notifications, so every answer is one JSON body.
		response = await createMcpHandler(factory, {
			legacy: "reject",
			maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
		}).fetch(
			request,
			{ parsedBody },
		);
	}
	return withHeaders(response, corsHeaders(request));
}

/**
 * Whether the request's client capabilities (the 2026-07-28 `_meta`
 * envelope) include form elicitation. `elicitation: {}` means form, as in
 * the 2025 revisions; a client that lists only `url` cannot answer a form.
 */
function declaresFormElicitation(body: unknown): boolean {
	const capabilities = (
		body as {
			params?: { _meta?: Record<string, { elicitation?: unknown }> };
		}
	)?.params?._meta?.[CLIENT_CAPABILITIES_META_KEY];
	const elicitation = capabilities?.elicitation;
	if (!elicitation || typeof elicitation !== "object") return false;
	return "form" in elicitation || !("url" in elicitation);
}

/**
 * Whether the request's client capabilities name the files extension
 * (APP-1031), so its tools may list file arguments.
 */
function declaresFilesExtension(body: unknown): boolean {
	const capabilities = (
		body as {
			params?: {
				_meta?: Record<string, { extensions?: Record<string, unknown> }>;
			};
		}
	)?.params?._meta?.[CLIENT_CAPABILITIES_META_KEY];
	const settings = capabilities?.extensions?.[FILES_EXTENSION];
	return typeof settings === "object" && settings !== null;
}

/**
 * A POST body, read at most once and at most `MAX_REQUEST_BODY_BYTES`, the
 * same bound the SDK is given. Not JSON, or not a POST: no parsed body,
 * and the SDK reads the request and answers the error itself.
 */
async function readBody(
	request: Request,
): Promise<{ tooLarge: true } | { tooLarge: false; parsedBody?: unknown }> {
	if (request.method !== "POST" || !request.body) return { tooLarge: false };
	const read = await readRequestBody(request.clone(), MAX_REQUEST_BODY_BYTES);
	if (read.tooLarge) return { tooLarge: true };
	try {
		return { tooLarge: false, parsedBody: JSON.parse(read.text) };
	} catch {
		return { tooLarge: false };
	}
}

function convexBackend(token: string): GatherBackend {
	const client = new ConvexHttpClient(convexUrl());
	client.setAuth(token);
	return client;
}

async function fetchUserInfo(issuer: string, access: McpAccess) {
	const response = await fetch(new URL("/oauth/userinfo", issuer), {
		headers: { Authorization: `Bearer ${access.token}` },
	});
	if (!response.ok) return undefined;
	return (await response.json()) as Record<string, unknown>;
}
