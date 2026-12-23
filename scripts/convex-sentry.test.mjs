import { expect, it } from "vitest";
import { executionErrorEvent, sanitizeText } from "./convex-sentry.mjs";

const options = { deployment: "limitless-bulldog-972", app: "gather-convex" };
const failure = {
	kind: "Completion",
	error: "Error: Scheduled job failed\n    at handler (convex/jobs.ts:12:3)",
	identifier: "jobs:run",
	udfType: "Mutation",
	timestamp: 12345,
	requestId: "request-1",
	executionId: "execution-1",
	logLines: ["private household payload"],
	args: { password: "secret" },
};

it("forwards execution failures with the server stack and structural tags only", () => {
	const result = executionErrorEvent(failure, options);
	expect(result.error.stack).toBe(failure.error);
	expect(result.tags).toEqual({
		app: "gather-convex",
		func: "jobs:run",
		func_type: "Mutation",
		request_id: "request-1",
	});
	expect(JSON.stringify(result)).not.toContain("private household payload");
	expect(JSON.stringify(result)).not.toContain("secret");
});

it("ignores console output, successful calls, retried conflicts, and malformed records", () => {
	for (const entry of [
		null,
		{},
		{ ...failure, kind: "Progress" },
		{ ...failure, error: null },
		{ ...failure, error: "" },
		{ ...failure, willRetry: true },
	]) {
		expect(executionErrorEvent(entry, options)).toBeNull();
	}
});

it("leaves out a keyed refusal a client received, as the clients do (APP-2100)", () => {
	const refusal =
		'Uncaught ConvexError: {"kind":"groups:not-signed-in","message":"Not authenticated"}\n    at groupRefusalError (../../convex/lib/groupAccess.ts:102:0)';
	for (const caller of ["SyncWorker", "HttpApi", undefined]) {
		expect(
			executionErrorEvent({ ...failure, error: refusal, caller }, options),
		).toBeNull();
	}
});

it("still forwards a refusal from a scheduled job or cron, and any other throw", () => {
	const refusal = 'Uncaught ConvexError: {"kind":"groups:not-signed-in"}';
	for (const caller of ["Scheduler", "Cron"]) {
		expect(
			executionErrorEvent({ ...failure, error: refusal, caller }, options),
		).not.toBeNull();
	}
	const unexpected = executionErrorEvent(
		{
			...failure,
			error: "Uncaught TypeError: Cannot read properties of undefined",
			identifier: "babies:list",
			caller: "SyncWorker",
		},
		options,
	);
	expect(unexpected.tags.func).toBe("babies:list");
});

it("uses a stable event ID for replayed history and distinct IDs for new executions", () => {
	expect(executionErrorEvent(failure, options).eventId).toBe(
		executionErrorEvent({ ...failure }, options).eventId,
	);
	expect(
		executionErrorEvent({ ...failure, executionId: "execution-2" }, options)
			.eventId,
	).not.toBe(executionErrorEvent(failure, options).eventId);
});

it("filters credentials, email addresses, and logged values from error text", () => {
	const text = sanitizeText(
		"Error: Bearer abc.def for member@example.com at /cb?token=xyz\n  Object: {secret}",
	);
	expect(text).not.toMatch(/abc\.def|member@example\.com|xyz|\{secret\}/);
});
