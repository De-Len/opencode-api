#!/usr/bin/env node
// Generates docs/openapi.json for the facade API.
// Run: node scripts/generate-openapi.mjs

import fs from "node:fs"
import path from "node:path"

const routes = [
  ["get", "/v1/health", "Gateway and upstream health", "system", false],
  ["get", "/v1/info", "OpenCode server info", "system"],
  ["get", "/v1/config", "Resolved configuration documents", "config"],
  ["get", "/v1/config/shells", "Available shells", "config"],
  ["patch", "/v1/config", "Patch global configuration", "config"],
  ["post", "/v1/config/reload", "Reload every location", "config"],
  ["get", "/v1/location", "Resolve a location", "config"],
  ["get", "/v1/locations", "List loaded locations", "config"],
  ["get", "/v1/projects", "List projects", "projects"],
  ["post", "/v1/projects", "Open a project directory", "projects"],
  ["get", "/v1/projects/{projectID}", "Get a project", "projects"],
  ["patch", "/v1/projects/{projectID}", "Update a project", "projects"],
  ["delete", "/v1/projects/{projectID}", "Evict a project location", "projects"],
  ["get", "/v1/worktrees", "List worktrees", "worktrees"],
  ["post", "/v1/worktrees", "Create a worktree", "worktrees"],
  ["delete", "/v1/worktrees", "Remove a worktree", "worktrees"],
  ["post", "/v1/worktrees/refresh", "Refresh worktrees", "worktrees"],
  ["get", "/v1/files", "List directory entries", "files"],
  ["get", "/v1/files/find", "Find files", "files"],
  ["get", "/v1/files/read", "Read raw file bytes", "files"],
  ["get", "/v1/files/content", "Read file as JSON text", "files"],
  ["put", "/v1/files/write", "Write a file", "files"],
  ["post", "/v1/files/watch", "Watch a file", "files"],
  ["delete", "/v1/files/watch", "Stop watching a file", "files"],
  ["get", "/v1/sessions", "List sessions", "sessions"],
  ["post", "/v1/sessions", "Create a session", "sessions"],
  ["get", "/v1/sessions/{sessionID}", "Get a session", "sessions"],
  ["patch", "/v1/sessions/{sessionID}", "Update a session", "sessions"],
  ["delete", "/v1/sessions/{sessionID}", "Delete a session", "sessions"],
  ["get", "/v1/sessions/{sessionID}/messages", "List messages", "sessions"],
  ["get", "/v1/sessions/{sessionID}/messages/{messageID}", "Get a message", "sessions"],
  ["post", "/v1/sessions/{sessionID}/prompt", "Send a prompt", "sessions"],
  ["post", "/v1/sessions/{sessionID}/interrupt", "Interrupt a session", "sessions"],
  ["post", "/v1/sessions/{sessionID}/fork", "Fork a session", "sessions"],
  ["post", "/v1/sessions/{sessionID}/agent", "Switch agent", "sessions"],
  ["post", "/v1/sessions/{sessionID}/model", "Switch model", "sessions"],
  ["post", "/v1/sessions/{sessionID}/compact", "Compact session", "sessions"],
  ["get", "/v1/sessions/{sessionID}/context", "Get context", "sessions"],
  ["get", "/v1/sessions/{sessionID}/diff", "Get session diff", "sessions"],
  ["post", "/v1/sessions/{sessionID}/shell", "Run a session shell command", "sessions"],
  ["get", "/v1/models", "List models", "catalog"],
  ["get", "/v1/models/default", "Get default model", "catalog"],
  ["get", "/v1/providers", "List providers", "catalog"],
  ["get", "/v1/providers/{providerID}", "Get a provider", "catalog"],
  ["get", "/v1/agents", "List agents", "catalog"],
  ["get", "/v1/agents/{agentID}", "Get an agent", "catalog"],
  ["get", "/v1/commands", "List commands", "catalog"],
  ["get", "/v1/skills", "List skills", "catalog"],
  ["get", "/v1/mcp", "List MCP servers", "mcp"],
  ["get", "/v1/mcp/resources", "List MCP resources", "mcp"],
  ["put", "/v1/mcp/{server}", "Add or update an MCP server", "mcp"],
  ["delete", "/v1/mcp/{server}", "Remove an MCP server", "mcp"],
  ["post", "/v1/mcp/{server}/connect", "Connect MCP server", "mcp"],
  ["post", "/v1/mcp/{server}/disconnect", "Disconnect MCP server", "mcp"],
  ["get", "/v1/terminals", "List terminals", "terminal"],
  ["post", "/v1/terminals", "Create a terminal", "terminal"],
  ["get", "/v1/terminals/{ptyID}", "Get a terminal", "terminal"],
  ["put", "/v1/terminals/{ptyID}", "Update a terminal", "terminal"],
  ["delete", "/v1/terminals/{ptyID}", "Remove a terminal", "terminal"],
  ["post", "/v1/terminals/{ptyID}/connect-token", "Create a PTY WebSocket token", "terminal"],
  ["get", "/v1/shell", "List shell commands", "terminal"],
  ["post", "/v1/shell", "Run a shell command", "terminal"],
  ["get", "/v1/shell/{id}", "Get a shell command", "terminal"],
  ["get", "/v1/shell/{id}/output", "Read shell output", "terminal"],
  ["delete", "/v1/shell/{id}", "Remove a shell command", "terminal"],
  ["get", "/v1/vcs", "Get VCS info", "vcs"],
  ["get", "/v1/vcs/status", "Get VCS status", "vcs"],
  ["get", "/v1/vcs/diff", "Get VCS diff", "vcs"],
  ["get", "/v1/vcs/branch", "List branches", "vcs"],
  ["get", "/v1/vcs/base", "Get review base", "vcs"],
  ["post", "/v1/vcs/init", "Initialize VCS", "vcs"],
  ["get", "/v1/permissions/requests", "List permission requests", "permissions"],
  ["get", "/v1/permissions/saved", "List saved permissions", "permissions"],
  ["get", "/v1/sessions/{sessionID}/permissions", "List session permissions", "permissions"],
  ["post", "/v1/sessions/{sessionID}/permissions/{requestID}/reply", "Reply to permission", "permissions"],
  ["get", "/v1/forms", "List forms", "permissions"],
  ["get", "/v1/sessions/{sessionID}/forms", "List session forms", "permissions"],
  ["post", "/v1/sessions/{sessionID}/forms/{formID}/reply", "Reply to a form", "permissions"],
  ["get", "/v1/events", "Subscribe to event stream", "events"],
  ["get", "/v1/browser/sessions", "List browser sessions", "browser"],
  ["post", "/v1/browser/sessions", "Create a browser session", "browser"],
  ["get", "/v1/browser/sessions/{id}", "Get browser session", "browser"],
  ["delete", "/v1/browser/sessions/{id}", "Close browser session", "browser"],
  ["post", "/v1/browser/sessions/{id}/navigate", "Navigate", "browser"],
  ["get", "/v1/browser/sessions/{id}/snapshot", "Snapshot page and refs", "browser"],
  ["post", "/v1/browser/sessions/{id}/click", "Click an element", "browser"],
  ["post", "/v1/browser/sessions/{id}/type", "Type into an element", "browser"],
  ["post", "/v1/browser/sessions/{id}/evaluate", "Evaluate JavaScript", "browser"],
  ["get", "/v1/browser/sessions/{id}/screenshot", "Take screenshot", "browser"],
  ["get", "/v1/browser/sessions/{id}/tabs", "List tabs", "browser"],
  ["post", "/v1/browser/sessions/{id}/tabs", "Open tab", "browser"],
  ["post", "/v1/browser/sessions/{id}/tabs/select", "Select tab", "browser"],
  ["delete", "/v1/browser/sessions/{id}/tabs/{index}", "Close tab", "browser"],
  ["post", "/v1/browser/sessions/{id}/back", "Go back", "browser"],
  ["post", "/v1/browser/sessions/{id}/forward", "Go forward", "browser"],
  ["get", "/v1/raw/{path}", "Raw OpenCode v2 pass-through", "raw"],
]

