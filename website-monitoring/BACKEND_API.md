# SitePulse Website Monitoring — Backend Integration Guide

This frontend works standalone right now using `localStorage` (`mode: "local"` in `js/api.js`) and is designed to connect cleanly to your backend later (`mode: "remote"`).

## How to Run Locally

```bash
node server.js
```

Then open `http://127.0.0.1:4173`.

## Switching to Your Backend Later

In the app, open **Backend & Settings** (`#/settings`), select **Remote Backend REST API**, and enter your API base URL (e.g., `https://api.yourdomain.com/api`).

`js/api.js` will automatically send `Content-Type: application/json` and `Authorization: Bearer <token>` to the endpoints below:

| Method | Endpoint | Request Body | Expected JSON Response |
| --- | --- | --- | --- |
| `POST` | `/auth/signup` | `{ name, email, password }` | `{ user: { id, name, email, plan }, token }` |
| `POST` | `/auth/login` | `{ email, password }` | `{ user: { id, name, email, plan }, token }` |
| `PATCH` | `/auth/me` | `{ name }` | `{ user }` |
| `GET` | `/billing/invoices` | — | `Invoice[]` |
| `POST` | `/billing/checkout` | `{ plan, cycle, payment }` | `{ user, invoice }` |
| `GET` | `/sites` | — | `Site[]` |
| `POST` | `/sites` | `{ name, url, mode, schedule, autoSolve, checks }` | `Site` |
| `PATCH` | `/sites/:id` | `{ mode?, schedule?, autoSolve? }` | `Site` |
| `PATCH` | `/sites/:id/toggle` | — | `Site` |
| `DELETE` | `/sites/:id` | — | `{ ok: true }` |
| `POST` | `/sites/:id/scan` | `{ trigger?, autoSolve? }` | `{ site, scan, issues }` |
| `POST` | `/sites/auto-cycle` | `{ forceAll? }` | `{ scannedCount, autoSolvedCount }` |
| `GET` | `/scans` | — | `Scan[]` |
| `GET` | `/issues` | — | `Issue[]` |
| `PATCH` | `/issues/:id` | `{ status?, assignee? }` | `Issue` |
| `POST` | `/issues/:id/auto-solve` | — | `Issue` |
| `POST` | `/issues/auto-solve-all` | — | `{ solvedCount }` |
| `DELETE` | `/issues/:id` | — | `{ ok: true }` |
| `GET` | `/integrations` | — | `{ providers, connected, logs }` |
| `PUT` | `/integrations/:provider` | `{ config, autoSync }` | `Integration` |
| `DELETE` | `/integrations/:provider` | — | `{ ok: true }` |
