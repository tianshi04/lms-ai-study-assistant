.PHONY: help setup gen dev test format seed seed-reset infra infra-down infra-clean infra-logs app app-down all docker-build app-logs migrate check-migrations

help:
	@echo "Available commands:"
	@echo "  make setup        - Install and sync Python dependencies (uv sync)"
	@echo "  make infra        - Start infrastructure containers (PostgreSQL pgvector & MinIO)"
	@echo "  make infra-down   - Stop infrastructure containers (preserves DB volume data)"
	@echo "  make infra-clean  - Stop containers & wipe database volumes completely (-v)"
	@echo "  make infra-logs   - View infrastructure logs"
	@echo "  make app          - Build & start backend API container in Docker"
	@echo "  make app-down     - Stop backend API container"
	@echo "  make app-logs     - View backend API container logs"
	@echo "  make all          - Start full stack containers (Postgres, MinIO, Backend)"
	@echo "  make docker-build - Build backend Docker image"
	@echo "  make gen          - Generate protobuf and connect stubs"
	@echo "  make dev          - Start local dev server"
	@echo "  make seed         - Seed database with initial sample courses (Upsert mode)"
	@echo "  make seed-reset   - Truncate all tables and re-seed pristine initial catalog"
	@echo "  make format       - Format code and fix auto-fixable lint issues"
	@echo "  make test             - Run test suite (pytest + ruff + ty)"
	@echo "  make migrate          - Run database migrations (alembic upgrade head)"
	@echo "  make check-migrations - Check for ungenerated ORM model changes (alembic check)"

infra:
	docker compose --profile infra up -d --wait

infra-down:
	docker compose --profile infra down

infra-clean:
	docker compose --profile infra down -v

infra-logs:
	docker compose --profile infra logs -f

app:
	docker compose --profile app up -d --build

app-down:
	docker compose --profile app down

app-logs:
	docker compose logs -f backend

all:
	docker compose --profile all up -d --build

docker-build:
	docker build -t coursera-backend:latest .


setup:
	uv sync

gen:
	buf generate ../proto

dev:
	uv run uvicorn src.main:app --port 8000 --reload --reload-dir src --reload-dir . --reload-include ".env"

migrate:
	uv run alembic upgrade head

check-migrations:
	uv run alembic check

seed: migrate
	uv run python -m src.seed

seed-reset: migrate
	uv run python -m src.seed --reset

seed-full: migrate
	uv run python -m src.seed --full

format:
	uv run ruff format .
	uv run ruff check --fix .

test:
	uv run pytest
