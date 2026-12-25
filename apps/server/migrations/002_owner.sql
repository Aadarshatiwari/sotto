-- The person who runs this server. Set only from the server itself (npm run owner), never through the API.
ALTER TABLE accounts ADD COLUMN owner boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX one_owner ON accounts (owner) WHERE owner;
-- One row: who may create an account. The code is readable because the owner has to pass it on.
CREATE TABLE joining (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  invite_only boolean NOT NULL DEFAULT false,
  code text
);
INSERT INTO joining DEFAULT VALUES;
