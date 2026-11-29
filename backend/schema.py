"""Inicializa y actualiza las bases SQLite de versiones anteriores."""
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

def initialize_database(db):
    if db.engine.dialect.name != "sqlite":
        db.create_all()
        return
    filename = db.engine.url.database
    if filename and filename != ":memory:" and Path(filename).exists():
        with sqlite3.connect(filename) as connection:
            tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            columns = {row[1]: row for row in connection.execute("PRAGMA table_info(study_ads)")}
            study_columns = {row[1] for row in connection.execute("PRAGMA table_info(studies)")}
            needs_layout = "studies" in tables and "layout_columns" not in study_columns
            needs_ads = bool(columns and columns["ad_id"][3])
            if needs_layout or needs_ads:
                stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S%f")
                with sqlite3.connect(filename + "." + stamp + ".bak") as backup:
                    connection.backup(backup)
                connection.execute("PRAGMA foreign_keys=OFF")
                connection.execute("BEGIN IMMEDIATE")
                try:
                    if needs_layout:
                        connection.execute("ALTER TABLE studies ADD COLUMN layout_columns INTEGER")
                        connection.execute("UPDATE studies SET layout_columns=CASE WHEN (SELECT count(*) FROM study_ads WHERE study_id=studies.id)<=1 THEN 1 ELSE 2 END")
                    if needs_ads:
                        connection.execute("""CREATE TABLE study_ads_new (
                            id INTEGER PRIMARY KEY, study_id INTEGER NOT NULL REFERENCES studies(id),
                            ad_id INTEGER REFERENCES ads(id) ON DELETE SET NULL,
                            position INTEGER NOT NULL CHECK(position>=0 AND position<=3),
                            title VARCHAR(140) NOT NULL, description VARCHAR(500) NOT NULL,
                            color VARCHAR(7) NOT NULL, image VARCHAR(80),
                            UNIQUE(study_id,position), UNIQUE(study_id,ad_id))""")
                        connection.execute("INSERT INTO study_ads_new SELECT id,study_id,ad_id,position,title,description,color,image FROM study_ads")
                        connection.execute("DROP TABLE study_ads")
                        connection.execute("ALTER TABLE study_ads_new RENAME TO study_ads")
                        connection.execute("CREATE INDEX ix_study_ads_study_id ON study_ads(study_id)")
                    if connection.execute("PRAGMA foreign_key_check").fetchall():
                        raise RuntimeError("La migracion encontro relaciones invalidas.")
                    connection.commit()
                except Exception:
                    connection.rollback()
                    raise
    db.create_all()
