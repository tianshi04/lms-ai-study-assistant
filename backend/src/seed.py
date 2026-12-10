"""Single Source of Truth for Database Seeding (CLI & Migration Runner).

Modes:
- Default Execution (Upsert Mode): Uses session.merge() to safely insert missing seed records or update existing ones without destructive data wipes.
- Reset Execution (Clean Reset Mode): Executes TRUNCATE CASCADE across all tables before re-seeding a pristine catalog.

Usage:
  - Default / Upsert:  uv run python -m src.seed
  - Full Clean Reset:  uv run python -m src.seed --reset
"""

import argparse
import asyncio
import logging
import sys
from pathlib import Path

# Ensure backend root is in sys.path
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from sqlalchemy import text

from src.modules.catalog.infrastructure.embedding_service import (
    sync_all_course_embeddings,
)
from src.modules.catalog.infrastructure.recommendation_service import (
    refresh_all_auto_foundational_courses,
)
from src.scripts.seeds import (
    build_categories,
    build_sample_catalog,
    seed_catalog_and_reviews,
    seed_commerce_and_community,
    seed_identity_and_partners,
    seed_learning_and_assessments,
    seed_thesis_defense_dataset,
    sync_seed_assets_to_s3,
)
from src.shared.config import settings
from src.shared.infrastructure.database import Base, async_session_scope
from src.shared.infrastructure.logging import setup_logging

setup_logging()
logger = logging.getLogger("seed")

__all__ = [
    "build_categories",
    "build_sample_catalog",
    "seed_database",
]


async def seed_database(reset: bool = False, full: bool = False) -> None:
    """Execute database seeding across all bounded contexts.

    :param reset: If True, truncates all database tables before re-seeding.
    :param full: If True, also seeds the full 144+ course thesis-defense dataset.
    """
    if reset and settings.ENV.lower() in ("production", "prod"):
        msg = "Refusing to run destructive seed (--reset) in production environment!"
        raise RuntimeError(msg)

    use_s3 = await sync_seed_assets_to_s3()

    async with async_session_scope() as session:
        if reset:
            logger.info("[SEED] Truncating ALL database tables for full clean reset...")
            tables = [f'"{table.name}"' for table in Base.metadata.sorted_tables]
            if tables:
                await session.execute(
                    text(f"TRUNCATE TABLE {', '.join(tables)} RESTART IDENTITY CASCADE")
                )
                await session.commit()

        logger.info(
            "[SEED] Seeding initial catalog and system entities into PostgreSQL..."
        )
        await seed_identity_and_partners(session, use_s3=use_s3)
        await seed_catalog_and_reviews(session, use_s3=use_s3)
        await seed_learning_and_assessments(session)
        await seed_commerce_and_community(session, use_s3=use_s3)

        if full:
            await seed_thesis_defense_dataset(session, use_s3=use_s3)

        # Synchronize vector embeddings and auto-attach top 6 foundational/similar courses
        logger.info("[SEED] Computing and caching course vector embeddings...")
        await sync_all_course_embeddings(session)
        logger.info("[SEED] Auto-attaching foundational/similar courses...")
        await refresh_all_auto_foundational_courses(session)

        await session.commit()
        logger.info("[SEED] Database seeding completed successfully!")


def parse_args() -> argparse.Namespace:
    """Parse command line arguments for CLI execution."""
    parser = argparse.ArgumentParser(
        description="Database Seeding Script for LMS AI Platform"
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Truncate existing tables before seeding for a 100%% clean reset.",
    )
    parser.add_argument(
        "--full",
        action="store_true",
        help="Seed the full 151-course, 61-table curated thesis-defense dataset.",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    asyncio.run(seed_database(reset=args.reset, full=args.full))