const pathParams = new Set(["projectID", "sessionID", "messageID", "providerID", "agentID", "server", "ptyID", "id", "requestID", "formID", "index"])

const paths = {}
for (const [method, routePath, summary, tag, secure = true] of routes) {
  const segments = routePath.split("/").filter(Boolean)
  const params = segments
    .filter((segment) => segment.startsWith("{") && segment.endsWith("}"))
    .map((segment) => segment.slice(1, -1))
    .filter((name) => pathParams.has(name))
  paths[routePath] ??= {}
  paths[routePath][method] = {
    tags: [tag],
    summary,
    ...(secure ? { security: [{ bearerAuth: [] }] } : {}),
    parameters: [
      ...params.map((name) => ({
        name,
        in: "path",
        required: true,
        schema: { type: "string" },
      })),
      ...(tag !== "system" && !routePath.includes("browser")
        ? [{
            name: "directory",
            in: "query",
            required: false,
            description: "Project directory; forwarded as location[directory].",
            schema: { type: "string" },
          }]
        : []),
    ],
    responses: {
      "200": { description: "Success" },
      "400": { description: "Invalid request", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
      "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
      "404": { description: "Not found", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
      "500": { description: "Upstream or gateway error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
    },
  }
}

const spec = {
  openapi: "3.1.0",
  info: {
    title: "opencode-api",
    version: "1.0.0",
    description:
      "Stable REST API gateway for OpenCode v2. Not affiliated with the OpenCode team.",
    license: { name: "MIT" },
  },
  servers: [{ url: "http://127.0.0.1:8787", description: "Local gateway" }],
  tags: [
    { name: "system" },
    { name: "config" },
    { name: "projects" },
    { name: "worktrees" },
    { name: "files" },
    { name: "sessions" },
    { name: "catalog" },
    { name: "mcp" },
    { name: "terminal" },
    { name: "vcs" },
    { name: "permissions" },
    { name: "events" },
    { name: "browser" },
    { name: "raw" },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer" },
    },
    schemas: {
      Error: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              details: {},
            },
            required: ["code", "message"],
          },
        },
        required: ["error"],
      },
    },
  },
  paths,
}

const out = path.resolve("docs/openapi.json")
fs.writeFileSync(out, JSON.stringify(spec, null, 2) + "\n")
console.log(`Wrote ${out} with ${routes.length} operations`)
