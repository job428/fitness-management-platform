# Fitness Management Platform

Monorepo foundation for a multi-tenant fitness management web application.

## Structure

- `frontend/` — React + Vite + TypeScript + Tailwind CSS
- `backend/` — Node.js + Express + TypeScript
- `docker-compose.yml` — local MySQL development database

## Common commands

- `npm install`
- `npm run dev:backend`
- `npm run dev:frontend`
- `npm run build`
- `npm run lint`
- `npm run typecheck`

## Environment

Copy the example env files before running locally:

- `backend/.env.example` → `backend/.env`
- `frontend/.env.example` → `frontend/.env`
