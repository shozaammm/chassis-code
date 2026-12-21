-- Re-running ingest.py rebuilds this table from the saved pages.
CREATE EXTENSION IF NOT EXISTS vector;
DROP TABLE IF EXISTS chunks;
CREATE TABLE chunks (
    id          serial PRIMARY KEY,
    brand       text NOT NULL,
    car         text NOT NULL,   -- "BMW M3"
    generation  text NOT NULL,   -- "E46 generation (2000-2006)", or '' if the page covers one car
    section     text NOT NULL,   -- "Engine"
    kind        text NOT NULL,   -- text | specs | table
    part        int  NOT NULL,   -- long sections are split: part 2 of 5
    parts       int  NOT NULL,
    url         text NOT NULL,   -- the exact page version, for citations
    revid       bigint NOT NULL,
    text        text NOT NULL,
    embedding   vector(384) NOT NULL   -- the text's meaning as 384 numbers
);
CREATE INDEX ON chunks (car, generation);
