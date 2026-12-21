"""db.py: the one place that knows how to reach the database."""

import os
from functools import lru_cache

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

URL = os.environ.get("DATABASE_URL", "postgresql://localhost/carexpert")


def connect():
    """A single connection, for scripts that run once."""
    return psycopg.connect(URL, row_factory=dict_row)


@lru_cache(maxsize=1)
def pool():
    """Connections kept open and reused, so a search doesn't pay to reconnect every time."""
    return ConnectionPool(URL, min_size=1, max_size=5, kwargs={"row_factory": dict_row}, open=True)
